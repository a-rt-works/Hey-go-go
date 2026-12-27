//! Reminders worked out from the plan, the schedule and the logs.
//!
//! The core only decides *what* to remind and *when*. Each shell shows them: the
//! desktop app checks every half minute, and a phone can schedule the upcoming ones.

use crate::fitness::REST_DAY;
use crate::{dates, home, rewards, store};
use anyhow::Result;
use chrono::{Datelike, Duration, NaiveDate, NaiveDateTime, NaiveTime, Weekday};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Bin {
    pub name: String,
    /// One collection day. The others follow from it.
    pub next: String,
    /// Collected every this many weeks.
    pub every_weeks: i64,
}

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
    /// Home maintenance tasks on the day they are due, then once a week while they are late.
    pub home: bool,
    pub home_time: String,
    /// A warranty that ends in 30 days.
    pub warranty: bool,
    /// Bills, three days before and on the day.
    pub bills: bool,
    /// Family events, to-dos, car dates, pet dates and food to use soon.
    pub family: bool,
    /// The evening before a bin collection.
    pub bins: Vec<Bin>,
    pub bins_time: String,
    /// Children with chores still to do today.
    pub chores: bool,
    pub chores_time: String,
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
            home: true,
            home_time: "09:00".into(),
            warranty: true,
            bills: true,
            family: true,
            bins: vec![],
            bins_time: "19:00".into(),
            chores: true,
            chores_time: "16:30".into(),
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
    let tasks = if s.home { home::list_tasks(c)? } else { vec![] };
    let papers = if s.warranty { crate::extras::list_papers(c)? } else { vec![] };
    let appliances = if s.warranty { home::list_appliances(c)? } else { vec![] };
    let chores: Vec<_> = if s.chores { rewards::list_chores(c)?.into_iter().filter(|ch| ch.active && ch.frequency == "daily").collect() } else { vec![] };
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

        if s.home {
            // On the due date, then every 7 days until someone does the task.
            let due: Vec<String> = tasks
                .iter()
                .filter(|t| {
                    let Some(due) = t.next_due.as_deref().and_then(|x| dates::parse(x).ok()) else { return false };
                    let late = (day - due).num_days();
                    late >= 0 && late % 7 == 0
                })
                .map(|t| t.name.clone())
                .collect();
            if !due.is_empty() {
                push(format!("home:{d}"), day.and_time(time(&s.home_time, "09:00")), "Home maintenance 🏠".into(), format!("Due: {}", due.join(", ")));
            }
        }

        if s.warranty {
            let at = day.and_time(time(&s.home_time, "09:00")) + Duration::minutes(5);
            for a in &appliances {
                let Some(end) = a.warranty_until.as_deref().and_then(|x| dates::parse(x).ok()) else { continue };
                if (end - day).num_days() == 30 {
                    push(
                        format!("warranty:{}:{d}", a.id),
                        at,
                        "A warranty ends soon 🧾".into(),
                        format!("The warranty for {} ends on {}. Check that everything works.", a.name, end.format("%-d %B %Y")),
                    );
                }
            }
        }

        if s.warranty {
            for p in &papers {
                let Some(end) = p.expires_on.as_deref().and_then(|x| dates::parse(x).ok()) else { continue };
                if (end - day).num_days() == 30 {
                    push(
                        format!("paper:{}:{d}", p.id),
                        day.and_time(time(&s.home_time, "09:00")) + Duration::minutes(10),
                        "A household paper ends soon 📄".into(),
                        format!("{} ends on {}.", p.name, end.format("%-d %B %Y")),
                    );
                }
            }
        }

        let bins = crate::family::bins_on(&s.bins, day + Duration::days(1));
        if !bins.is_empty() {
            push(format!("bins:{d}"), day.and_time(time(&s.bins_time, "19:00")), "Bin day tomorrow 🗑️".into(), format!("Put out: {}.", bins.join(", ")));
        }

        if s.bills || s.family {
            for (i, (id, title, body)) in crate::family::reminders(c, day, s.bills, s.family)?.into_iter().enumerate() {
                push(id, day.and_time(time(&s.home_time, "09:00")) + Duration::minutes(15 + i as i64), title, body);
            }
        }

        if s.chores && !chores.is_empty() {
            let mut stmt = c.prepare("SELECT 1 FROM points WHERE kind = 'chore' AND ref_id = ?1 AND member_id = ?2 AND date = ?3")?;
            let mut lines = vec![];
            for m in members.iter().filter(|m| m.kind == "child") {
                let mut left = vec![];
                for ch in chores.iter().filter(|ch| rewards::is_for(ch, &members, &m.id, day)) {
                    if !stmt.exists(rusqlite::params![ch.id, m.id, d])? {
                        left.push(ch.name.clone());
                    }
                }
                if !left.is_empty() {
                    lines.push(format!("{}: {}", m.name, left.join(", ")));
                }
            }
            if !lines.is_empty() {
                push(format!("chores:{d}"), day.and_time(time(&s.chores_time, "16:30")), "Chores to do today ⭐".into(), lines.join(" · "));
            }
        }

        day += Duration::days(1);
    }
    out.sort_by(|a, b| a.at.cmp(&b.at));
    Ok(out)
}
