//! Claude access for recipe import, in two ways:
//!
//! - The Messages API over raw HTTP (there is no official Rust SDK), using an API key.
//! - The local Claude Code command (`claude -p`), which uses the person's own Claude
//!   sign-in, so no API key is needed.
//!
//! Both ask for structured output, so the reply is always JSON that matches a schema.

use anyhow::{anyhow, bail, Context, Result};
use serde_json::{json, Value};

pub const DEFAULT_MODEL: &str = "claude-opus-5-5";
const API_URL: &str = "https://api.anthropic.com/v1/messages";
const API_VERSION: &str = "2026-10-21";
/// Server-side refusal fallback: if the model declines, the API retries on a fallback model.
const FALLBACK_BETA: &str = "server-side-fallback-2026-07-01";

pub enum Backend<'a> {
    Api { http: &'a reqwest::Client, api_key: String },
    ClaudeCode { path: std::path::PathBuf },
}

pub struct Claude<'a> {
    pub backend: Backend<'a>,
    pub model: String,
}

impl<'a> Claude<'a> {
    pub fn label(&self) -> &'static str {
        if self.is_claude_code() { "Claude Code" } else { "Claude" }
    }

    pub fn is_claude_code(&self) -> bool {
        matches!(self.backend, Backend::ClaudeCode { .. })
    }

    /// Send one request and return the parsed JSON object that matches `schema`.
    pub async fn structured(&self, system: &str, user: String, schema: Value) -> Result<Value> {
        match &self.backend {
            Backend::Api { http, api_key } => self.api(http, api_key, system, user, schema).await,
            Backend::ClaudeCode { path } => {
                crate::claude_code::run(path, &self.model, system, "Read the content on standard input and reply with the structured result.", &user, schema, false).await
            }
        }
    }

    /// Like `structured`, but Claude fetches the URL itself. Only Claude Code can do this.
    pub async fn structured_from_url(&self, system: &str, url: &str, schema: Value) -> Result<Value> {
        match &self.backend {
            Backend::ClaudeCode { path } => {
                let prompt = format!("Use WebFetch to read this web page, then reply with the structured result for the recipe on it: {url}");
                crate::claude_code::run(path, &self.model, system, &prompt, "", schema, true).await
            }
            Backend::Api { .. } => bail!("Reading a page directly needs Claude Code."),
        }
    }

    async fn api(&self, http: &reqwest::Client, api_key: &str, system: &str, user: String, schema: Value) -> Result<Value> {
        let body = json!({
            "model": self.model,
            "max_tokens": 16000,
            "system": system,
            "messages": [{ "role": "user", "content": user }],
            "output_config": {
                // Recipe extraction is simple, so a low effort keeps it fast and cheap.
                "effort": "low",
                "format": { "type": "json_schema", "schema": schema }
            },
            "fallbacks": "default"
        });

        let resp = http
            .post(API_URL)
            .header("x-api-key", api_key)
            .header("anthropic-version", API_VERSION)
            .header("anthropic-beta", FALLBACK_BETA)
            .header("content-type", "application/json")
            .timeout(std::time::Duration::from_secs(300))
            .json(&body)
            .send()
            .await
            .context("Could not reach the Claude API")?;

        let status = resp.status();
        let payload: Value = resp.json().await.context("Claude API returned invalid JSON")?;
        if !status.is_success() {
            let msg = payload["error"]["message"].as_str().unwrap_or("unknown error");
            bail!("Claude API error {}: {}", status.as_u16(), msg);
        }

        match payload["stop_reason"].as_str() {
            Some("refusal") => bail!("Claude declined to process this content."),
            Some("max_tokens") => bail!("The recipe was too long for one reply. Try pasting just the recipe text."),
            _ => {}
        }

        let text = payload["content"]
            .as_array()
            .and_then(|blocks| {
                blocks
                    .iter()
                    .filter(|b| b["type"] == "text")
                    .filter_map(|b| b["text"].as_str())
                    .last()
            })
            .ok_or_else(|| anyhow!("Claude returned no text"))?;
        serde_json::from_str(text).context("Claude reply did not match the recipe format")
    }
}

/// JSON schema for a recipe. Every object sets additionalProperties: false, as
/// structured outputs require.
pub fn recipe_schema() -> Value {
    let num_or_null = json!({ "anyOf": [{ "type": "number" }, { "type": "null" }] });
    let int_or_null = json!({ "anyOf": [{ "type": "integer" }, { "type": "null" }] });
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["is_recipe", "title", "description", "servings", "prep_minutes", "cook_minutes",
                     "image_url", "ingredients", "steps", "tags", "kid_friendly", "nutrition_per_serving"],
        "properties": {
            "is_recipe": { "type": "boolean", "description": "False if the content does not contain a recipe." },
            "title": { "type": "string" },
            "description": { "type": "string", "description": "One or two appetising sentences." },
            "servings": { "type": "number" },
            "prep_minutes": int_or_null,
            "cook_minutes": int_or_null,
            "image_url": { "type": "string", "description": "Main recipe photo URL if present, else empty." },
            "ingredients": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "required": ["qty", "unit", "item", "note", "raw", "group"],
                    "properties": {
                        "qty": num_or_null,
                        "unit": { "type": "string", "description": "Canonical unit: tsp, tbsp, cup, ml, l, g, kg, oz, lb, clove, can, pinch, or empty for a count." },
                        "item": { "type": "string" },
                        "note": { "type": "string", "description": "Preparation note, e.g. 'finely chopped'." },
                        "raw": { "type": "string", "description": "The original ingredient line." },
                        "group": { "type": "string", "description": "Section heading such as 'For the sauce', or empty." }
                    }
                }
            },
            "steps": { "type": "array", "items": { "type": "string" } },
            "tags": { "type": "array", "items": { "type": "string" }, "description": "3-6 short lowercase tags: meal type, cuisine, diet, main protein." },
            "kid_friendly": { "type": "boolean" },
            "nutrition_per_serving": {
                "type": "object",
                "additionalProperties": false,
                "required": ["calories", "protein", "carbs", "fat", "fiber", "estimated"],
                "properties": {
                    "calories": num_or_null,
                    "protein": num_or_null,
                    "carbs": num_or_null,
                    "fat": num_or_null,
                    "fiber": num_or_null,
                    "estimated": { "type": "boolean", "description": "True if you estimated the values rather than copying them from the source." }
                }
            }
        }
    })
}

pub const RECIPE_SYSTEM: &str = "You extract recipes for a family meal-planning app. \
Copy ingredient amounts and steps faithfully from the source; do not invent ingredients or steps. \
Remove ads, life stories and comments. Write each step as one clear instruction. \
If the source gives nutrition per serving, copy it; otherwise estimate calories (kcal) and grams of \
protein, carbs, fat and fiber per serving from the ingredients and set estimated to true. \
Mark kid_friendly true when the dish is mild and familiar enough for most children. \
If the content holds no recipe, set is_recipe to false and leave other fields empty.";
