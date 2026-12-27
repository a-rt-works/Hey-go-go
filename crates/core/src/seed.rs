//! First-run data: exercise catalogue, kettlebell workouts and family recipes.

use crate::models::{Exercise, Recipe, Workout};
use crate::store;
use anyhow::Result;
use rusqlite::Connection;

const EXERCISES: &str = include_str!("../seed/exercises.json");
const WORKOUTS: &str = include_str!("../seed/workouts.json");
const RECIPES: &str = include_str!("../seed/recipes.json");

/// Insert built-in exercises and workouts (refreshing them on upgrade) and,
/// on a brand-new database, the starter recipes.
pub fn run(c: &Connection) -> Result<()> {
    let exercises: Vec<Exercise> = serde_json::from_str(EXERCISES)?;
    for e in exercises {
        store::save_exercise(c, e)?;
    }
    let workouts: Vec<Workout> = serde_json::from_str(WORKOUTS)?;
    for w in workouts {
        store::save_workout(c, w)?;
    }
    let seeded: Option<String> = c
        .query_row("SELECT value FROM settings WHERE key = 'seeded_recipes'", [], |r| r.get(0))
        .ok();
    if seeded.is_none() {
        let recipes: Vec<Recipe> = serde_json::from_str(RECIPES)?;
        for mut r in recipes {
            // A fixed id, so two devices that start fresh hold the same starter recipes when they sync.
            if r.id.is_empty() {
                let slug: String = r.title.to_lowercase().chars().map(|ch| if ch.is_ascii_alphanumeric() { ch } else { '-' }).collect();
                r.id = format!("rc-{slug}");
            }
            store::save_recipe(c, r)?;
        }
        c.execute("INSERT INTO settings(key, value) VALUES('seeded_recipes', '1')", [])?;
    }
    Ok(())
}
