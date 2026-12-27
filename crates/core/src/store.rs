//! CRUD for every table. All functions take a plain `&Connection`.

use crate::db::{from_json, new_id, now, to_json};
use crate::ingredients;
use crate::models::*;
use anyhow::{anyhow, Result};
use rusqlite::{params, Connection, OptionalExtension, Row};
use std::collections::BTreeMap;

fn ensure_id(id: &mut String) {
    if id.trim().is_empty() {
        *id = new_id();
    }
}

// ---------------- settings ----------------

pub fn get_settings(c: &Connection) -> Result<Settings> {
    let mut stmt = c.prepare("SELECT key, value FROM settings")?;
    let map: BTreeMap<String, String> =
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?;
    let mut map = map;
    // The household's shared settings win over this device's old copies.
    let mut stmt = c.prepare("SELECT id, value FROM shared_settings")?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (k, v) = row?;
        if SHARED_SETTINGS.contains(&k.as_str()) {
            map.insert(k, v);
        }
    }
    let get = |k: &str| map.get(k).cloned().unwrap_or_default();
    Ok(Settings {
        offers: map.get("offers").and_then(|v| serde_json::from_str(v).ok()).unwrap_or_default(),
        household_name: get("household_name"),
        units: if get("units").is_empty() { "metric".into() } else { get("units") },
        ai_model: if get("ai_model").is_empty() { crate::claude::DEFAULT_MODEL.into() } else { get("ai_model") },
        anthropic_api_key: get("anthropic_api_key"),
        ai_provider: if get("ai_provider").is_empty() { "api".into() } else { get("ai_provider") },
        claude_code_path: get("claude_code_path"),
        convert_import_units: get("convert_import_units") != "false",
        notifications: map.get("notifications").and_then(|v| serde_json::from_str(v).ok()).unwrap_or_default(),
        energy: map.get("energy").and_then(|v| serde_json::from_str(v).ok()).unwrap_or_default(),
        currency: if get("currency").is_empty() { "$".into() } else { get("currency") },
        rewards: map.get("rewards").and_then(|v| serde_json::from_str(v).ok()).unwrap_or_default(),
        owned_bells: from_json(&map.get("owned_bells").cloned().unwrap_or_else(|| "[8,12,16,24]".into())),
        week_starts_monday: get("week_starts_monday") != "false",
    })
}

pub fn save_settings(c: &Connection, s: &Settings) -> Result<()> {
    let pairs = [
        ("household_name", s.household_name.clone()),
        ("units", s.units.clone()),
        ("ai_model", s.ai_model.clone()),
        ("anthropic_api_key", s.anthropic_api_key.trim().to_string()),
        ("ai_provider", s.ai_provider.clone()),
        ("claude_code_path", s.claude_code_path.trim().to_string()),
        ("convert_import_units", s.convert_import_units.to_string()),
        ("notifications", to_json(&s.notifications)),
        ("rewards", to_json(&s.rewards)),
        ("energy", to_json(&s.energy)),
        ("currency", s.currency.trim().to_string()),
        ("owned_bells", to_json(&s.owned_bells)),
        ("week_starts_monday", s.week_starts_monday.to_string()),
        ("offers", to_json(&s.offers)),
    ];
    for (k, v) in pairs {
        if SHARED_SETTINGS.contains(&k) {
            // Write only real changes, so sync sends only real changes.
            let old: Option<String> = c.query_row("SELECT value FROM shared_settings WHERE id = ?1", [k], |r| r.get(0)).optional()?;
            if old.as_deref() != Some(v.as_str()) {
                c.execute(
                    "INSERT INTO shared_settings(id, value, updated_at) VALUES(?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
                    params![k, v, crate::db::now()],
                )?;
            }
            continue;
        }
        c.execute(
            "INSERT INTO settings(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![k, v],
        )?;
    }
    Ok(())
}

/// Settings that belong to the household, so every device shares them. The rest belong to one device.
pub const SHARED_SETTINGS: &[&str] =
    &["household_name", "units", "convert_import_units", "notifications", "rewards", "energy", "currency", "owned_bells", "week_starts_monday", "offers"];

/// One-time move of the household's settings into the shared table.
pub fn share_settings(c: &Connection) -> Result<()> {
    for k in SHARED_SETTINGS {
        let Some(mut v) = c.query_row("SELECT value FROM settings WHERE key = ?1", [k], |r| r.get::<_, String>(0)).optional()? else { continue };
        if *k == "rewards" {
            if let Ok(mut r) = serde_json::from_str::<crate::rewards::RewardSettings>(&v) {
                if !r.pin.is_empty() && !r.pin.starts_with("h1$") {
                    r.pin = crate::rewards::hash_pin(&r.pin);
                    v = to_json(&r);
                }
            }
        }
        c.execute("INSERT OR IGNORE INTO shared_settings(id, value, updated_at) VALUES(?1, ?2, ?3)", params![k, v, crate::db::now()])?;
        c.execute("DELETE FROM settings WHERE key = ?1", [k])?;
    }
    Ok(())
}

// ---------------- members ----------------

fn member_row(r: &Row) -> rusqlite::Result<Member> {
    Ok(Member {
        id: r.get("id")?,
        name: r.get("name")?,
        kind: r.get("kind")?,
        avatar: r.get("avatar")?,
        color: r.get("color")?,
        birth_year: r.get("birth_year")?,
        targets: from_json(&r.get::<_, String>("targets")?),
        kb_light: r.get("kb_light")?,
        kb_medium: r.get("kb_medium")?,
        kb_heavy: r.get("kb_heavy")?,
        sort_order: r.get("sort_order")?,
        updated_at: r.get("updated_at")?,
    })
}

pub fn list_members(c: &Connection) -> Result<Vec<Member>> {
    let mut stmt = c.prepare("SELECT * FROM members ORDER BY sort_order, name")?;
    let rows = stmt.query_map([], member_row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn get_member(c: &Connection, id: &str) -> Result<Member> {
    c.query_row("SELECT * FROM members WHERE id = ?1", [id], member_row)
        .optional()?
        .ok_or_else(|| anyhow!("Family member not found"))
}

pub fn save_member(c: &Connection, mut m: Member) -> Result<Member> {
    ensure_id(&mut m.id);
    m.updated_at = now();
    c.execute(
        "INSERT INTO members(id, name, kind, avatar, color, birth_year, targets, kb_light, kb_medium, kb_heavy, sort_order, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, kind=excluded.kind, avatar=excluded.avatar, color=excluded.color,
           birth_year=excluded.birth_year, targets=excluded.targets, kb_light=excluded.kb_light, kb_medium=excluded.kb_medium,
           kb_heavy=excluded.kb_heavy, sort_order=excluded.sort_order, updated_at=excluded.updated_at",
        params![m.id, m.name, m.kind, m.avatar, m.color, m.birth_year, to_json(&m.targets), m.kb_light, m.kb_medium, m.kb_heavy, m.sort_order, m.updated_at],
    )?;
    Ok(m)
}

pub fn delete_member(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM members WHERE id = ?1", [id])?;
    Ok(())
}

// ---------------- recipes ----------------

fn recipe_row(r: &Row) -> rusqlite::Result<Recipe> {
    Ok(Recipe {
        id: r.get("id")?,
        title: r.get("title")?,
        description: r.get("description")?,
        source_url: r.get("source_url")?,
        image_url: r.get("image_url")?,
        servings: r.get("servings")?,
        prep_minutes: r.get("prep_minutes")?,
        cook_minutes: r.get("cook_minutes")?,
        ingredients: from_json(&r.get::<_, String>("ingredients")?),
        steps: from_json(&r.get::<_, String>("steps")?),
        tags: from_json(&r.get::<_, String>("tags")?),
        nutrition: from_json(&r.get::<_, String>("nutrition")?),
        kid_friendly: r.get("kid_friendly")?,
        favorite: r.get("favorite")?,
        rating: r.get("rating")?,
        notes: r.get("notes")?,
        created_at: r.get("created_at")?,
        updated_at: r.get("updated_at")?,
    })
}

pub fn list_recipes(c: &Connection) -> Result<Vec<Recipe>> {
    let mut stmt = c.prepare("SELECT * FROM recipes ORDER BY favorite DESC, title COLLATE NOCASE")?;
    let rows = stmt.query_map([], recipe_row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn get_recipe(c: &Connection, id: &str) -> Result<Recipe> {
    c.query_row("SELECT * FROM recipes WHERE id = ?1", [id], recipe_row)
        .optional()?
        .ok_or_else(|| anyhow!("Recipe not found"))
}

pub fn save_recipe(c: &Connection, mut r: Recipe) -> Result<Recipe> {
    ensure_id(&mut r.id);
    let ts = now();
    if r.created_at.is_empty() {
        r.created_at = ts.clone();
    }
    r.updated_at = ts;
    if r.servings <= 0.0 {
        r.servings = 4.0;
    }
    // Fill structured fields for any ingredient that only has a raw line.
    for ing in r.ingredients.iter_mut() {
        if ing.item.trim().is_empty() && !ing.raw.trim().is_empty() {
            let group = std::mem::take(&mut ing.group);
            *ing = ingredients::parse_line(&ing.raw);
            ing.group = group;
        }
    }
    r.ingredients.retain(|i| !i.item.trim().is_empty());
    r.steps.retain(|s| !s.trim().is_empty());
    let mut tags: Vec<String> = r.tags.iter().map(|t| t.trim().to_lowercase()).filter(|t| !t.is_empty()).collect();
    tags.sort();
    tags.dedup();
    r.tags = tags;
    c.execute(
        "INSERT INTO recipes(id, title, description, source_url, image_url, servings, prep_minutes, cook_minutes, ingredients, steps, tags, nutrition, kid_friendly, favorite, rating, notes, created_at, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
         ON CONFLICT(id) DO UPDATE SET title=excluded.title, description=excluded.description, source_url=excluded.source_url,
           image_url=excluded.image_url, servings=excluded.servings, prep_minutes=excluded.prep_minutes, cook_minutes=excluded.cook_minutes,
           ingredients=excluded.ingredients, steps=excluded.steps, tags=excluded.tags, nutrition=excluded.nutrition,
           kid_friendly=excluded.kid_friendly, favorite=excluded.favorite, rating=excluded.rating, notes=excluded.notes, updated_at=excluded.updated_at",
        params![
            r.id, r.title, r.description, r.source_url, r.image_url, r.servings, r.prep_minutes, r.cook_minutes,
            to_json(&r.ingredients), to_json(&r.steps), to_json(&r.tags), to_json(&r.nutrition),
            r.kid_friendly, r.favorite, r.rating, r.notes, r.created_at, r.updated_at
        ],
    )?;
    Ok(r)
}

pub fn delete_recipe(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM recipes WHERE id = ?1", [id])?;
    Ok(())
}

// ---------------- meal plan ----------------

fn plan_row(r: &Row) -> rusqlite::Result<MealPlanEntry> {
    Ok(MealPlanEntry {
        id: r.get("id")?,
        date: r.get("date")?,
        slot: r.get("slot")?,
        recipe_id: r.get("recipe_id")?,
        title: r.get("title")?,
        servings: r.get("servings")?,
        member_ids: from_json(&r.get::<_, String>("member_ids")?),
        notes: r.get("notes")?,
        recipe_title: r.get("recipe_title")?,
        recipe_image: r.get("recipe_image")?,
        updated_at: r.get("updated_at")?,
    })
}

pub fn list_plan(c: &Connection, start: &str, end: &str) -> Result<Vec<MealPlanEntry>> {
    let mut stmt = c.prepare(
        "SELECT p.*, r.title AS recipe_title, r.image_url AS recipe_image FROM meal_plan p
         LEFT JOIN recipes r ON r.id = p.recipe_id
         WHERE p.date >= ?1 AND p.date <= ?2
         ORDER BY p.date, CASE p.slot WHEN 'breakfast' THEN 0 WHEN 'lunch' THEN 1 WHEN 'dinner' THEN 2 ELSE 3 END",
    )?;
    let rows = stmt.query_map(params![start, end], plan_row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn save_plan(c: &Connection, mut p: MealPlanEntry) -> Result<MealPlanEntry> {
    ensure_id(&mut p.id);
    p.updated_at = now();
    if p.servings <= 0.0 {
        p.servings = 1.0;
    }
    c.execute(
        "INSERT INTO meal_plan(id, date, slot, recipe_id, title, servings, member_ids, notes, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT(id) DO UPDATE SET date=excluded.date, slot=excluded.slot, recipe_id=excluded.recipe_id, title=excluded.title,
           servings=excluded.servings, member_ids=excluded.member_ids, notes=excluded.notes, updated_at=excluded.updated_at",
        params![p.id, p.date, p.slot, p.recipe_id, p.title, p.servings, to_json(&p.member_ids), p.notes, p.updated_at],
    )?;
    Ok(p)
}

pub fn delete_plan(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM meal_plan WHERE id = ?1", [id])?;
    Ok(())
}

/// Copy every meal from the 7 days starting `from` to the 7 days starting `to`.
pub fn copy_plan_week(c: &Connection, from: &str, to: &str) -> Result<usize> {
    let f = crate::dates::parse(from)?;
    let t = crate::dates::parse(to)?;
    let offset = t - f;
    let end = crate::dates::fmt(f + chrono::Duration::days(6));
    let entries = list_plan(c, from, &end)?;
    let n = entries.len();
    for mut e in entries {
        e.id = String::new();
        e.date = crate::dates::fmt(crate::dates::parse(&e.date)? + offset);
        save_plan(c, e)?;
    }
    Ok(n)
}

// ---------------- shopping ----------------

fn shopping_row(r: &Row) -> rusqlite::Result<ShoppingItem> {
    Ok(ShoppingItem {
        id: r.get("id")?,
        name: r.get("name")?,
        qty: r.get("qty")?,
        category: r.get("category")?,
        checked: r.get("checked")?,
        source: r.get("source")?,
        updated_at: r.get("updated_at")?,
    })
}

pub fn list_shopping(c: &Connection) -> Result<Vec<ShoppingItem>> {
    let mut stmt = c.prepare("SELECT * FROM shopping_items ORDER BY checked, category, name COLLATE NOCASE")?;
    let rows = stmt.query_map([], shopping_row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn save_shopping(c: &Connection, mut s: ShoppingItem) -> Result<ShoppingItem> {
    ensure_id(&mut s.id);
    s.updated_at = now();
    if s.category.is_empty() {
        s.category = ingredients::categorize(&s.name).to_string();
    }
    if s.source.is_empty() {
        s.source = "manual".into();
    }
    c.execute(
        "INSERT INTO shopping_items(id, name, qty, category, checked, source, updated_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, qty=excluded.qty, category=excluded.category, checked=excluded.checked,
           source=excluded.source, updated_at=excluded.updated_at",
        params![s.id, s.name, s.qty, s.category, s.checked, s.source, s.updated_at],
    )?;
    Ok(s)
}

pub fn delete_shopping(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM shopping_items WHERE id = ?1", [id])?;
    Ok(())
}

pub fn clear_checked_shopping(c: &Connection) -> Result<()> {
    c.execute("DELETE FROM shopping_items WHERE checked = 1", [])?;
    Ok(())
}

/// Rebuild the plan-generated part of the shopping list from meals between `start` and `end`.
/// Manual items stay. Plan items the user already ticked off also stay ticked.
pub fn generate_shopping(c: &Connection, start: &str, end: &str) -> Result<Vec<ShoppingItem>> {
    let plan = list_plan(c, start, end)?;
    // key -> (display name, unit, qty sum, has qty, notes of qty-less lines)
    let mut agg: BTreeMap<(String, String), (String, f64, bool)> = BTreeMap::new();
    for entry in plan.iter() {
        let Some(rid) = &entry.recipe_id else { continue };
        let Ok(recipe) = get_recipe(c, rid) else { continue };
        let scale = if recipe.servings > 0.0 { entry.servings / recipe.servings } else { 1.0 };
        for ing in recipe.ingredients.iter() {
            let key = ingredients::merge_key(ing);
            let slot = agg.entry(key).or_insert((ing.item.clone(), 0.0, false));
            if let Some(q) = ing.qty {
                slot.1 += q * scale;
                slot.2 = true;
            }
        }
    }

    let checked: std::collections::HashSet<String> = list_shopping(c)?
        .into_iter()
        .filter(|s| s.source == "plan" && s.checked)
        .map(|s| s.name.to_lowercase())
        .collect();
    c.execute("DELETE FROM shopping_items WHERE source = 'plan'", [])?;

    let pantry = crate::extras::pantry_names(c)?;
    for ((_, unit), (name, qty, has_qty)) in agg {
        // The household already has this.
        if pantry.contains(&crate::extras::pantry_key(&name)) {
            continue;
        }
        let qty_text = if has_qty {
            let q = ingredients::format_qty(qty);
            if unit.is_empty() { q } else { format!("{q} {unit}") }
        } else {
            String::new()
        };
        let item = ShoppingItem {
            name: name.clone(),
            qty: qty_text,
            category: ingredients::categorize(&name).to_string(),
            checked: checked.contains(&name.to_lowercase()),
            source: "plan".into(),
            ..Default::default()
        };
        save_shopping(c, item)?;
    }
    list_shopping(c)
}

// ---------------- food log ----------------

fn food_row(r: &Row) -> rusqlite::Result<FoodEntry> {
    Ok(FoodEntry {
        id: r.get("id")?,
        member_id: r.get("member_id")?,
        date: r.get("date")?,
        slot: r.get("slot")?,
        recipe_id: r.get("recipe_id")?,
        name: r.get("name")?,
        servings: r.get("servings")?,
        calories: r.get("calories")?,
        protein: r.get("protein")?,
        carbs: r.get("carbs")?,
        fat: r.get("fat")?,
        updated_at: r.get("updated_at")?,
    })
}

pub fn list_food(c: &Connection, member_id: &str, start: &str, end: &str) -> Result<Vec<FoodEntry>> {
    let mut stmt = c.prepare(
        "SELECT * FROM food_log WHERE member_id = ?1 AND date >= ?2 AND date <= ?3
         ORDER BY date, CASE slot WHEN 'breakfast' THEN 0 WHEN 'lunch' THEN 1 WHEN 'dinner' THEN 2 ELSE 3 END",
    )?;
    let rows = stmt.query_map(params![member_id, start, end], food_row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn save_food(c: &Connection, mut f: FoodEntry) -> Result<FoodEntry> {
    ensure_id(&mut f.id);
    f.updated_at = now();
    c.execute(
        "INSERT INTO food_log(id, member_id, date, slot, recipe_id, name, servings, calories, protein, carbs, fat, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
         ON CONFLICT(id) DO UPDATE SET member_id=excluded.member_id, date=excluded.date, slot=excluded.slot, recipe_id=excluded.recipe_id,
           name=excluded.name, servings=excluded.servings, calories=excluded.calories, protein=excluded.protein, carbs=excluded.carbs,
           fat=excluded.fat, updated_at=excluded.updated_at",
        params![f.id, f.member_id, f.date, f.slot, f.recipe_id, f.name, f.servings, f.calories, f.protein, f.carbs, f.fat, f.updated_at],
    )?;
    Ok(f)
}

pub fn delete_food(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM food_log WHERE id = ?1", [id])?;
    Ok(())
}

/// Build a food log entry from a recipe and a number of servings.
pub fn food_from_recipe(recipe: &Recipe, member_id: &str, date: &str, slot: &str, servings: f64) -> FoodEntry {
    let n = &recipe.nutrition;
    FoodEntry {
        member_id: member_id.into(),
        date: date.into(),
        slot: slot.into(),
        recipe_id: Some(recipe.id.clone()),
        name: recipe.title.clone(),
        servings,
        calories: n.calories.unwrap_or(0.0) * servings,
        protein: n.protein.unwrap_or(0.0) * servings,
        carbs: n.carbs.unwrap_or(0.0) * servings,
        fat: n.fat.unwrap_or(0.0) * servings,
        ..Default::default()
    }
}

/// Log every planned meal on `date` that this member eats and has not yet logged.
pub fn log_planned_meals(c: &Connection, member_id: &str, date: &str, portion: f64) -> Result<usize> {
    let existing = list_food(c, member_id, date, date)?;
    let mut n = 0;
    for e in list_plan(c, date, date)? {
        if !e.member_ids.is_empty() && !e.member_ids.iter().any(|m| m == member_id) {
            continue;
        }
        let Some(rid) = &e.recipe_id else { continue };
        if existing.iter().any(|f| f.recipe_id.as_deref() == Some(rid) && f.slot == e.slot) {
            continue;
        }
        let recipe = get_recipe(c, rid)?;
        save_food(c, food_from_recipe(&recipe, member_id, date, &e.slot, portion))?;
        n += 1;
    }
    Ok(n)
}

// ---------------- body metrics ----------------

fn metric_row(r: &Row) -> rusqlite::Result<BodyMetric> {
    Ok(BodyMetric {
        id: r.get("id")?,
        member_id: r.get("member_id")?,
        date: r.get("date")?,
        weight_kg: r.get("weight_kg")?,
        notes: r.get("notes")?,
        updated_at: r.get("updated_at")?,
    })
}

pub fn list_metrics(c: &Connection, member_id: &str) -> Result<Vec<BodyMetric>> {
    let mut stmt = c.prepare("SELECT * FROM body_metrics WHERE member_id = ?1 ORDER BY date")?;
    let rows = stmt.query_map([member_id], metric_row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn save_metric(c: &Connection, mut m: BodyMetric) -> Result<BodyMetric> {
    ensure_id(&mut m.id);
    m.updated_at = now();
    c.execute(
        "INSERT INTO body_metrics(id, member_id, date, weight_kg, notes, updated_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(id) DO UPDATE SET date=excluded.date, weight_kg=excluded.weight_kg, notes=excluded.notes, updated_at=excluded.updated_at",
        params![m.id, m.member_id, m.date, m.weight_kg, m.notes, m.updated_at],
    )?;
    Ok(m)
}

pub fn delete_metric(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM body_metrics WHERE id = ?1", [id])?;
    Ok(())
}

// ---------------- exercises ----------------

fn exercise_row(r: &Row) -> rusqlite::Result<Exercise> {
    Ok(Exercise {
        id: r.get("id")?,
        name: r.get("name")?,
        equipment: r.get("equipment")?,
        primary: r.get("primary_muscle")?,
        secondary: from_json(&r.get::<_, String>("secondary")?),
        difficulty: r.get("difficulty")?,
        set_type: r.get("set_type")?,
        description: r.get("description")?,
        notes: r.get("notes")?,
        default_reps: r.get("default_reps")?,
        default_seconds: r.get("default_seconds")?,
        default_rest: r.get("default_rest")?,
        tags: from_json(&r.get::<_, String>("tags")?),
        kid_friendly: r.get("kid_friendly")?,
        custom: r.get("custom")?,
    })
}

pub fn list_exercises(c: &Connection) -> Result<Vec<Exercise>> {
    let mut stmt = c.prepare("SELECT * FROM exercises ORDER BY equipment DESC, name")?;
    let rows = stmt.query_map([], exercise_row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn save_exercise(c: &Connection, mut e: Exercise) -> Result<Exercise> {
    ensure_id(&mut e.id);
    c.execute(
        "INSERT INTO exercises(id, name, equipment, primary_muscle, secondary, difficulty, set_type, description, notes, default_reps, default_seconds, default_rest, tags, kid_friendly, custom)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, equipment=excluded.equipment, primary_muscle=excluded.primary_muscle,
           secondary=excluded.secondary, difficulty=excluded.difficulty, set_type=excluded.set_type, description=excluded.description,
           notes=excluded.notes, default_reps=excluded.default_reps, default_seconds=excluded.default_seconds, default_rest=excluded.default_rest,
           tags=excluded.tags, kid_friendly=excluded.kid_friendly, custom=excluded.custom",
        params![
            e.id, e.name, e.equipment, e.primary, to_json(&e.secondary), e.difficulty, e.set_type, e.description, e.notes,
            e.default_reps, e.default_seconds, e.default_rest, to_json(&e.tags), e.kid_friendly, e.custom
        ],
    )?;
    Ok(e)
}

// ---------------- workouts ----------------

fn workout_row(r: &Row) -> rusqlite::Result<Workout> {
    Ok(Workout {
        id: r.get("id")?,
        name: r.get("name")?,
        description: r.get("description")?,
        sport: r.get("sport")?,
        focus: r.get("focus")?,
        level: r.get("level")?,
        est_minutes: r.get("est_minutes")?,
        kid_friendly: r.get("kid_friendly")?,
        blocks: from_json(&r.get::<_, String>("blocks")?),
        builtin: r.get("builtin")?,
        updated_at: r.get("updated_at")?,
    })
}

pub fn list_workouts(c: &Connection) -> Result<Vec<Workout>> {
    let mut stmt = c.prepare("SELECT * FROM workouts ORDER BY builtin DESC, kid_friendly, name")?;
    let rows = stmt.query_map([], workout_row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn get_workout(c: &Connection, id: &str) -> Result<Workout> {
    c.query_row("SELECT * FROM workouts WHERE id = ?1", [id], workout_row)
        .optional()?
        .ok_or_else(|| anyhow!("Workout not found"))
}

pub fn save_workout(c: &Connection, mut w: Workout) -> Result<Workout> {
    ensure_id(&mut w.id);
    w.updated_at = now();
    c.execute(
        "INSERT INTO workouts(id, name, description, focus, level, est_minutes, kid_friendly, blocks, builtin, updated_at, sport)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description, focus=excluded.focus, level=excluded.level, sport=excluded.sport,
           est_minutes=excluded.est_minutes, kid_friendly=excluded.kid_friendly, blocks=excluded.blocks, builtin=excluded.builtin,
           updated_at=excluded.updated_at",
        params![w.id, w.name, w.description, w.focus, w.level, w.est_minutes, w.kid_friendly, to_json(&w.blocks), w.builtin, w.updated_at,
            if w.sport.is_empty() { "kettlebell" } else { w.sport.as_str() }],
    )?;
    Ok(w)
}

pub fn delete_workout(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM workouts WHERE id = ?1", [id])?;
    Ok(())
}

// ---------------- schedule ----------------

fn schedule_row(r: &Row) -> rusqlite::Result<ScheduleEntry> {
    Ok(ScheduleEntry {
        id: r.get("id")?,
        member_id: r.get("member_id")?,
        date: r.get("date")?,
        workout_id: r.get("workout_id")?,
        status: r.get("status")?,
        notes: r.get("notes")?,
        log_id: r.get("log_id")?,
        workout_name: r.get("workout_name")?,
        updated_at: r.get("updated_at")?,
    })
}

pub fn list_schedule(c: &Connection, start: &str, end: &str, member_id: Option<&str>) -> Result<Vec<ScheduleEntry>> {
    let mut stmt = c.prepare(
        "SELECT s.*, w.name AS workout_name FROM schedule s JOIN workouts w ON w.id = s.workout_id
         WHERE s.date >= ?1 AND s.date <= ?2 AND (?3 IS NULL OR s.member_id = ?3)
         ORDER BY s.date",
    )?;
    let rows = stmt.query_map(params![start, end, member_id], schedule_row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn save_schedule(c: &Connection, mut s: ScheduleEntry) -> Result<ScheduleEntry> {
    ensure_id(&mut s.id);
    s.updated_at = now();
    if s.status.is_empty() {
        s.status = "planned".into();
    }
    c.execute(
        "INSERT INTO schedule(id, member_id, date, workout_id, status, notes, log_id, updated_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(id) DO UPDATE SET member_id=excluded.member_id, date=excluded.date, workout_id=excluded.workout_id,
           status=excluded.status, notes=excluded.notes, log_id=excluded.log_id, updated_at=excluded.updated_at",
        params![s.id, s.member_id, s.date, s.workout_id, s.status, s.notes, s.log_id, s.updated_at],
    )?;
    Ok(s)
}

pub fn delete_schedule(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM schedule WHERE id = ?1", [id])?;
    Ok(())
}

// ---------------- workout logs ----------------

fn log_row(r: &Row) -> rusqlite::Result<WorkoutLog> {
    Ok(WorkoutLog {
        id: r.get("id")?,
        member_id: r.get("member_id")?,
        workout_id: r.get("workout_id")?,
        schedule_id: r.get("schedule_id")?,
        workout_name: r.get("workout_name")?,
        date: r.get("date")?,
        duration_sec: r.get("duration_sec")?,
        rpe: r.get("rpe")?,
        notes: r.get("notes")?,
        sets: from_json(&r.get::<_, String>("sets")?),
        volume_kg: r.get("volume_kg")?,
        updated_at: r.get("updated_at")?,
    })
}

pub fn list_logs(c: &Connection, member_id: Option<&str>, limit: i64) -> Result<Vec<WorkoutLog>> {
    let mut stmt = c.prepare(
        "SELECT * FROM workout_logs WHERE (?1 IS NULL OR member_id = ?1) ORDER BY date DESC, updated_at DESC LIMIT ?2",
    )?;
    let rows = stmt.query_map(params![member_id, limit], log_row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn get_log(c: &Connection, id: &str) -> Result<WorkoutLog> {
    c.query_row("SELECT * FROM workout_logs WHERE id = ?1", [id], log_row)
        .optional()?
        .ok_or_else(|| anyhow!("Workout log not found"))
}

pub fn save_log(c: &Connection, mut l: WorkoutLog) -> Result<WorkoutLog> {
    ensure_id(&mut l.id);
    l.updated_at = now();
    l.volume_kg = l.sets.iter().map(|s| s.kg.unwrap_or(0.0) * s.reps.unwrap_or(0) as f64).sum();
    c.execute(
        "INSERT INTO workout_logs(id, member_id, workout_id, schedule_id, workout_name, date, duration_sec, rpe, notes, sets, volume_kg, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
         ON CONFLICT(id) DO UPDATE SET workout_id=excluded.workout_id, schedule_id=excluded.schedule_id, workout_name=excluded.workout_name,
           date=excluded.date, duration_sec=excluded.duration_sec, rpe=excluded.rpe, notes=excluded.notes, sets=excluded.sets,
           volume_kg=excluded.volume_kg, updated_at=excluded.updated_at",
        params![l.id, l.member_id, l.workout_id, l.schedule_id, l.workout_name, l.date, l.duration_sec, l.rpe, l.notes, to_json(&l.sets), l.volume_kg, l.updated_at],
    )?;
    // Mark the matching schedule entry as done.
    if let Some(sid) = &l.schedule_id {
        c.execute(
            "UPDATE schedule SET status = 'done', log_id = ?1, updated_at = ?2 WHERE id = ?3",
            params![l.id, l.updated_at, sid],
        )?;
    }
    Ok(l)
}

pub fn delete_log(c: &Connection, id: &str) -> Result<()> {
    c.execute("UPDATE schedule SET status = 'planned', log_id = NULL WHERE log_id = ?1", [id])?;
    c.execute("DELETE FROM workout_logs WHERE id = ?1", [id])?;
    Ok(())
}
