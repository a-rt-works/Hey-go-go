//! Chores, points and rewards for the children of the household.
//!
//! Every gain and every spend is one row in the `points` table. A balance is the sum of
//! the approved rows, so the history always explains the balance.

use crate::db::{from_json, new_id, now, to_json};
use crate::fitness::REST_DAY;
use crate::models::{Member, WorkoutLog};
use std::collections::BTreeMap;
use crate::{dates, store};
use anyhow::{anyhow, bail, Result};
use chrono::{Duration, NaiveDate};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RewardSettings {
    /// A chore that a child ticks off waits for an adult to approve it.
    pub approval: bool,
    /// Points a child earns for each finished workout. 0 turns this off.
    pub workout_points: i64,
    /// Allowance: what one point is worth in money. 0 turns the allowance off.
    pub point_value: f64,
    /// The parent PIN. Empty means no PIN. The app never sends it to the screen.
    pub pin: String,
    /// One savings goal for each member id.
    pub goals: BTreeMap<String, Goal>,
    /// Points for 10 minutes of reading. 0 turns this off.
    pub reading_points: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Goal {
    pub name: String,
    pub points: i64,
}

impl Default for RewardSettings {
    fn default() -> Self {
        Self { approval: true, workout_points: 10, point_value: 0.0, pin: String::new(), goals: BTreeMap::new(), reading_points: 2 }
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
    /// Who can do it. Empty means everyone in `audience`.
    pub member_ids: Vec<String>,
    /// children | adults | everyone. Used when `member_ids` is empty.
    pub audience: String,
    /// The chore moves to the next person each week.
    pub rotate: bool,
    /// A child must add a photo as proof.
    pub needs_photo: bool,
    /// For a chore that rotates: whose turn it is. Worked out, not stored.
    pub current_member_id: Option<String>,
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
    /// chore | reward | bonus | workout | payout
    pub kind: String,
    /// The chore, reward or workout log this row came from.
    pub ref_id: Option<String>,
    pub description: String,
    /// Positive for points earned, negative for points spent.
    pub points: i64,
    /// approved | pending
    pub status: String,
    /// A photo as proof waits for the adult. `photo` itself comes from `get_photo`.
    pub has_photo: bool,
    #[serde(skip_serializing)]
    pub photo: Option<String>,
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
    /// Days in a row with at least one chore done.
    pub streak: i64,
    pub chores_done: i64,
    pub workouts_done: i64,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Board {
    pub date: String,
    pub week_start: String,
    pub members: Vec<MemberPoints>,
    pub chores: Vec<Chore>,
    /// For each member id, the active chores that are theirs this week.
    pub assignments: BTreeMap<String, Vec<String>>,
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
        audience: r.get("audience")?,
        rotate: r.get("rotate")?,
        needs_photo: r.get("needs_photo")?,
        current_member_id: None,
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
    if !["children", "adults", "everyone"].contains(&ch.audience.as_str()) {
        ch.audience = "children".into();
    }
    c.execute(
        "INSERT INTO chores(id, name, emoji, points, frequency, member_ids, active, sort_order, updated_at, audience, rotate, needs_photo)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, emoji=excluded.emoji, points=excluded.points, frequency=excluded.frequency,
           member_ids=excluded.member_ids, active=excluded.active, sort_order=excluded.sort_order, updated_at=excluded.updated_at,
           audience=excluded.audience, rotate=excluded.rotate, needs_photo=excluded.needs_photo",
        params![ch.id, ch.name.trim(), ch.emoji, ch.points, ch.frequency, to_json(&ch.member_ids), ch.active, ch.sort_order, ch.updated_at, ch.audience, ch.rotate, ch.needs_photo],
    )?;
    Ok(ch)
}

/// Delete a chore. Points already earned stay in the history.
pub fn delete_chore(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM chores WHERE id = ?1", [id])?;
    Ok(())
}

/// The people a chore is for.
pub fn pool<'a>(ch: &Chore, members: &'a [Member]) -> Vec<&'a Member> {
    members
        .iter()
        .filter(|m| {
            if !ch.member_ids.is_empty() {
                return ch.member_ids.contains(&m.id);
            }
            match ch.audience.as_str() {
                "everyone" => true,
                "adults" => m.kind == "adult",
                _ => m.kind == "child",
            }
        })
        .collect()
}

/// Whose turn a rotating chore is in the week of `day`. The turn moves each Monday.
pub fn turn(ch: &Chore, members: &[Member], day: NaiveDate) -> Option<String> {
    let pool = pool(ch, members);
    if !ch.rotate || pool.is_empty() {
        return None;
    }
    let first_monday = NaiveDate::from_ymd_opt(1970, 1, 5)?;
    let week = (dates::week_start(day) - first_monday).num_days() / 7;
    let n = pool.len() as i64;
    Some(pool[(week + ch.sort_order).rem_euclid(n) as usize].id.clone())
}

/// Whether `member_id` does this chore in the week of `day`.
pub fn is_for(ch: &Chore, members: &[Member], member_id: &str, day: NaiveDate) -> bool {
    match turn(ch, members, day) {
        Some(id) => id == member_id,
        None => pool(ch, members).iter().any(|m| m.id == member_id),
    }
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
        has_photo: !matches!(r.get_ref("photo")?, rusqlite::types::ValueRef::Null),
        photo: None,
        updated_at: r.get("updated_at")?,
    })
}

fn insert_point(c: &Connection, mut p: PointEntry) -> Result<PointEntry> {
    ensure_id(&mut p.id);
    p.updated_at = now();
    c.execute(
        "INSERT INTO points(id, member_id, date, kind, ref_id, description, points, status, updated_at, photo) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![p.id, p.member_id, p.date, p.kind, p.ref_id, p.description, p.points, p.status, p.updated_at, p.photo],
    )?;
    p.has_photo = p.photo.take().is_some();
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
pub fn complete_chore(c: &Connection, chore_id: &str, member_id: &str, date: &str, by_adult: bool, photo: Option<String>) -> Result<PointEntry> {
    let chore = get_chore(c, chore_id)?;
    store::get_member(c, member_id)?;
    let day = dates::parse(date)?;
    let members = store::list_members(c)?;
    if !is_for(&chore, &members, member_id, day) {
        bail!("{} is not for this person{}", chore.name, if chore.rotate { " this week" } else { "" });
    }
    let approval = store::get_settings(c)?.rewards.approval;
    let pending = approval && !by_adult;
    // The photo is proof for the adult, so it is only kept while the chore waits.
    let photo = match photo.filter(|p| !p.is_empty()) {
        Some(p) if pending => {
            let (_, data) = crate::home::clean_base64("image/jpeg", &p)?;
            if crate::home::base64_len(&data) > 3 * 1024 * 1024 {
                bail!("This photo is too large");
            }
            Some(data)
        }
        _ => None,
    };
    if chore.needs_photo && pending && photo.is_none() {
        bail!("Add a photo to show that {} is done", chore.name);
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
    insert_point(
        c,
        PointEntry {
            member_id: member_id.into(),
            date: dates::fmt(day),
            kind: "chore".into(),
            ref_id: Some(chore.id),
            description: format!("{} {}", chore.emoji, chore.name).trim().to_string(),
            points: chore.points,
            status: if pending { "pending" } else { "approved" }.into(),
            photo,
            ..Default::default()
        },
    )
}

/// An adult approves points that were waiting.
pub fn approve(c: &Connection, id: &str) -> Result<()> {
    // The photo has done its job, so it is removed.
    let n = c.execute("UPDATE points SET status = 'approved', photo = NULL, updated_at = ?1 WHERE id = ?2", params![now(), id])?;
    if n == 0 {
        bail!("Entry not found");
    }
    Ok(())
}

/// The proof photo of a waiting chore, as base64.
pub fn get_photo(c: &Connection, id: &str) -> Result<String> {
    c.query_row("SELECT photo FROM points WHERE id = ?1", [id], |r| r.get::<_, Option<String>>(0))
        .optional()?
        .flatten()
        .ok_or_else(|| anyhow!("This entry has no photo"))
}

/// Whether a row still waits for an adult. Missing rows count as waiting.
pub fn is_pending(c: &Connection, id: &str) -> Result<bool> {
    let status: Option<String> = c.query_row("SELECT status FROM points WHERE id = ?1", [id], |r| r.get(0)).optional()?;
    Ok(status.as_deref() != Some("approved"))
}

/// Pay out allowance: turn points into money at the household's rate.
pub fn payout(c: &Connection, member_id: &str, points: i64) -> Result<PointEntry> {
    let m = store::get_member(c, member_id)?;
    let s = store::get_settings(c)?;
    if s.rewards.point_value <= 0.0 {
        bail!("Set what one point is worth first");
    }
    if points <= 0 {
        bail!("Enter a number of points");
    }
    let have = balance(c, member_id)?;
    if have < points {
        bail!("{} has {} points", m.name, have);
    }
    insert_point(
        c,
        PointEntry {
            member_id: member_id.into(),
            date: dates::fmt(dates::today()),
            kind: "payout".into(),
            description: format!("💰 Allowance paid: {}{:.2}", s.currency, points as f64 * s.rewards.point_value),
            points: -points,
            status: "approved".into(),
            ..Default::default()
        },
    )
}

/// Days in a row with at least one chore, counted back from `day`. Today may still be open.
fn streak(c: &Connection, member_id: &str, day: NaiveDate) -> Result<i64> {
    let mut stmt = c.prepare("SELECT DISTINCT date FROM points WHERE member_id = ?1 AND kind = 'chore' AND date <= ?2 ORDER BY date DESC LIMIT 400")?;
    let days: Vec<String> = stmt.query_map(params![member_id, dates::fmt(day)], |r| r.get(0))?.collect::<Result<_, _>>()?;
    let mut expect = day;
    let mut n = 0;
    for (i, d) in days.iter().enumerate() {
        let Ok(d) = dates::parse(d) else { break };
        if i == 0 && d == day - Duration::days(1) {
            expect = d;
        }
        if d != expect {
            break;
        }
        n += 1;
        expect -= Duration::days(1);
    }
    Ok(n)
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
    let mut chores = list_chores(c)?;
    let people = store::list_members(c)?;
    let mut assignments: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for ch in chores.iter_mut() {
        ch.current_member_id = turn(ch, &people, day);
        if !ch.active {
            continue;
        }
        for m in people.iter().filter(|m| is_for(ch, &people, &m.id, day)) {
            assignments.entry(m.id.clone()).or_default().push(ch.id.clone());
        }
    }

    // Children, plus anyone who has a chore or points of their own.
    let mut members = vec![];
    for m in people.iter().cloned() {
        let has_rows: bool = c.prepare("SELECT 1 FROM points WHERE member_id = ?1")?.exists([&m.id])?;
        if m.kind != "child" && !has_rows && !assignments.contains_key(&m.id) {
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
            streak: streak(c, &m.id, day)?,
            chores_done: sum("SELECT COUNT(*) FROM points WHERE member_id = ?1 AND kind = 'chore' AND status = 'approved'", &[&m.id])?,
            workouts_done: sum("SELECT COUNT(*) FROM points WHERE member_id = ?1 AND kind = 'workout'", &[&m.id])?,
            member_id: m.id,
        });
    }

    let mut stmt = c.prepare("SELECT * FROM points WHERE kind = 'chore' AND date >= ?1 AND date <= ?2 ORDER BY updated_at")?;
    let done = stmt.query_map([&w0, &w1], point_row)?.collect::<Result<_, _>>()?;
    let mut stmt = c.prepare("SELECT * FROM points WHERE status = 'pending' ORDER BY date, updated_at")?;
    let pending = stmt.query_map([], point_row)?.collect::<Result<_, _>>()?;
    Ok(Board { date: d, week_start: w0, members, chores, assignments, done, pending, rewards: list_rewards(c)? })
}

// ---------------- the parent PIN ----------------

/// Scramble a PIN for storage, with a fresh random salt. The stored text does not show the PIN.
pub fn hash_pin(pin: &str) -> String {
    let salt = crate::db::new_id().replace('-', "");
    format!("h1${salt}${}", stretch(pin, &salt))
}

fn stretch(pin: &str, salt: &str) -> String {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::digest(format!("{salt}:{pin}").as_bytes());
    // Many rounds make each guess slow for someone who reads the database.
    for _ in 0..20_000 {
        h = Sha256::digest(h);
    }
    h.iter().map(|b| format!("{b:02x}")).collect()
}

/// Whether `given` is the stored PIN. An old database may still hold the PIN as plain text.
pub fn pin_matches(stored: &str, given: &str) -> bool {
    match stored.strip_prefix("h1$").and_then(|rest| rest.split_once('$')) {
        Some((salt, hash)) => stretch(given, salt) == hash,
        None => stored == given,
    }
}

// ---------------- extra jobs ----------------

/// A child takes an open job.
pub fn claim_job(c: &Connection, id: &str, member_id: &str) -> Result<()> {
    store::get_member(c, member_id)?;
    let n = c.execute("UPDATE jobs SET claimed_by = ?1, status = 'claimed', updated_at = ?2 WHERE id = ?3 AND status = 'open'", params![member_id, now(), id])?;
    if n == 0 {
        bail!("Someone else took this job");
    }
    Ok(())
}

/// Give a claimed job back.
pub fn release_job(c: &Connection, id: &str) -> Result<()> {
    c.execute("UPDATE jobs SET claimed_by = NULL, status = 'open', updated_at = ?1 WHERE id = ?2 AND status = 'claimed'", params![now(), id])?;
    Ok(())
}

/// The job is finished. The points wait for an adult, like a chore.
pub fn finish_job(c: &Connection, id: &str, by_adult: bool) -> Result<PointEntry> {
    let job = crate::generic::need(c, "jobs", id)?;
    let (Some(member_id), "claimed") = (job["claimedBy"].as_str(), job["status"].as_str().unwrap_or_default()) else { bail!("Take the job first") };
    let pending = store::get_settings(c)?.rewards.approval && !by_adult;
    c.execute("UPDATE jobs SET status = 'done', updated_at = ?1 WHERE id = ?2", params![now(), id])?;
    insert_point(
        c,
        PointEntry {
            member_id: member_id.into(),
            date: dates::fmt(dates::today()),
            kind: "job".into(),
            ref_id: Some(id.into()),
            description: format!("{} {}", job["emoji"].as_str().unwrap_or_default(), job["name"].as_str().unwrap_or_default()).trim().to_string(),
            points: job["points"].as_i64().unwrap_or(0),
            status: if pending { "pending" } else { "approved" }.into(),
            ..Default::default()
        },
    )
}

// ---------------- reading log ----------------

/// Record reading time. Children earn points for it.
pub fn log_reading(c: &Connection, member_id: &str, date: &str, minutes: i64, title: &str, by_adult: bool) -> Result<serde_json::Value> {
    let m = store::get_member(c, member_id)?;
    dates::parse(date)?;
    if !(1..=600).contains(&minutes) {
        bail!("Enter the minutes, from 1 to 600");
    }
    let row = crate::generic::save(c, "reading_log", &serde_json::json!({ "memberId": member_id, "date": date, "minutes": minutes, "title": title }), "")?;
    let s = store::get_settings(c)?.rewards;
    let points = minutes * s.reading_points / 10;
    if m.kind == "child" && points > 0 {
        insert_point(
            c,
            PointEntry {
                member_id: member_id.into(),
                date: date.into(),
                kind: "reading".into(),
                ref_id: row["id"].as_str().map(str::to_string),
                description: format!("📖 Read for {minutes} minutes{}", if title.trim().is_empty() { String::new() } else { format!(": {}", title.trim()) }),
                points,
                status: if s.approval && !by_adult { "pending" } else { "approved" }.into(),
                ..Default::default()
            },
        )?;
    }
    Ok(row)
}

/// Remove a reading entry and its points.
pub fn delete_reading(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM points WHERE kind = 'reading' AND ref_id = ?1", [id])?;
    crate::generic::delete(c, "reading_log", id)
}

/// Whether the points of a reading entry or a job still wait for an adult.
pub fn ref_pending(c: &Connection, kind: &str, ref_id: &str) -> Result<bool> {
    let status: Option<String> = c.query_row("SELECT status FROM points WHERE kind = ?1 AND ref_id = ?2", params![kind, ref_id], |r| r.get(0)).optional()?;
    Ok(status.as_deref() != Some("approved"))
}
