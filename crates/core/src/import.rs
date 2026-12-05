//! Import recipes from a web link or pasted text.
//!
//! Strategy:
//! 1. Fetch the page and look for schema.org `Recipe` JSON-LD (most recipe sites publish it).
//! 2. If an API key is set, ask Claude to clean the data up and fill in nutrition. With no
//!    JSON-LD, Claude reads the visible page text instead.
//! 3. With no API key, JSON-LD alone still gives a good result on most sites.

use crate::claude::{self, Claude};
use crate::ingredients;
use crate::models::{Ingredient, Nutrition, Recipe};
use anyhow::{anyhow, bail, Context, Result};
use scraper::{Html, Selector};
use serde_json::Value;

/// Upper bound on page text sent to Claude. Recipe pages are far smaller once
/// scripts and markup are removed; this only guards against pathological pages.
const MAX_TEXT_CHARS: usize = 200_000;

pub struct ImportResult {
    pub recipe: Recipe,
    pub method: String,
    pub warnings: Vec<String>,
}

pub async fn fetch_page(http: &reqwest::Client, url: &str) -> Result<String> {
    let parsed = reqwest::Url::parse(url).context("That does not look like a valid link")?;
    if !matches!(parsed.scheme(), "http" | "https") {
        bail!("Only http and https links can be imported");
    }
    let resp = http
        .get(parsed)
        .header(
            "user-agent",
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
        )
        .header("accept", "text/html,application/xhtml+xml")
        .header("accept-language", "en")
        .timeout(std::time::Duration::from_secs(30))
        .send()
        .await
        .context("Could not download the page")?;
    if !resp.status().is_success() {
        bail!("The site answered with HTTP {}", resp.status().as_u16());
    }
    Ok(resp.text().await?)
}

pub async fn import_url(http: &reqwest::Client, url: &str, ai: Option<Claude<'_>>, hint: &str) -> Result<ImportResult> {
    let html = match fetch_page(http, url).await {
        Ok(h) => h,
        // Some sites block simple downloads. Claude Code can fetch the page itself.
        Err(e) => match &ai {
            Some(ai) if ai.is_claude_code() => {
                let v = ai.structured_from_url(&system_with(hint), url, claude::recipe_schema()).await?;
                if v["is_recipe"] == false {
                    bail!("Claude could not find a recipe on that page.");
                }
                let mut recipe = recipe_from_ai(&v);
                recipe.source_url = url.to_string();
                return Ok(ImportResult {
                    recipe,
                    method: "Claude Code (read the page)".into(),
                    warnings: vec![format!("The app could not download the page ({e}), so Claude Code read it instead.")],
                });
            }
            _ => return Err(e),
        },
    };
    let (ld, text, og_image) = {
        // scraper::Html is not Send, so keep it inside this block.
        let doc = Html::parse_document(&html);
        (find_recipe_json_ld(&doc), visible_text(&doc), og_image(&doc))
    };
    let mut warnings = vec![];

    let mut result = match (ld, ai) {
        (Some(ld), Some(ai)) => {
            // Small, clean input: let Claude normalise it and estimate nutrition.
            let input = format!("Source URL: {url}\n\nschema.org Recipe data from the page:\n{}", serde_json::to_string_pretty(&ld)?);
            match ai_extract(&ai, input, hint).await {
                Ok(r) => ImportResult { recipe: r, method: format!("Recipe data + {}", ai.label()), warnings: vec![] },
                Err(e) => {
                    warnings.push(format!("Claude could not refine the recipe ({e}); used the page's recipe data."));
                    ImportResult { recipe: from_json_ld(&ld), method: "Recipe data".into(), warnings: vec![] }
                }
            }
        }
        (Some(ld), None) => ImportResult { recipe: from_json_ld(&ld), method: "Recipe data".into(), warnings: vec![] },
        (None, Some(ai)) => {
            let mut text = text;
            if text.chars().count() > MAX_TEXT_CHARS {
                text = text.chars().take(MAX_TEXT_CHARS).collect();
                warnings.push("The page was very long, so only the first part was read.".into());
            }
            let input = format!("Source URL: {url}\n\nVisible text of the web page:\n{text}");
            ImportResult { recipe: ai_extract(&ai, input, hint).await?, method: ai.label().into(), warnings: vec![] }
        }
        (None, None) => bail!(
            "This page has no machine-readable recipe. Set up AI recipe import in Settings so Claude can read it."
        ),
    };

    result.warnings.extend(warnings);
    let r = &mut result.recipe;
    r.source_url = url.to_string();
    if r.image_url.is_empty() {
        r.image_url = og_image.unwrap_or_default();
    }
    if r.title.trim().is_empty() {
        bail!("No recipe was found on that page.");
    }
    Ok(result)
}

pub async fn import_text(text: &str, ai: Claude<'_>, hint: &str) -> Result<ImportResult> {
    let input = format!("Recipe text pasted by the user:\n{text}");
    let recipe = ai_extract(&ai, input, hint).await?;
    Ok(ImportResult { recipe, method: ai.label().into(), warnings: vec![] })
}

/// Ask Claude to estimate nutrition for an existing recipe.
pub async fn estimate_nutrition(recipe: &Recipe, ai: Claude<'_>) -> Result<Nutrition> {
    let lines: Vec<String> = recipe.ingredients.iter().map(|i| if i.raw.is_empty() { i.item.clone() } else { i.raw.clone() }).collect();
    let input = format!(
        "Recipe: {}\nServings: {}\nIngredients:\n{}\n\nSteps:\n{}",
        recipe.title,
        recipe.servings,
        lines.join("\n"),
        recipe.steps.join("\n")
    );
    let v = ai_extract(&ai, input, "").await?;
    Ok(v.nutrition)
}

fn system_with(hint: &str) -> String {
    if hint.is_empty() { claude::RECIPE_SYSTEM.to_string() } else { format!("{}\n\n{hint}", claude::RECIPE_SYSTEM) }
}

async fn ai_extract(ai: &Claude<'_>, input: String, hint: &str) -> Result<Recipe> {
    let v = ai.structured(&system_with(hint), input, claude::recipe_schema()).await?;
    if v["is_recipe"] == false {
        bail!("Claude could not find a recipe in that content.");
    }
    Ok(recipe_from_ai(&v))
}

fn recipe_from_ai(v: &Value) -> Recipe {
    let s = |k: &str| v[k].as_str().unwrap_or_default().trim().to_string();
    let ingredients = v["ingredients"]
        .as_array()
        .map(|a| {
            a.iter()
                .map(|i| Ingredient {
                    qty: i["qty"].as_f64(),
                    unit: ingredients::normalize_unit(i["unit"].as_str().unwrap_or("")).map(String::from).unwrap_or_else(|| i["unit"].as_str().unwrap_or("").to_string()),
                    item: i["item"].as_str().unwrap_or("").to_string(),
                    note: i["note"].as_str().unwrap_or("").to_string(),
                    raw: i["raw"].as_str().unwrap_or("").to_string(),
                    group: i["group"].as_str().unwrap_or("").to_string(),
                })
                .collect()
        })
        .unwrap_or_default();
    let n = &v["nutrition_per_serving"];
    let mut tags: Vec<String> = str_list(&v["tags"]).into_iter().map(|t| t.to_lowercase()).collect();
    if n["estimated"] == true {
        tags.push("nutrition-estimated".into());
    }
    Recipe {
        title: s("title"),
        description: s("description"),
        image_url: s("image_url"),
        servings: v["servings"].as_f64().filter(|x| *x > 0.0).unwrap_or(4.0),
        prep_minutes: v["prep_minutes"].as_i64(),
        cook_minutes: v["cook_minutes"].as_i64(),
        ingredients,
        steps: str_list(&v["steps"]),
        tags,
        kid_friendly: v["kid_friendly"].as_bool().unwrap_or(false),
        nutrition: Nutrition {
            calories: n["calories"].as_f64(),
            protein: n["protein"].as_f64(),
            carbs: n["carbs"].as_f64(),
            fat: n["fat"].as_f64(),
            fiber: n["fiber"].as_f64(),
        },
        ..Default::default()
    }
}

fn str_list(v: &Value) -> Vec<String> {
    v.as_array()
        .map(|a| a.iter().filter_map(|x| x.as_str()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect())
        .unwrap_or_default()
}

// ---------- JSON-LD ----------

fn is_recipe_type(v: &Value) -> bool {
    match &v["@type"] {
        Value::String(s) => s.eq_ignore_ascii_case("recipe"),
        Value::Array(a) => a.iter().any(|t| t.as_str().is_some_and(|s| s.eq_ignore_ascii_case("recipe"))),
        _ => false,
    }
}

fn search_recipe(v: &Value) -> Option<Value> {
    match v {
        Value::Array(a) => a.iter().find_map(search_recipe),
        Value::Object(o) => {
            if is_recipe_type(v) {
                return Some(v.clone());
            }
            if let Some(g) = o.get("@graph") {
                if let Some(r) = search_recipe(g) {
                    return Some(r);
                }
            }
            o.get("mainEntity").and_then(search_recipe)
        }
        _ => None,
    }
}

pub fn find_recipe_json_ld(doc: &Html) -> Option<Value> {
    let sel = Selector::parse(r#"script[type="application/ld+json"]"#).ok()?;
    for node in doc.select(&sel) {
        let raw: String = node.text().collect();
        // Some sites put raw newlines inside strings; strip control chars before parsing.
        let cleaned: String = raw.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
        if let Ok(v) = serde_json::from_str::<Value>(&cleaned) {
            if let Some(r) = search_recipe(&v) {
                return Some(r);
            }
        }
    }
    None
}

fn og_image(doc: &Html) -> Option<String> {
    let sel = Selector::parse(r#"meta[property="og:image"]"#).ok()?;
    doc.select(&sel).next().and_then(|m| m.value().attr("content")).map(String::from)
}

/// Visible text with scripts, styles and navigation removed.
pub fn visible_text(doc: &Html) -> String {
    let skip = ["script", "style", "noscript", "svg", "nav", "footer", "header", "iframe", "form", "button"];
    let mut out = String::new();
    let root = doc.root_element();
    for node in root.descendants() {
        if let Some(text) = node.value().as_text() {
            let hidden = node.ancestors().any(|a| a.value().as_element().is_some_and(|e| skip.contains(&e.name())));
            if hidden {
                continue;
            }
            let t = text.trim();
            if !t.is_empty() {
                out.push_str(t);
                out.push('\n');
            }
        }
    }
    out
}

fn ld_string(v: &Value) -> String {
    match v {
        Value::String(s) => html_unescape(s.trim()),
        Value::Array(a) => a.first().map(ld_string).unwrap_or_default(),
        Value::Number(n) => n.to_string(),
        Value::Object(o) => o.get("url").or_else(|| o.get("@id")).map(ld_string).unwrap_or_default(),
        _ => String::new(),
    }
}

fn html_unescape(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#039;", "'")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
}

/// Parse an ISO 8601 duration such as "PT1H30M" into minutes.
pub fn iso_minutes(s: &str) -> Option<i64> {
    let s = s.trim().to_uppercase();
    let t = s.strip_prefix('P')?;
    let mut mins = 0f64;
    let mut num = String::new();
    let mut in_time = false;
    for c in t.chars() {
        match c {
            'T' => in_time = true,
            '0'..='9' | '.' => num.push(c),
            'D' => {
                mins += num.parse::<f64>().ok()? * 1440.0;
                num.clear();
            }
            'H' => {
                mins += num.parse::<f64>().ok()? * 60.0;
                num.clear();
            }
            'M' if in_time => {
                mins += num.parse::<f64>().ok()?;
                num.clear();
            }
            'S' => {
                mins += num.parse::<f64>().ok()? / 60.0;
                num.clear();
            }
            _ => num.clear(),
        }
    }
    (mins > 0.0).then(|| mins.round() as i64)
}

fn leading_number(s: &str) -> Option<f64> {
    let re = regex::Regex::new(r"(\d+(?:[.,]\d+)?)").ok()?;
    re.captures(s).and_then(|c| c[1].replace(',', ".").parse().ok())
}

fn instructions(v: &Value, out: &mut Vec<String>) {
    match v {
        Value::String(s) => {
            // Some sites put every step in one string separated by newlines.
            for line in html_unescape(s).split('\n') {
                let l = strip_tags(line.trim());
                if !l.is_empty() {
                    out.push(l);
                }
            }
        }
        Value::Array(a) => a.iter().for_each(|x| instructions(x, out)),
        Value::Object(o) => {
            if let Some(items) = o.get("itemListElement") {
                instructions(items, out);
            } else if let Some(t) = o.get("text").or_else(|| o.get("name")) {
                instructions(t, out);
            }
        }
        _ => {}
    }
}

fn strip_tags(s: &str) -> String {
    let re = regex::Regex::new(r"<[^>]+>").unwrap();
    re.replace_all(s, "").trim().to_string()
}

pub fn from_json_ld(ld: &Value) -> Recipe {
    let ingredients: Vec<Ingredient> = ld["recipeIngredient"]
        .as_array()
        .or_else(|| ld["ingredients"].as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str()).map(|l| ingredients::parse_line(&html_unescape(l))).collect())
        .unwrap_or_default();
    let mut steps = vec![];
    instructions(&ld["recipeInstructions"], &mut steps);

    let mut tags: Vec<String> = vec![];
    for key in ["recipeCategory", "recipeCuisine"] {
        match &ld[key] {
            Value::String(s) => tags.extend(s.split(',').map(|t| t.trim().to_lowercase())),
            Value::Array(a) => tags.extend(a.iter().filter_map(|x| x.as_str()).map(|t| t.trim().to_lowercase())),
            _ => {}
        }
    }
    if let Some(k) = ld["keywords"].as_str() {
        tags.extend(k.split(',').take(4).map(|t| t.trim().to_lowercase()));
    }
    tags.retain(|t| !t.is_empty() && t.len() < 30);
    tags.dedup();

    let n = &ld["nutrition"];
    let nf = |k: &str| n[k].as_str().and_then(leading_number).or_else(|| n[k].as_f64());

    let prep = iso_minutes(&ld_string(&ld["prepTime"]));
    let cook = iso_minutes(&ld_string(&ld["cookTime"]));
    let total = iso_minutes(&ld_string(&ld["totalTime"]));
    let cook = cook.or_else(|| total.map(|t| t - prep.unwrap_or(0)).filter(|m| *m > 0));

    Recipe {
        title: ld_string(&ld["name"]),
        description: strip_tags(&ld_string(&ld["description"])),
        image_url: ld_string(&ld["image"]),
        servings: leading_number(&ld_string(&ld["recipeYield"])).filter(|x| *x > 0.0).unwrap_or(4.0),
        prep_minutes: prep,
        cook_minutes: cook,
        ingredients,
        steps,
        tags,
        nutrition: Nutrition {
            calories: nf("calories"),
            protein: nf("proteinContent"),
            carbs: nf("carbohydrateContent"),
            fat: nf("fatContent"),
            fiber: nf("fiberContent"),
        },
        ..Default::default()
    }
}

/// Used by tests and the API to validate a recipe link without network access.
pub fn recipe_from_html(html: &str) -> Result<Recipe> {
    let doc = Html::parse_document(html);
    find_recipe_json_ld(&doc).map(|ld| from_json_ld(&ld)).ok_or_else(|| anyhow!("no recipe JSON-LD"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iso_durations() {
        assert_eq!(iso_minutes("PT1H30M"), Some(90));
        assert_eq!(iso_minutes("PT45M"), Some(45));
        assert_eq!(iso_minutes("P0DT2H"), Some(120));
        assert_eq!(iso_minutes(""), None);
    }

    #[test]
    fn parses_graph_json_ld() {
        let html = r#"<html><head><script type="application/ld+json">
        {"@context":"https://schema.org","@graph":[{"@type":"WebPage","name":"x"},
          {"@type":["Recipe"],"name":"Lemon Chicken &amp; Rice","recipeYield":["4","4 servings"],
           "image":[{"url":"https://example.com/a.jpg"}],
           "prepTime":"PT10M","totalTime":"PT40M",
           "recipeIngredient":["1 lb chicken breast","1 cup rice","½ lemon, juiced"],
           "recipeInstructions":[{"@type":"HowToSection","name":"Main","itemListElement":[
              {"@type":"HowToStep","text":"Cook the rice."},{"@type":"HowToStep","text":"Grill the chicken."}]}],
           "nutrition":{"calories":"420 kcal","proteinContent":"35 g"},
           "recipeCategory":"Dinner","keywords":"easy, weeknight"}]}
        </script></head><body></body></html>"#;
        let r = recipe_from_html(html).unwrap();
        assert_eq!(r.title, "Lemon Chicken & Rice");
        assert_eq!(r.servings, 4.0);
        assert_eq!(r.image_url, "https://example.com/a.jpg");
        assert_eq!(r.prep_minutes, Some(10));
        assert_eq!(r.cook_minutes, Some(30));
        assert_eq!(r.ingredients.len(), 3);
        assert_eq!(r.ingredients[0].unit, "lb");
        assert_eq!(r.ingredients[2].qty, Some(0.5));
        assert_eq!(r.steps, vec!["Cook the rice.", "Grill the chicken."]);
        assert_eq!(r.nutrition.calories, Some(420.0));
        assert_eq!(r.nutrition.protein, Some(35.0));
        assert!(r.tags.contains(&"dinner".to_string()));
    }

    #[test]
    fn schema_objects_disallow_extra_properties() {
        fn check(v: &Value) {
            if v["type"] == "object" {
                assert_eq!(v["additionalProperties"], false, "{v}");
            }
            if let Some(o) = v.as_object() {
                o.values().for_each(check);
            }
            if let Some(a) = v.as_array() {
                a.iter().for_each(check);
            }
        }
        check(&crate::claude::recipe_schema());
    }
}
