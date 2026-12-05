//! Reminders worked out from the plan, the schedule and the logs.
//!
//! The core only decides *what* to remind and *when*. Each shell shows them: the
//! desktop app checks every half minute, and a phone can schedule the upcoming ones.

use crate::fitness::REST_DAY;
use crate::{dates, store};
use anyhow::Result;
use chrono::{Datelike, Duration, NaiveDate, NaiveDateTime, NaiveTime, Weekday};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NotificationSettings {
    pub enabled: bool,
    pub workout: bool,
    pub workout_time: String,
    pub cook: bool,
    pub dinner_time: String,
    /// Extra minutes before the recipe's own prep and cook time.
    pub cook_lead: i64,
    pub defrost: bool,
    pub defrost_time: String,
    pub log_meals: bool,
    pub log_time: String,
    pub plan_week: bool,
    /// 0 = Monday … 6 = Sunday
    pub plan_day: u32,
    pub plan_time: String,
    pub streak: bool,
}

impl Default for NotificationSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            workout: true,
            workout_time: "07:30".into(),
            cook: true,
            dinner_time: "18:30".into(),
            cook_lead: 10,
            defrost: true,
            defrost_time: "20:00".into(),
            log_meals: true,
            log_time: "20:30".into(),
            plan_week: true,
            plan_day: 6,
            plan_time: "17:00".into(),
            streak: true,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    /// Stable id, so a reminder is never shown twice.
    pub id: String,
    /// Local time, "YYYY-MM-DDTHH:MM:SS".
    pub at: String,
    pub title: String,
    pub body: String,
}

fn time(s: &str, fallback: &str) -> NaiveTime {
    NaiveTime::parse_from_str(s, "%H:%M").unwrap_or_else(|_| NaiveTime::parse_from_str(fallback, "%H:%M").unwrap())
}

fn names(list: &[String]) -> String {
    match list.len() {
        0 => String::new(),
        1 => list[0].clone(),
        n => format!("{} and {}", list[..n - 1].join(", "), list[n - 1]),
    }
}

const DEFROST_WORDS: &[&str] = &[
    "chicken", "beef", "pork", "lamb", "mince", "turkey", "salmon", "fish", "cod", "prawn", "shrimp", "sausage", "bacon", "steak", "duck",
];

/// Reminders due at or after `from` and before `to`, in local time.
pub fn upcoming(c: &Connection, from: NaiveDateTime, to: NaiveDateTime) -> Result<Vec<Reminder>> {
    let s = store::get_settings(c)?.notifications;
    let mut out = vec![];
    if !s.enabled || to <= from {
        return Ok(out);
    }
    let members = store::list_members(c)?;
    let name_of = |id: &str| members.iter().find(|m| m.id == id).map(|m| m.name.clone()).unwrap_or_default();
    let mut day = from.date();
    while day <= to.date() {
        let d = dates::fmt(day);
        let mut push = |id: String, at: NaiveDateTime, title: String, body: String| {
            if at >= from && at < to {
                out.push(Reminder { id, at: at.format("%Y-%m-%dT%H:%M:%S").to_string(), title, body });
            }
        };

        if s.workout {
            let sched = store::list_schedule(c, &d, &d, None)?;
            let lines: Vec<String> = sched
                .iter()
                .filter(|e| e.status == "planned" && e.workout_id != REST_DAY)
                .map(|e| format!("{}: {}", name_of(&e.member_id), e.workout_name.clone().unwrap_or_default()))
                .collect();
            if !lines.is_empty() {
                push(format!("workout:{d}"), day.and_time(time(&s.workout_time, "07:30")), "Today's training 💪".into(), lines.join(" · "));
            }
        }

        if s.cook {
            let dinner = day.and_time(time(&s.dinner_time, "18:30"));
            for e in store::list_plan(c, &d, &d)?.into_iter().filter(|e| e.slot == "dinner") {
                let Some(rid) = &e.recipe_id else { continue };
                let Ok(r) = store::get_recipe(c, rid) else { continue };
                let total = r.prep_minutes.unwrap_or(0) + r.cook_minutes.unwrap_or(0);
                let total = if total == 0 { 30 } else { total };
                push(
                    format!("cook:{}", e.id),
                    dinner - Duration::minutes(total + s.cook_lead),
                    "Time to start cooking 🍳".into(),
                    format!("{} takes about {total} minutes. Dinner is at {}.", r.title, s.dinner_time),
                );
            }
        }

        if s.defrost {
            let tomorrow = dates::fmt(day + Duration::days(1));
            let mut items = vec![];
            for e in store::list_plan(c, &tomorrow, &tomorrow)? {
                let Some(rid) = &e.recipe_id else { continue };
                let Ok(r) = store::get_recipe(c, rid) else { continue };
                if let Some(ing) = r.ingredients.iter().find(|i| {
                    let t = i.item.to_lowercase();
                    let ready = ["cooked", "stock", "broth", "tinned", "canned", "smoked"].iter().any(|w| t.contains(w));
                    !ready && DEFROST_WORDS.iter().any(|w| t.contains(w))
                }) {
                    items.push(format!("{} ({})", r.title, ing.item));
                }
            }
            if !items.is_empty() {
                push(format!("defrost:{d}"), day.and_time(time(&s.defrost_time, "20:00")), "Anything to defrost? 🧊".into(), format!("Tomorrow: {}", items.join(", ")));
            }
        }

        if s.log_meals {
            let missing: Vec<String> = members
                .iter()
                .filter(|m| m.kind == "adult")
                .filter(|m| store::list_food(c, &m.id, &d, &d).map(|f| f.is_empty()).unwrap_or(false))
                .map(|m| m.name.clone())
                .collect();
            if !missing.is_empty() {
                push(
                    format!("log:{d}"),
                    day.and_time(time(&s.log_time, "20:30")),
                    "Log today's meals 📝".into(),
                    format!("{} {} logged any food today.", names(&missing), if missing.len() == 1 { "hasn't" } else { "haven't" }),
                );
            }
        }

        if s.plan_week && day.weekday().num_days_from_monday() == s.plan_day {
            let next_monday = dates::week_start(day) + Duration::days(7);
            let dinners = store::list_plan(c, &dates::fmt(next_monday), &dates::fmt(next_monday + Duration::days(6)))?
                .iter()
                .filter(|e| e.slot == "dinner")
                .count();
            if dinners < 5 {
                push(
                    format!("plan:{d}"),
                    day.and_time(time(&s.plan_time, "17:00")),
                    "Plan next week's meals 🗓️".into(),
                    format!("{dinners} of 7 dinners are planned. Make the shopping list when you are done."),
                );
            }
        }

        if s.streak && day.weekday() == Weekday::Sat {
            let monday = dates::week_start(day);
            let last_monday = monday - Duration::days(7);
            let at_risk: Vec<String> = members
                .iter()
                .filter(|m| {
                    let logs = store::list_logs(c, Some(&m.id), 60).unwrap_or_default();
                    let in_week = |a: NaiveDate, b: NaiveDate| logs.iter().any(|l| dates::parse(&l.date).map(|x| x >= a && x <= b).unwrap_or(false));
                    in_week(last_monday, monday - Duration::days(1)) && !in_week(monday, day)
                })
                .map(|m| m.name.clone())
                .collect();
            if !at_risk.is_empty() {
                push(
                    format!("streak:{d}"),
                    day.and_time(time(&s.workout_time, "07:30")) + Duration::hours(2),
                    "Keep the streak going 🔥".into(),
                    format!("{}: one workout this weekend keeps your weekly streak alive.", names(&at_risk)),
                );
            }
        }

        day += Duration::days(1);
    }
    out.sort_by(|a, b| a.at.cmp(&b.at));
    Ok(out)
}
