//! Data types shared by the database layer, the API dispatcher and the UI.
//! All types serialize to camelCase JSON so the TypeScript UI can use them directly.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Targets {
    pub calories: f64,
    pub protein: f64,
    pub carbs: f64,
    pub fat: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Member {
    pub id: String,
    pub name: String,
    /// "adult" or "child"
    pub kind: String,
    pub avatar: String,
    pub color: String,
    pub birth_year: Option<i32>,
    pub targets: Targets,
    /// Kettlebell weights in kg this person uses for light / medium / heavy work.
    pub kb_light: f64,
    pub kb_medium: f64,
    pub kb_heavy: f64,
    pub sort_order: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub household_name: String,
    /// "metric" or "imperial"
    pub units: String,
    pub ai_model: String,
    pub anthropic_api_key: String,
    /// How the app reaches Claude: "claudeCode" (the local `claude` command) or "api" (an API key).
    pub ai_provider: String,
    /// Optional full path to the `claude` command. Empty means find it automatically.
    pub claude_code_path: String,
    /// Convert imported recipes to the household's units.
    pub convert_import_units: bool,
    pub notifications: crate::reminders::NotificationSettings,
    pub rewards: crate::rewards::RewardSettings,
    pub energy: crate::extras::EnergySettings,
    pub offers: crate::offers::OfferSettings,
    /// The money sign the household uses, such as "$" or "£".
    pub currency: String,
    /// Kettlebells the household owns, in kg.
    pub owned_bells: Vec<f64>,
    pub week_starts_monday: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Ingredient {
    pub qty: Option<f64>,
    pub unit: String,
    pub item: String,
    pub note: String,
    pub raw: String,
    /// Optional heading such as "For the sauce".
    pub group: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Nutrition {
    pub calories: Option<f64>,
    pub protein: Option<f64>,
    pub carbs: Option<f64>,
    pub fat: Option<f64>,
    pub fiber: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Recipe {
    pub id: String,
    pub title: String,
    pub description: String,
    pub source_url: String,
    pub image_url: String,
    pub servings: f64,
    pub prep_minutes: Option<i64>,
    pub cook_minutes: Option<i64>,
    pub ingredients: Vec<Ingredient>,
    pub steps: Vec<String>,
    pub tags: Vec<String>,
    /// Per serving.
    pub nutrition: Nutrition,
    pub kid_friendly: bool,
    pub favorite: bool,
    pub rating: Option<i64>,
    pub notes: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct MealPlanEntry {
    pub id: String,
    pub date: String,
    /// breakfast | lunch | dinner | snack
    pub slot: String,
    pub recipe_id: Option<String>,
    pub title: String,
    pub servings: f64,
    /// Members eating this meal. Empty means the whole household.
    pub member_ids: Vec<String>,
    pub notes: String,
    // Read-only joined fields.
    pub recipe_title: Option<String>,
    pub recipe_image: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ShoppingItem {
    pub id: String,
    pub name: String,
    pub qty: String,
    pub category: String,
    pub checked: bool,
    /// "manual" or "plan"
    pub source: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct FoodEntry {
    pub id: String,
    pub member_id: String,
    pub date: String,
    pub slot: String,
    pub recipe_id: Option<String>,
    pub name: String,
    pub servings: f64,
    /// Totals for this entry (already multiplied by servings).
    pub calories: f64,
    pub protein: f64,
    pub carbs: f64,
    pub fat: f64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct BodyMetric {
    pub id: String,
    pub member_id: String,
    pub date: String,
    pub weight_kg: f64,
    pub notes: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Exercise {
    pub id: String,
    pub name: String,
    pub equipment: String,
    pub primary: String,
    pub secondary: Vec<String>,
    pub difficulty: String,
    /// "reps" or "time"
    pub set_type: String,
    pub description: String,
    pub notes: String,
    pub default_reps: Option<i64>,
    pub default_seconds: Option<i64>,
    pub default_rest: Option<i64>,
    pub tags: Vec<String>,
    pub kid_friendly: bool,
    pub custom: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct BlockItem {
    pub exercise_id: String,
    pub reps: Option<i64>,
    pub seconds: Option<i64>,
    /// "bodyweight" | "light" | "medium" | "heavy"
    pub load: String,
    pub per_side: bool,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Block {
    pub name: String,
    /// "sets" | "circuit" | "emom" | "amrap" | "intervals" | "ladder"
    pub kind: String,
    pub rounds: i64,
    /// Total minutes for EMOM / AMRAP blocks.
    pub minutes: Option<i64>,
    /// Work and rest seconds for interval blocks.
    pub work_sec: Option<i64>,
    pub rest_sec: Option<i64>,
    pub items: Vec<BlockItem>,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Workout {
    pub id: String,
    pub name: String,
    pub description: String,
    /// kettlebell | cycling | pilates
    pub sport: String,
    /// strength | conditioning | mobility | skill | kids | mixed | hiit | endurance | threshold | recovery | rest
    pub focus: String,
    pub level: String,
    pub est_minutes: i64,
    pub kid_friendly: bool,
    pub blocks: Vec<Block>,
    pub builtin: bool,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ScheduleEntry {
    pub id: String,
    pub member_id: String,
    pub date: String,
    pub workout_id: String,
    /// planned | done | skipped
    pub status: String,
    pub notes: String,
    pub log_id: Option<String>,
    pub workout_name: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct LoggedSet {
    pub exercise_id: String,
    pub block_index: i64,
    pub round: i64,
    pub reps: Option<i64>,
    pub seconds: Option<i64>,
    pub kg: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct WorkoutLog {
    pub id: String,
    pub member_id: String,
    pub workout_id: Option<String>,
    pub schedule_id: Option<String>,
    pub workout_name: String,
    pub date: String,
    pub duration_sec: i64,
    pub rpe: Option<i64>,
    pub notes: String,
    pub sets: Vec<LoggedSet>,
    pub volume_kg: f64,
    pub updated_at: String,
}
