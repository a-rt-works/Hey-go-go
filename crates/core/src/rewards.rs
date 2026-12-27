//! Chores, points and rewards for the children of the household.
//!
//! Every gain and every spend is one row in the `points` table. A balance is the sum of
//! the approved rows, so the history always explains the balance.

use crate::db::{from_json, new_id, now, to_json};
use crate::fitness::REST_DAY;
use crate::models::WorkoutLog;
use crate::{dates, store};
use anyhow::{anyhow, bail, Result};
use chrono::Duration;
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RewardSettings {
    /// A chore that a child ticks off waits for an adult to approve it.
    pub approval: bool,
    /// Points a child earns for each finished workout. 0 turns this off.
    pub workout_points: i64,
}

impl Default for RewardSettings {
    fn default() -> Self {
        Self { approval: true, workout_points: 10 }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Chore {
    pub id: String,
    pub name: String,
    pub emoji: String,
    pub points: i64,
    /// daily | weekly | anytime
    pub frequency: String,
    /// Who can do it. Empty means every child.
    pub member_ids: Vec<String>,
    pub active: bool,
    pub sort_order: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Reward {
    pub id: String,
    pub name: String,
    pub emoji: String,
    pub cost: i64,
    pub active: bool,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PointEntry {
    pub id: String,
    pub member_id: String,
    pub date: String,
    /// chore | reward | bonus | workout
    pub kind: String,
    /// The chore, reward or workout log this row came from.
    pub ref_id: Option<String>,
    pub description: String,
    /// Positive for points earned, negative for points spent.
    pub points: i64,
    /// approved | pending
    pub status: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MemberPoints {
    pub member_id: String,
    /// Points the member can spend now.
    pub balance: i64,
    /// Points that wait for an adult.
    pub pending: i64,
    pub earned_week: i64,
    pub earned_total: i64,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Board {
    pub date: String,
    pub week_start: String,
    pub members: Vec<MemberPoints>,
    pub chores: Vec<Chore>,
    /// Chore rows from the week of `date`. They show which chores are done.
    pub done: Vec<PointEntry>,
    pub pending: Vec<PointEntry>,
    pub rewards: Vec<Reward>,
}

fn ensure_id(id: &mut String) {
    if id.trim().is_empty() {
        *id = new_id();
    }
}

// ---------------- chores ----------------

fn chore_row(r: &Row) -> rusqlite::Result<Chore> {
    Ok(Chore {
        id: r.get("id")?,
        name: r.get("name")?,
        emoji: r.get("emoji")?,
        points: r.get("points")?,
        frequency: r.get("frequency")?,
        member_ids: from_json(&r.get::<_, String>("member_ids")?),
        active: r.get("active")?,
        sort_order: r.get("sort_order")?,
        updated_at: r.get("updated_at")?,
    })
}

pub fn list_chores(c: &Connection) -> Result<Vec<Chore>> {
    let mut stmt = c.prepare("SELECT * FROM chores ORDER BY sort_order, name COLLATE NOCASE")?;
    let rows = stmt.query_map([], chore_row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn get_chore(c: &Connection, id: &str) -> Result<Chore> {
    c.query_row("SELECT * FROM chores WHERE id = ?1", [id], chore_row)
        .optional()?
        .ok_or_else(|| anyhow!("Chore not found"))
}

pub fn save_chore(c: &Connection, mut ch: Chore) -> Result<Chore> {
    if ch.name.trim().is_empty() {
        bail!("Give the chore a name");
    }
    if ch.id.trim().is_empty() {
        // New chores go to the end of the list.
        ch.sort_order = c.query_row("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM chores", [], |r| r.get(0))?;
    }
    ensure_id(&mut ch.id);
    ch.updated_at = now();
    ch.points = ch.points.clamp(0, 100_000);
    if !["daily", "weekly", "anytime"].contains(&ch.frequency.as_str()) {
        ch.frequency = "daily".into();
    }
    c.execute(
        "INSERT INTO chores(id, name, emoji, points, frequency, member_ids, active, sort_order, updated_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, emoji=excluded.emoji, points=excluded.points, frequency=excluded.frequency,
           member_ids=excluded.member_ids, active=excluded.active, sort_order=excluded.sort_order, updated_at=excluded.updated_at",
        params![ch.id, ch.name.trim(), ch.emoji, ch.points, ch.frequency, to_json(&ch.member_ids), ch.active, ch.sort_order, ch.updated_at],
    )?;
    Ok(ch)
}

/// Delete a chore. Points already earned stay in the history.
pub fn delete_chore(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM chores WHERE id = ?1", [id])?;
    Ok(())
}

// ---------------- rewards ----------------

fn reward_row(r: &Row) -> rusqlite::Result<Reward> {
    Ok(Reward {
        id: r.get("id")?,
        name: r.get("name")?,
        emoji: r.get("emoji")?,
        cost: r.get("cost")?,
        active: r.get("active")?,
        updated_at: r.get("updated_at")?,
    })
}

pub fn list_rewards(c: &Connection) -> Result<Vec<Reward>> {
    let mut stmt = c.prepare("SELECT * FROM rewards ORDER BY cost, name COLLATE NOCASE")?;
    let rows = stmt.query_map([], reward_row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn save_reward(c: &Connection, mut rw: Reward) -> Result<Reward> {
    if rw.name.trim().is_empty() {
        bail!("Give the reward a name");
    }
    ensure_id(&mut rw.id);
    rw.updated_at = now();
    rw.cost = rw.cost.clamp(0, 1_000_000);
    c.execute(
        "INSERT INTO rewards(id, name, emoji, cost, active, updated_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, emoji=excluded.emoji, cost=excluded.cost, active=excluded.active, updated_at=excluded.updated_at",
        params![rw.id, rw.name.trim(), rw.emoji, rw.cost, rw.active, rw.updated_at],
    )?;
    Ok(rw)
}

pub fn delete_reward(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM rewards WHERE id = ?1", [id])?;
    Ok(())
}

// ---------------- points ----------------

fn point_row(r: &Row) -> rusqlite::Result<PointEntry> {
    Ok(PointEntry {
        id: r.get("id")?,
        member_id: r.get("member_id")?,
        date: r.get("date")?,
        kind: r.get("kind")?,
        ref_id: r.get("ref_id")?,
        description: r.get("description")?,
        points: r.get("points")?,
        status: r.get("status")?,
        updated_at: r.get("updated_at")?,
    })
}

fn insert_point(c: &Connection, mut p: PointEntry) -> Result<PointEntry> {
    ensure_id(&mut p.id);
    p.updated_at = now();
    c.execute(
        "INSERT INTO points(id, member_id, date, kind, ref_id, description, points, status, updated_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![p.id, p.member_id, p.date, p.kind, p.ref_id, p.description, p.points, p.status, p.updated_at],
    )?;
    Ok(p)
}

/// Points the member can spend now.
pub fn balance(c: &Connection, member_id: &str) -> Result<i64> {
    Ok(c.query_row("SELECT COALESCE(SUM(points), 0) FROM points WHERE member_id = ?1 AND status = 'approved'", [member_id], |r| r.get(0))?)
}

/// History, newest first. Pass a member id to see one person only.
pub fn list_points(c: &Connection, member_id: Option<&str>, limit: i64) -> Result<Vec<PointEntry>> {
    let mut stmt = c.prepare("SELECT * FROM points WHERE (?1 IS NULL OR member_id = ?1) ORDER BY date DESC, updated_at DESC LIMIT ?2")?;
    let rows = stmt.query_map(params![member_id, limit], point_row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

/// Tick off a chore for a member. `by_adult` says whether an adult is using the app.
pub fn complete_chore(c: &Connection, chore_id: &str, member_id: &str, date: &str, by_adult: bool) -> Result<PointEntry> {
    let chore = get_chore(c, chore_id)?;
    let member = store::get_member(c, member_id)?;
    let day = dates::parse(date)?;
    // A chore with no names is for every child.
    let allowed = if chore.member_ids.is_empty() { member.kind == "child" } else { chore.member_ids.iter().any(|m| m == member_id) };
    if !allowed {
        bail!("{} is not for this person", chore.name);
    }
    let (from, to) = match chore.frequency.as_str() {
        "daily" => (day, day),
        "weekly" => (dates::week_start(day), dates::week_start(day) + Duration::days(6)),
        _ => (day + Duration::days(1), day), // anytime: no limit
    };
    let already: bool = c
        .prepare("SELECT 1 FROM points WHERE kind = 'chore' AND ref_id = ?1 AND member_id = ?2 AND date >= ?3 AND date <= ?4")?
        .exists(params![chore_id, member_id, dates::fmt(from), dates::fmt(to)])?;
    if already {
        bail!("{} is already done {}", chore.name, if chore.frequency == "weekly" { "this week" } else { "today" });
    }
    let approval = store::get_settings(c)?.rewards.approval;
    insert_point(
        c,
        PointEntry {
            member_id: member_id.into(),
            date: dates::fmt(day),
            kind: "chore".into(),
            ref_id: Some(chore.id),
            description: format!("{} {}", chore.emoji, chore.name).trim().to_string(),
            points: chore.points,
            status: if approval && !by_adult { "pending" } else { "approved" }.into(),
            ..Default::default()
        },
    )
}

/// An adult approves points that were waiting.
pub fn approve(c: &Connection, id: &str) -> Result<()> {
    let n = c.execute("UPDATE points SET status = 'approved', updated_at = ?1 WHERE id = ?2", params![now(), id])?;
    if n == 0 {
        bail!("Entry not found");
    }
    Ok(())
}

/// Remove a row: undo a chore, turn down a pending chore, or give back a reward.
pub fn delete_point(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM points WHERE id = ?1", [id])?;
    Ok(())
}

/// Give bonus points, or take points away with a negative number.
pub fn add_bonus(c: &Connection, member_id: &str, points: i64, description: &str) -> Result<PointEntry> {
    store::get_member(c, member_id)?;
    if points == 0 {
        bail!("Enter a number of points");
    }
    let description = match description.trim() {
        "" if points > 0 => "Bonus points",
        "" => "Points removed",
        d => d,
    };
    insert_point(
        c,
        PointEntry {
            member_id: member_id.into(),
            date: dates::fmt(dates::today()),
            kind: "bonus".into(),
            description: description.into(),
            points: points.clamp(-100_000, 100_000),
            status: "approved".into(),
            ..Default::default()
        },
    )
}

/// Spend points on a reward. Fails when the member does not have enough points.
pub fn redeem(c: &Connection, reward_id: &str, member_id: &str) -> Result<PointEntry> {
    let rw = c
        .query_row("SELECT * FROM rewards WHERE id = ?1", [reward_id], reward_row)
        .optional()?
        .ok_or_else(|| anyhow!("Reward not found"))?;
    let m = store::get_member(c, member_id)?;
    let have = balance(c, member_id)?;
    if have < rw.cost {
        bail!("{} needs {} more points for {}", m.name, rw.cost - have, rw.name);
    }
    insert_point(
        c,
        PointEntry {
            member_id: member_id.into(),
            date: dates::fmt(dates::today()),
            kind: "reward".into(),
            ref_id: Some(rw.id),
            description: format!("{} {}", rw.emoji, rw.name).trim().to_string(),
            points: -rw.cost,
            status: "approved".into(),
            ..Default::default()
        },
    )
}

/// Give a child points for a finished workout. Saving the same log again adds nothing.
pub fn award_workout(c: &Connection, log: &WorkoutLog) -> Result<()> {
    let pts = store::get_settings(c)?.rewards.workout_points;
    if pts <= 0 || log.workout_id.as_deref() == Some(REST_DAY) {
        return Ok(());
    }
    let Ok(m) = store::get_member(c, &log.member_id) else { return Ok(()) };
    if m.kind != "child" {
        return Ok(());
    }
    let exists: bool = c.prepare("SELECT 1 FROM points WHERE kind = 'workout' AND ref_id = ?1")?.exists([&log.id])?;
    if exists {
        return Ok(());
    }
    insert_point(
        c,
        PointEntry {
            member_id: log.member_id.clone(),
            date: log.date.clone(),
            kind: "workout".into(),
            ref_id: Some(log.id.clone()),
            description: format!("💪 Workout: {}", log.workout_name).trim_end_matches([':', ' ']).to_string(),
            points: pts,
            status: "approved".into(),
            ..Default::default()
        },
    )?;
    Ok(())
}

/// Take back the points of a deleted workout log.
pub fn remove_workout(c: &Connection, log_id: &str) -> Result<()> {
    c.execute("DELETE FROM points WHERE kind = 'workout' AND ref_id = ?1", [log_id])?;
    Ok(())
}

/// Everything the chores screen needs for one day.
pub fn board(c: &Connection, date: &str) -> Result<Board> {
    let day = dates::parse(date)?;
    let monday = dates::week_start(day);
    let (d, w0, w1) = (dates::fmt(day), dates::fmt(monday), dates::fmt(monday + Duration::days(6)));
    let chores = list_chores(c)?;

    // Children, plus anyone who has a chore or points of their own.
    let mut members = vec![];
    for m in store::list_members(c)? {
        let has_rows: bool = c.prepare("SELECT 1 FROM points WHERE member_id = ?1")?.exists([&m.id])?;
        if m.kind != "child" && !has_rows && !chores.iter().any(|ch| ch.member_ids.contains(&m.id)) {
            continue;
        }
        let sum = |sql: &str, p: &[&dyn rusqlite::ToSql]| -> Result<i64> { Ok(c.query_row(sql, p, |r| r.get(0))?) };
        members.push(MemberPoints {
            balance: balance(c, &m.id)?,
            pending: sum("SELECT COALESCE(SUM(points), 0) FROM points WHERE member_id = ?1 AND status = 'pending'", &[&m.id])?,
            earned_week: sum(
                "SELECT COALESCE(SUM(points), 0) FROM points WHERE member_id = ?1 AND status = 'approved' AND points > 0 AND date >= ?2 AND date <= ?3",
                &[&m.id, &w0, &w1],
            )?,
            earned_total: sum("SELECT COALESCE(SUM(points), 0) FROM points WHERE member_id = ?1 AND status = 'approved' AND points > 0", &[&m.id])?,
            member_id: m.id,
        });
    }

    let mut stmt = c.prepare("SELECT * FROM points WHERE kind = 'chore' AND date >= ?1 AND date <= ?2 ORDER BY updated_at")?;
    let done = stmt.query_map([&w0, &w1], point_row)?.collect::<Result<_, _>>()?;
    let mut stmt = c.prepare("SELECT * FROM points WHERE status = 'pending' ORDER BY date, updated_at")?;
    let pending = stmt.query_map([], point_row)?.collect::<Result<_, _>>()?;
    Ok(Board { date: d, week_start: w0, members, chores, done, pending, rewards: list_rewards(c)? })
}
