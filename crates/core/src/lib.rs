//! Hey Go Go core library.
//!
//! The UI talks to the app through one entry point: [`App::dispatch`], which takes a
//! command name and JSON arguments. The desktop/mobile shell (Tauri) and the household
//! HTTP server both call it, so every client sees the same behaviour.

pub mod backup;
pub mod claude;
pub mod claude_code;
pub mod dates;
pub mod db;
pub mod fitness;
pub mod home;
pub mod import;
pub mod ingredients;
pub mod models;
pub mod seed;
pub mod reminders;
pub mod rewards;
pub mod store;
pub mod units;

use anyhow::{anyhow, bail, Context, Result};
use models::*;
use rusqlite::Connection;
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub struct App {
    db: Mutex<Connection>,
    http: reqwest::Client,
    db_path: Option<PathBuf>,
}

fn arg<T: DeserializeOwned>(args: &Value, key: &str) -> Result<T> {
    serde_json::from_value(args.get(key).cloned().unwrap_or(Value::Null))
        .with_context(|| format!("Missing or invalid argument '{key}'"))
}

fn opt_arg<T: DeserializeOwned>(args: &Value, key: &str) -> Option<T> {
    args.get(key).cloned().filter(|v| !v.is_null()).and_then(|v| serde_json::from_value(v).ok())
}

fn ok() -> Value {
    json!({ "ok": true })
}

impl App {
    pub fn open(path: &Path) -> Result<Self> {
        let conn = db::open(path)?;
        Self::with_connection(conn, Some(path.to_path_buf()))
    }

    pub fn in_memory() -> Result<Self> {
        Self::with_connection(db::open_in_memory()?, None)
    }

    fn with_connection(conn: Connection, db_path: Option<PathBuf>) -> Result<Self> {
        seed::run(&conn)?;
        let http = reqwest::Client::builder().gzip(true).brotli(true).build()?;
        Ok(App { db: Mutex::new(conn), http, db_path })
    }

    fn conn(&self) -> std::sync::MutexGuard<'_, Connection> {
        // A panic while holding the lock leaves the connection usable, so recover it.
        self.db.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn claude(&self) -> Result<Option<claude::Claude<'_>>> {
        let s = store::get_settings(&self.conn())?;
        if s.ai_provider == "claudeCode" {
            return Ok(claude_code::find(&s.claude_code_path)
                .map(|path| claude::Claude { backend: claude::Backend::ClaudeCode { path }, model: s.ai_model }));
        }
        let key = if s.anthropic_api_key.trim().is_empty() {
            std::env::var("ANTHROPIC_API_KEY").unwrap_or_default()
        } else {
            s.anthropic_api_key.clone()
        };
        if key.trim().is_empty() {
            return Ok(None);
        }
        Ok(Some(claude::Claude { backend: claude::Backend::Api { http: &self.http, api_key: key }, model: s.ai_model }))
    }

    /// "metric" or "imperial" when imports should be converted, otherwise "".
    fn import_units(&self) -> Result<String> {
        let s = store::get_settings(&self.conn())?;
        Ok(if s.convert_import_units { s.units } else { String::new() })
    }

    fn convert_import(res: &mut import::ImportResult, target: &str) {
        let n = units::convert_recipe(&mut res.recipe, target);
        if n > 0 {
            res.method = format!("{} · {n} measurement{} converted to {target}", res.method, if n == 1 { "" } else { "s" });
        }
    }

    fn settings_json(&self, c: &Connection) -> Result<Value> {
        let s = store::get_settings(c)?;
        let env_key = std::env::var("ANTHROPIC_API_KEY").map(|k| !k.trim().is_empty()).unwrap_or(false);
        let mut v = serde_json::to_value(&s)?;
        // Never send the key back to the UI; only whether one is set.
        v["anthropicApiKey"] = json!("");
        let has_key = !s.anthropic_api_key.is_empty() || env_key;
        v["hasApiKey"] = json!(has_key);
        let cc = claude_code::find(&s.claude_code_path);
        v["claudeCodeFound"] = json!(cc.as_ref().map(|p| p.display().to_string()));
        // Whether AI import works with the chosen provider.
        v["hasAi"] = json!(if s.ai_provider == "claudeCode" { cc.is_some() } else { has_key });
        Ok(v)
    }

    /// Run one API command. Errors become `{ "error": "..." }` in the shells.
    pub async fn dispatch(&self, cmd: &str, args: Value) -> Result<Value> {
        match cmd {
            // ---------- app ----------
            "app.bootstrap" => {
                let c = self.conn();
                Ok(json!({
                    "version": VERSION,
                    "members": store::list_members(&c)?,
                    "settings": self.settings_json(&c)?,
                    "today": dates::fmt(dates::today()),
                    "dbPath": self.db_path.as_ref().map(|p| p.display().to_string()),
                }))
            }

            // ---------- household ----------
            "members.list" => Ok(json!(store::list_members(&self.conn())?)),
            "members.save" => Ok(json!(store::save_member(&self.conn(), arg(&args, "member")?)?)),
            "members.delete" => {
                store::delete_member(&self.conn(), &arg::<String>(&args, "id")?)?;
                Ok(ok())
            }
            "household.setup" => {
                let c = self.conn();
                let members: Vec<Member> = arg(&args, "members")?;
                for (i, mut m) in members.into_iter().enumerate() {
                    if m.name.trim().is_empty() {
                        continue;
                    }
                    m.sort_order = i as i64;
                    store::save_member(&c, m)?;
                }
                if let Some(name) = opt_arg::<String>(&args, "householdName") {
                    let mut s = store::get_settings(&c)?;
                    s.household_name = name;
                    store::save_settings(&c, &s)?;
                }
                Ok(json!(store::list_members(&c)?))
            }
            "settings.get" => self.settings_json(&self.conn()),
            "reminders.upcoming" => {
                let parse = |k: &str| -> Result<chrono::NaiveDateTime> {
                    let v: String = arg(&args, k)?;
                    Ok(chrono::NaiveDateTime::parse_from_str(&v, "%Y-%m-%dT%H:%M:%S")?)
                };
                Ok(json!(reminders::upcoming(&self.conn(), parse("from")?, parse("to")?)?))
            }
            "ai.checkClaudeCode" => {
                let p = opt_arg::<String>(&args, "path").unwrap_or_default();
                match claude_code::find(&p) {
                    None => Ok(json!({ "found": false })),
                    Some(path) => {
                        let version = claude_code::version(&path).await?;
                        Ok(json!({ "found": true, "path": path.display().to_string(), "version": version }))
                    }
                }
            }
            "settings.save" => {
                let c = self.conn();
                let current = store::get_settings(&c)?;
                let mut s: Settings = arg(&args, "settings")?;
                // The key only changes when the UI sends "apiKey" explicitly.
                s.anthropic_api_key = match opt_arg::<String>(&args, "apiKey") {
                    Some(k) => k,
                    None => current.anthropic_api_key,
                };
                if s.ai_model.trim().is_empty() {
                    s.ai_model = claude::DEFAULT_MODEL.into();
                }
                store::save_settings(&c, &s)?;
                self.settings_json(&c)
            }

            // ---------- recipes ----------
            "recipes.list" => Ok(json!(store::list_recipes(&self.conn())?)),
            "recipes.get" => Ok(json!(store::get_recipe(&self.conn(), &arg::<String>(&args, "id")?)?)),
            "recipes.save" => Ok(json!(store::save_recipe(&self.conn(), arg(&args, "recipe")?)?)),
            "recipes.delete" => {
                store::delete_recipe(&self.conn(), &arg::<String>(&args, "id")?)?;
                Ok(ok())
            }
            "recipes.parseIngredients" => {
                let text: String = arg(&args, "text")?;
                let list: Vec<Ingredient> = text.lines().filter(|l| !l.trim().is_empty()).map(ingredients::parse_line).collect();
                Ok(json!(list))
            }
            "recipes.import" => {
                let url: String = arg(&args, "url")?;
                let use_ai = opt_arg::<bool>(&args, "useAi").unwrap_or(true);
                let ai = if use_ai { self.claude()? } else { None };
                let target = self.import_units()?;
                let mut res = import::import_url(&self.http, url.trim(), ai, units::ai_hint(&target)).await?;
                Self::convert_import(&mut res, &target);
                let saved = store::save_recipe(&self.conn(), res.recipe)?;
                Ok(json!({ "recipe": saved, "method": res.method, "warnings": res.warnings }))
            }
            "recipes.importText" => {
                let text: String = arg(&args, "text")?;
                let ai = self.claude()?.ok_or_else(|| anyhow!("Set up AI recipe import in Settings to import from text."))?;
                let target = self.import_units()?;
                let mut res = import::import_text(&text, ai, units::ai_hint(&target)).await?;
                Self::convert_import(&mut res, &target);
                let saved = store::save_recipe(&self.conn(), res.recipe)?;
                Ok(json!({ "recipe": saved, "method": res.method, "warnings": res.warnings }))
            }
            "recipes.convertUnits" => {
                let id: String = arg(&args, "id")?;
                let to: String = arg(&args, "to")?;
                let c = self.conn();
                let mut r = store::get_recipe(&c, &id)?;
                let n = units::convert_recipe(&mut r, &to);
                let saved = store::save_recipe(&c, r)?;
                Ok(json!({ "recipe": saved, "changed": n }))
            }
            "recipes.estimateNutrition" => {
                let id: String = arg(&args, "id")?;
                let recipe = store::get_recipe(&self.conn(), &id)?;
                let ai = self.claude()?.ok_or_else(|| anyhow!("Set up AI recipe import in Settings to estimate nutrition."))?;
                let n = import::estimate_nutrition(&recipe, ai).await?;
                let mut r = store::get_recipe(&self.conn(), &id)?;
                r.nutrition = n;
                if !r.tags.iter().any(|t| t == "nutrition-estimated") {
                    r.tags.push("nutrition-estimated".into());
                }
                Ok(json!(store::save_recipe(&self.conn(), r)?))
            }

            // ---------- meal plan ----------
            "plan.list" => Ok(json!(store::list_plan(&self.conn(), &arg::<String>(&args, "start")?, &arg::<String>(&args, "end")?)?)),
            "plan.save" => Ok(json!(store::save_plan(&self.conn(), arg(&args, "entry")?)?)),
            "plan.delete" => {
                store::delete_plan(&self.conn(), &arg::<String>(&args, "id")?)?;
                Ok(ok())
            }
            "plan.copyWeek" => {
                let n = store::copy_plan_week(&self.conn(), &arg::<String>(&args, "from")?, &arg::<String>(&args, "to")?)?;
                Ok(json!({ "copied": n }))
            }

            // ---------- shopping ----------
            "shopping.list" => Ok(json!(store::list_shopping(&self.conn())?)),
            "shopping.generate" => Ok(json!(store::generate_shopping(&self.conn(), &arg::<String>(&args, "start")?, &arg::<String>(&args, "end")?)?)),
            "shopping.save" => Ok(json!(store::save_shopping(&self.conn(), arg(&args, "item")?)?)),
            "shopping.delete" => {
                store::delete_shopping(&self.conn(), &arg::<String>(&args, "id")?)?;
                Ok(ok())
            }
            "shopping.clearChecked" => {
                store::clear_checked_shopping(&self.conn())?;
                Ok(ok())
            }

            // ---------- food log ----------
            "food.list" => {
                let start: String = arg(&args, "start")?;
                let end: String = opt_arg(&args, "end").unwrap_or_else(|| start.clone());
                Ok(json!(store::list_food(&self.conn(), &arg::<String>(&args, "memberId")?, &start, &end)?))
            }
            "food.save" => Ok(json!(store::save_food(&self.conn(), arg(&args, "entry")?)?)),
            "food.delete" => {
                store::delete_food(&self.conn(), &arg::<String>(&args, "id")?)?;
                Ok(ok())
            }
            "food.logRecipe" => {
                let c = self.conn();
                let recipe = store::get_recipe(&c, &arg::<String>(&args, "recipeId")?)?;
                let e = store::food_from_recipe(
                    &recipe,
                    &arg::<String>(&args, "memberId")?,
                    &arg::<String>(&args, "date")?,
                    &opt_arg::<String>(&args, "slot").unwrap_or_else(|| "dinner".into()),
                    opt_arg(&args, "servings").unwrap_or(1.0),
                );
                Ok(json!(store::save_food(&c, e)?))
            }
            "food.logPlanned" => {
                let n = store::log_planned_meals(
                    &self.conn(),
                    &arg::<String>(&args, "memberId")?,
                    &arg::<String>(&args, "date")?,
                    opt_arg(&args, "portion").unwrap_or(1.0),
                )?;
                Ok(json!({ "logged": n }))
            }

            // ---------- body metrics ----------
            "metrics.list" => Ok(json!(store::list_metrics(&self.conn(), &arg::<String>(&args, "memberId")?)?)),
            "metrics.save" => Ok(json!(store::save_metric(&self.conn(), arg(&args, "metric")?)?)),
            "metrics.delete" => {
                store::delete_metric(&self.conn(), &arg::<String>(&args, "id")?)?;
                Ok(ok())
            }

            // ---------- training ----------
            "exercises.list" => Ok(json!(store::list_exercises(&self.conn())?)),
            "exercises.save" => {
                let mut e: Exercise = arg(&args, "exercise")?;
                e.custom = true;
                Ok(json!(store::save_exercise(&self.conn(), e)?))
            }
            "workouts.list" => Ok(json!(store::list_workouts(&self.conn())?)),
            "workouts.get" => Ok(json!(store::get_workout(&self.conn(), &arg::<String>(&args, "id")?)?)),
            "workouts.save" => {
                let mut w: Workout = arg(&args, "workout")?;
                if w.builtin {
                    // Editing a built-in workout saves a personal copy.
                    w.builtin = false;
                    w.id = String::new();
                    if !w.name.ends_with("(mine)") {
                        w.name = format!("{} (mine)", w.name);
                    }
                }
                Ok(json!(store::save_workout(&self.conn(), w)?))
            }
            "workouts.delete" => {
                let c = self.conn();
                let id: String = arg(&args, "id")?;
                if store::get_workout(&c, &id)?.builtin {
                    bail!("Built-in workouts cannot be deleted");
                }
                store::delete_workout(&c, &id)?;
                Ok(ok())
            }
            "schedule.list" => {
                let member: Option<String> = opt_arg(&args, "memberId");
                Ok(json!(store::list_schedule(&self.conn(), &arg::<String>(&args, "start")?, &arg::<String>(&args, "end")?, member.as_deref())?))
            }
            "schedule.save" => Ok(json!(store::save_schedule(&self.conn(), arg(&args, "entry")?)?)),
            "schedule.delete" => {
                store::delete_schedule(&self.conn(), &arg::<String>(&args, "id")?)?;
                Ok(ok())
            }
            "schedule.generate" => {
                let req: fitness::PlanRequest = serde_json::from_value(args.clone()).context("Invalid plan request")?;
                Ok(json!(fitness::generate_plan(&self.conn(), &req)?))
            }
            "logs.list" => {
                let member: Option<String> = opt_arg(&args, "memberId");
                Ok(json!(store::list_logs(&self.conn(), member.as_deref(), opt_arg(&args, "limit").unwrap_or(50))?))
            }
            "logs.get" => Ok(json!(store::get_log(&self.conn(), &arg::<String>(&args, "id")?)?)),
            "logs.save" => {
                let c = self.conn();
                let log = store::save_log(&c, arg(&args, "log")?)?;
                rewards::award_workout(&c, &log)?;
                Ok(json!(log))
            }
            "logs.delete" => {
                let c = self.conn();
                let id: String = arg(&args, "id")?;
                store::delete_log(&c, &id)?;
                rewards::remove_workout(&c, &id)?;
                Ok(ok())
            }
            "stats.summary" => fitness::summary(&self.conn(), &arg::<String>(&args, "memberId")?),

            // ---------- appliances, receipts and warranties ----------
            "appliances.list" => Ok(json!(home::list_appliances(&self.conn())?)),
            "appliances.get" => Ok(json!(home::get_appliance(&self.conn(), &arg::<String>(&args, "id")?)?)),
            "appliances.save" => Ok(json!(home::save_appliance(&self.conn(), arg(&args, "appliance")?)?)),
            "appliances.delete" => {
                home::delete_appliance(&self.conn(), &arg::<String>(&args, "id")?)?;
                Ok(ok())
            }
            "documents.save" => Ok(json!(home::save_document(&self.conn(), arg(&args, "document")?)?)),
            "documents.get" => Ok(json!(home::get_document(&self.conn(), &arg::<String>(&args, "id")?)?)),
            "documents.update" => {
                home::update_document(&self.conn(), &arg::<String>(&args, "id")?, &arg::<String>(&args, "name")?, &arg::<String>(&args, "kind")?)?;
                Ok(ok())
            }
            "documents.delete" => {
                home::delete_document(&self.conn(), &arg::<String>(&args, "id")?)?;
                Ok(ok())
            }

            // ---------- home maintenance ----------
            "maintenance.list" => Ok(json!(home::list_tasks(&self.conn())?)),
            "maintenance.save" => Ok(json!(home::save_task(&self.conn(), arg(&args, "task")?)?)),
            "maintenance.delete" => {
                home::delete_task(&self.conn(), &arg::<String>(&args, "id")?)?;
                Ok(ok())
            }
            "maintenance.complete" => {
                let date = opt_arg::<String>(&args, "date").unwrap_or_else(|| dates::fmt(dates::today()));
                Ok(json!(home::complete_task(
                    &self.conn(),
                    &arg::<String>(&args, "id")?,
                    &date,
                    opt_arg(&args, "memberId"),
                    &opt_arg::<String>(&args, "notes").unwrap_or_default(),
                    opt_arg(&args, "cost"),
                )?))
            }
            "maintenance.undo" => {
                home::undo_completion(&self.conn(), &arg::<String>(&args, "logId")?)?;
                Ok(ok())
            }
            "maintenance.history" => {
                let task: Option<String> = opt_arg(&args, "taskId");
                Ok(json!(home::list_history(&self.conn(), task.as_deref(), opt_arg(&args, "limit").unwrap_or(50))?))
            }

            // ---------- chores, points and rewards ----------
            "chores.board" => {
                let date = opt_arg::<String>(&args, "date").unwrap_or_else(|| dates::fmt(dates::today()));
                Ok(json!(rewards::board(&self.conn(), &date)?))
            }
            "chores.save" => Ok(json!(rewards::save_chore(&self.conn(), arg(&args, "chore")?)?)),
            "chores.delete" => {
                rewards::delete_chore(&self.conn(), &arg::<String>(&args, "id")?)?;
                Ok(ok())
            }
            "chores.complete" => {
                let date = opt_arg::<String>(&args, "date").unwrap_or_else(|| dates::fmt(dates::today()));
                Ok(json!(rewards::complete_chore(
                    &self.conn(),
                    &arg::<String>(&args, "choreId")?,
                    &arg::<String>(&args, "memberId")?,
                    &date,
                    opt_arg(&args, "byAdult").unwrap_or(false),
                )?))
            }
            "rewards.save" => Ok(json!(rewards::save_reward(&self.conn(), arg(&args, "reward")?)?)),
            "rewards.delete" => {
                rewards::delete_reward(&self.conn(), &arg::<String>(&args, "id")?)?;
                Ok(ok())
            }
            "rewards.redeem" => Ok(json!(rewards::redeem(&self.conn(), &arg::<String>(&args, "rewardId")?, &arg::<String>(&args, "memberId")?)?)),
            "points.list" => {
                let member: Option<String> = opt_arg(&args, "memberId");
                Ok(json!(rewards::list_points(&self.conn(), member.as_deref(), opt_arg(&args, "limit").unwrap_or(50))?))
            }
            "points.add" => Ok(json!(rewards::add_bonus(
                &self.conn(),
                &arg::<String>(&args, "memberId")?,
                arg(&args, "points")?,
                &opt_arg::<String>(&args, "description").unwrap_or_default(),
            )?)),
            "points.approve" => {
                rewards::approve(&self.conn(), &arg::<String>(&args, "id")?)?;
                Ok(ok())
            }
            "points.delete" => {
                rewards::delete_point(&self.conn(), &arg::<String>(&args, "id")?)?;
                Ok(ok())
            }

            // ---------- data ----------
            "data.export" => backup::export(&self.conn()),
            "data.import" => {
                let data: Value = arg(&args, "data")?;
                backup::import(&mut self.conn(), &data)?;
                seed::run(&self.conn())?;
                Ok(ok())
            }

            _ => bail!("Unknown command: {cmd}"),
        }
    }
}

#[cfg(test)]
mod tests;
