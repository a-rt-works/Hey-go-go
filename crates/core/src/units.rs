//! Convert a recipe's measurements to metric or imperial.
//!
//! Weights convert between g/kg and oz/lb, liquids between ml/l and cups/spoons,
//! and the steps convert oven temperatures and pan sizes. Cups and spoons stay as
//! they are for metric, because metric kitchens use them too.

use crate::ingredients::{format_qty, parse_line};
use crate::models::{Ingredient, Recipe};
use once_cell::sync::Lazy;
use regex::Regex;

const G_PER_OZ: f64 = 28.3495;
const G_PER_LB: f64 = 453.592;
const ML_PER_FLOZ: f64 = 29.5735;
const ML_PER_CUP: f64 = 236.588;
const ML_PER_TBSP: f64 = 14.7868;
const ML_PER_TSP: f64 = 4.92892;

fn round_to(x: f64, step: f64) -> f64 {
    let v = ((x / step).round() * step).max(step);
    (v * 1000.0).round() / 1000.0
}

fn metric_grams(g: f64) -> (f64, &'static str) {
    if g >= 1000.0 {
        (round_to(g / 1000.0, 0.1), "kg")
    } else if g >= 100.0 {
        (round_to(g, 25.0), "g")
    } else if g >= 20.0 {
        (round_to(g, 5.0), "g")
    } else {
        (round_to(g, 1.0), "g")
    }
}

fn metric_ml(ml: f64) -> (f64, &'static str) {
    if ml >= 1000.0 {
        (round_to(ml / 1000.0, 0.1), "l")
    } else {
        (round_to(ml, 5.0), "ml")
    }
}

/// Convert one ingredient. Returns true when it changed.
pub fn convert_ingredient(ing: &mut Ingredient, target: &str) -> bool {
    let Some(q) = ing.qty else { return false };
    let to = match (target, ing.unit.as_str()) {
        ("metric", "oz") => Some(metric_grams(q * G_PER_OZ)),
        ("metric", "lb") => Some(metric_grams(q * G_PER_LB)),
        ("metric", "fl oz") => Some(metric_ml(q * ML_PER_FLOZ)),
        ("imperial", "g") | ("imperial", "kg") => {
            let g = if ing.unit == "kg" { q * 1000.0 } else { q };
            if g < 14.0 {
                None // a pinch of something: leave small gram amounts alone
            } else if g >= G_PER_LB {
                Some((round_to(g / G_PER_LB, 0.25), "lb"))
            } else {
                Some((round_to(g / G_PER_OZ, 0.25), "oz"))
            }
        }
        ("imperial", "ml") | ("imperial", "l") => {
            let ml = if ing.unit == "l" { q * 1000.0 } else { q };
            if ml >= 60.0 {
                Some((round_to(ml / ML_PER_CUP, 0.25), "cup"))
            } else if ml >= 15.0 {
                Some((round_to(ml / ML_PER_TBSP, 0.5), "tbsp"))
            } else {
                Some((round_to(ml / ML_PER_TSP, 0.25), "tsp"))
            }
        }
        _ => None,
    };
    let Some((qty, unit)) = to else { return false };
    ing.qty = Some(qty);
    ing.unit = unit.to_string();
    let mut raw = format!("{} {} {}", format_qty(qty), unit, ing.item);
    if !ing.note.is_empty() {
        raw.push_str(&format!(", {}", ing.note));
    }
    ing.raw = raw;
    true
}

static F_TEMP: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)(\d{3})\s*(?:°|º|degrees?\s*)\s*F(?:ahrenheit)?\b").unwrap());
static C_TEMP: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)(\d{2,3})\s*(?:°|º|degrees?\s*)\s*C(?:elsius)?\b").unwrap());
static INCH: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)(\d+(?:\.\d+)?)[\s-]?(?:inch(?:es)?|in\.)").unwrap());
static CM: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)(\d+(?:\.\d+)?)\s?cm\b").unwrap());

fn num(x: f64) -> String {
    if x.fract() == 0.0 { format!("{}", x as i64) } else { format!("{x}") }
}

/// Convert temperatures and lengths written in a step.
pub fn convert_text(s: &str, target: &str) -> String {
    if target == "metric" {
        let s = F_TEMP.replace_all(s, |c: &regex::Captures| {
            let f: f64 = c[1].parse().unwrap_or(0.0);
            format!("{}°C", num(round_to((f - 32.0) * 5.0 / 9.0, 5.0)))
        });
        INCH.replace_all(&s, |c: &regex::Captures| {
            let i: f64 = c[1].parse().unwrap_or(0.0);
            format!("{} cm", num(round_to(i * 2.54, if i >= 4.0 { 1.0 } else { 0.5 })))
        })
        .into_owned()
    } else {
        let s = C_TEMP.replace_all(s, |c: &regex::Captures| {
            let cel: f64 = c[1].parse().unwrap_or(0.0);
            let f = cel * 9.0 / 5.0 + 32.0;
            format!("{}°F", num(round_to(f, if f >= 200.0 { 25.0 } else { 5.0 })))
        });
        CM.replace_all(&s, |c: &regex::Captures| {
            let cm: f64 = c[1].parse().unwrap_or(0.0);
            format!("{} inch", num(round_to(cm / 2.54, 0.5)))
        })
        .into_owned()
    }
}

/// Convert a whole recipe to "metric" or "imperial". Returns how many things changed.
pub fn convert_recipe(r: &mut Recipe, target: &str) -> usize {
    if target != "metric" && target != "imperial" {
        return 0;
    }
    let mut changed = 0;
    for ing in r.ingredients.iter_mut() {
        if ing.item.trim().is_empty() && !ing.raw.trim().is_empty() {
            *ing = parse_line(&ing.raw);
        }
        if convert_ingredient(ing, target) {
            changed += 1;
        }
    }
    for step in r.steps.iter_mut() {
        let next = convert_text(step, target);
        if next != *step {
            *step = next;
            changed += 1;
        }
    }
    changed
}

/// A sentence for Claude, so it converts while it reads the recipe.
pub fn ai_hint(target: &str) -> &'static str {
    match target {
        "metric" => "Write all measurements in metric units: grams and kilograms for weight, millilitres and litres for liquids, °C for oven temperatures and cm for sizes. Cups and spoons are fine for small amounts. Use weight for dry goods such as flour and sugar where you can.",
        "imperial" => "Write all measurements in US units: ounces and pounds for weight, cups, tablespoons and teaspoons for volume, °F for oven temperatures and inches for sizes.",
        _ => "",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ing(line: &str) -> Ingredient {
        parse_line(line)
    }

    #[test]
    fn to_metric() {
        let mut a = ing("1 lb chicken thighs, diced");
        assert!(convert_ingredient(&mut a, "metric"));
        assert_eq!((a.qty, a.unit.as_str()), (Some(450.0), "g"));
        assert_eq!(a.raw, "450 g chicken thighs, diced");
        let mut b = ing("8 oz cheddar");
        convert_ingredient(&mut b, "metric");
        assert_eq!((b.qty, b.unit.as_str()), (Some(225.0), "g"));
        let mut c = ing("3 lb beef");
        convert_ingredient(&mut c, "metric");
        assert_eq!((c.qty, c.unit.as_str()), (Some(1.4), "kg"));
        let mut d = ing("2 cups rice");
        assert!(!convert_ingredient(&mut d, "metric"));
        assert_eq!(convert_text("Bake at 350°F in a 9-inch pan.", "metric"), "Bake at 175°C in a 23 cm pan.");
        assert_eq!(convert_text("Heat to 425 degrees F.", "metric"), "Heat to 220°C.");
    }

    #[test]
    fn to_imperial() {
        let mut a = ing("500 g beef mince");
        convert_ingredient(&mut a, "imperial");
        assert_eq!((a.qty, a.unit.as_str()), (Some(1.0), "lb"));
        let mut b = ing("250 ml milk");
        convert_ingredient(&mut b, "imperial");
        assert_eq!((b.qty, b.unit.as_str()), (Some(1.0), "cup"));
        let mut c = ing("5 g salt");
        assert!(!convert_ingredient(&mut c, "imperial"));
        assert_eq!(convert_text("Roast at 200°C in a 20 cm tin.", "imperial"), "Roast at 400°F in a 8 inch tin.");
    }
}
