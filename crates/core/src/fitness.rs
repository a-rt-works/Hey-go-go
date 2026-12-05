//! Kettlebell programme generator and progress statistics.

use crate::dates;
use crate::models::ScheduleEntry;
use crate::store;
use anyhow::{bail, Result};
use chrono::Duration;
use rusqlite::{params, Connection};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanRequest {
    pub member_id: String,
    pub start_date: String,
    #[serde(default = "default_weeks")]
    pub weeks: i64,
    #[serde(default = "default_days")]
    pub days_per_week: i64,
    #[serde(default)]
    pub level: String,
    #[serde(default = "yes")]
    pub replace: bool,
}
fn default_weeks() -> i64 {
    4
}
fn default_days() -> i64 {
    3
}
fn yes() -> bool {
    true
}

/// Weekday offsets from Monday for each training frequency.
fn training_days(n: i64) -> Vec<i64> {
    match n {
        1 => vec![2],
        2 => vec![1, 4],
        3 => vec![0, 2, 4],
        4 => vec![0, 1, 3, 5],
        5 => vec![0, 1, 2, 3, 4],
        _ => vec![0, 1, 2, 3, 4, 5],
    }
}

fn rotation(kind: &str, level: &str) -> Vec<&'static str> {
    if kind == "child" {
        return vec!["wk-kids-ninja", "wk-kids-animals", "wk-kids-relay"];
    }
    match level {
        "intermediate" | "advanced" => vec!["wk-strength-a", "wk-swing-ladder", "wk-strength-b", "wk-complex", "wk-getup-flow", "wk-swing-emom"],
        _ => vec!["wk-foundations-a", "wk-swing-emom", "wk-foundations-b", "wk-mobility", "wk-getup-flow", "wk-swing-ladder"],
    }
}

fn week_note(kind: &str, week: i64) -> String {
    let phase = if kind == "child" {
        match week % 4 {
            0 => "Learn the moves and have fun.",
            1 => "Try to beat last week's rounds.",
            2 => "Add a challenge: faster, or one more round.",
            _ => "Let them pick the favourite game.",
        }
    } else {
        match week % 4 {
            0 => "Find your weights: finish each set with 2–3 good reps left.",
            1 => "Build: add 1–2 reps per set or one extra round.",
            2 => "Push: add reps, or move up one bell on your best lift.",
            _ => "Deload: about 60% of the volume, crisp technique.",
        }
    };
    format!("Week {} · {phase}", week + 1)
}

/// Create a multi-week kettlebell schedule for one member.
pub fn generate_plan(c: &Connection, req: &PlanRequest) -> Result<Vec<ScheduleEntry>> {
    if !(1..=12).contains(&req.weeks) {
        bail!("Choose between 1 and 12 weeks");
    }
    let member = store::get_member(c, &req.member_id)?;
    let start = dates::parse(&req.start_date)?;
    let monday = dates::week_start(start);
    let end = monday + Duration::days(req.weeks * 7 - 1);

    if req.replace {
        c.execute(
            "DELETE FROM schedule WHERE member_id = ?1 AND date >= ?2 AND date <= ?3 AND status = 'planned'",
            params![member.id, dates::fmt(start), dates::fmt(end)],
        )?;
    }

    let rot = rotation(&member.kind, &req.level);
    let days = training_days(req.days_per_week.clamp(1, 6));
    // Only use as many templates as there are training days, so the week stays balanced.
    let rot: Vec<&str> = rot.into_iter().take(days.len().max(2)).collect();
    let mut out = vec![];
    let mut i = 0usize;
    for week in 0..req.weeks {
        for d in days.iter() {
            let date = monday + Duration::days(week * 7 + d);
            if date < start {
                continue;
            }
            let workout_id = rot[i % rot.len()];
            i += 1;
            if store::get_workout(c, workout_id).is_err() {
                continue;
            }
            out.push(store::save_schedule(
                c,
                ScheduleEntry {
                    member_id: member.id.clone(),
                    date: dates::fmt(date),
                    workout_id: workout_id.to_string(),
                    status: "planned".into(),
                    notes: week_note(&member.kind, week),
                    ..Default::default()
                },
            )?);
        }
    }
    Ok(out)
}

/// Dashboard numbers for one member.
pub fn summary(c: &Connection, member_id: &str) -> Result<Value> {
    let today = dates::today();
    let d30 = dates::fmt(today - Duration::days(29));
    let d7 = dates::fmt(today - Duration::days(6));
    let t = dates::fmt(today);

    let logs = store::list_logs(c, Some(member_id), 1000)?;
    let last7: Vec<&crate::models::WorkoutLog> = logs.iter().filter(|l| l.date >= d7 && l.date <= t).collect();
    let last30: Vec<&crate::models::WorkoutLog> = logs.iter().filter(|l| l.date >= d30 && l.date <= t).collect();
    let workouts_7d = last7.len();
    let workouts_30d = last30.len();
    let minutes_30d: i64 = last30.iter().map(|l| l.duration_sec).sum::<i64>() / 60;
    let volume_30d: f64 = last30.iter().map(|l| l.volume_kg).sum();
    let swings_30d: i64 = last30
        .iter()
        .flat_map(|l| l.sets.iter())
        .filter(|s| s.exercise_id.contains("swing"))
        .map(|s| s.reps.unwrap_or(0))
        .sum();

    // Weekly series for the last 8 weeks and a streak of active weeks.
    let this_monday = dates::week_start(today);
    let mut weekly = vec![];
    for w in (0..8).rev() {
        let ws = this_monday - Duration::days(w * 7);
        let we = ws + Duration::days(6);
        let (a, b) = (dates::fmt(ws), dates::fmt(we));
        let wl: Vec<_> = logs.iter().filter(|l| l.date >= a && l.date <= b).collect();
        weekly.push(json!({
            "week": a,
            "workouts": wl.len(),
            "minutes": wl.iter().map(|l| l.duration_sec).sum::<i64>() / 60,
        }));
    }
    let mut streak = 0;
    let mut ws = this_monday;
    let has_week = |ws: chrono::NaiveDate| {
        let (a, b) = (dates::fmt(ws), dates::fmt(ws + Duration::days(6)));
        logs.iter().any(|l| l.date >= a && l.date <= b)
    };
    if !has_week(ws) {
        ws -= Duration::days(7);
    }
    while has_week(ws) && streak < 520 {
        streak += 1;
        ws -= Duration::days(7);
    }

    let sched = store::list_schedule(c, &d30, &t, Some(member_id))?;
    let planned_past = sched.iter().filter(|s| s.date < t || s.status != "planned").count();
    let done = sched.iter().filter(|s| s.status == "done").count();

    // Nutrition for the last 7 days.
    let food = store::list_food(c, member_id, &d7, &dates::fmt(today))?;
    let mut nutrition = vec![];
    for i in (0..7).rev() {
        let d = dates::fmt(today - Duration::days(i));
        let day: Vec<_> = food.iter().filter(|f| f.date == d).collect();
        nutrition.push(json!({
            "date": d,
            "calories": day.iter().map(|f| f.calories).sum::<f64>().round(),
            "protein": day.iter().map(|f| f.protein).sum::<f64>().round(),
            "carbs": day.iter().map(|f| f.carbs).sum::<f64>().round(),
            "fat": day.iter().map(|f| f.fat).sum::<f64>().round(),
        }));
    }

    Ok(json!({
        "workouts7d": workouts_7d,
        "workouts30d": workouts_30d,
        "minutes30d": minutes_30d,
        "volume30d": volume_30d.round(),
        "swings30d": swings_30d,
        "streakWeeks": streak,
        "adherence30d": if planned_past > 0 { (done as f64 / planned_past as f64 * 100.0).round() } else { 0.0 },
        "weekly": weekly,
        "nutrition": nutrition,
        "weights": store::list_metrics(c, member_id)?,
        "recentLogs": logs.iter().take(10).collect::<Vec<_>>(),
    }))
}
