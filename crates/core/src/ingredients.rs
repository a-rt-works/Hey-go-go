//! Ingredient line parsing, unit normalisation, scaling and shopping-list grouping.

use crate::models::Ingredient;
use once_cell::sync::Lazy;
use regex::Regex;

const UNITS: &[(&str, &[&str])] = &[
    ("tsp", &["tsp", "tsps", "teaspoon", "teaspoons", "t"]),
    ("tbsp", &["tbsp", "tbsps", "tbs", "tbl", "tablespoon", "tablespoons", "T"]),
    ("cup", &["cup", "cups", "c"]),
    ("ml", &["ml", "mls", "milliliter", "milliliters", "millilitre", "millilitres"]),
    ("l", &["l", "liter", "liters", "litre", "litres"]),
    ("g", &["g", "gr", "gram", "grams", "gramme", "grammes"]),
    ("kg", &["kg", "kgs", "kilogram", "kilograms"]),
    ("oz", &["oz", "ounce", "ounces"]),
    ("fl oz", &["fl oz", "fl. oz", "fluid ounce", "fluid ounces"]),
    ("lb", &["lb", "lbs", "pound", "pounds"]),
    ("pinch", &["pinch", "pinches"]),
    ("dash", &["dash", "dashes"]),
    ("clove", &["clove", "cloves"]),
    ("can", &["can", "cans", "tin", "tins"]),
    ("jar", &["jar", "jars"]),
    ("pack", &["pack", "packs", "package", "packages", "packet", "packets"]),
    ("bunch", &["bunch", "bunches"]),
    ("slice", &["slice", "slices"]),
    ("handful", &["handful", "handfuls"]),
    ("sprig", &["sprig", "sprigs"]),
    ("stick", &["stick", "sticks"]),
    ("piece", &["piece", "pieces"]),
];

/// Map any unit spelling to its canonical form. Returns None for unknown words.
pub fn normalize_unit(word: &str) -> Option<&'static str> {
    let w = word.trim().trim_end_matches('.');
    for (canon, alts) in UNITS {
        for a in *alts {
            // "T" (tablespoon) and "t" (teaspoon) are case sensitive; everything else is not.
            let hit = if a.len() == 1 { w == *a } else { w.eq_ignore_ascii_case(a) };
            if hit {
                return Some(canon);
            }
        }
    }
    None
}

fn unicode_fraction(c: char) -> Option<f64> {
    Some(match c {
        '½' => 0.5,
        '⅓' => 1.0 / 3.0,
        '⅔' => 2.0 / 3.0,
        '¼' => 0.25,
        '¾' => 0.75,
        '⅕' => 0.2,
        '⅖' => 0.4,
        '⅗' => 0.6,
        '⅘' => 0.8,
        '⅙' => 1.0 / 6.0,
        '⅚' => 5.0 / 6.0,
        '⅛' => 0.125,
        '⅜' => 0.375,
        '⅝' => 0.625,
        '⅞' => 0.875,
        _ => return None,
    })
}

/// Replace unicode fractions with " n/d"-style decimals so the regex can handle them.
fn expand_fractions(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for c in s.chars() {
        if let Some(f) = unicode_fraction(c) {
            // "1½" -> "1 0.5"; the quantity parser adds whitespace-separated numbers.
            out.push(' ');
            out.push_str(&format!("{f}"));
            out.push(' ');
        } else if c == '⁄' {
            out.push('/');
        } else {
            out.push(c);
        }
    }
    out
}

static QTY_RE: Lazy<Regex> = Lazy::new(|| {
    // Leading quantity: whole numbers, decimals, fractions, mixed numbers and ranges.
    Regex::new(
        r"^\s*((?:\d+(?:[.,]\d+)?(?:\s*/\s*\d+)?)(?:\s+(?:\d+(?:[.,]\d+)?(?:\s*/\s*\d+)?))*)(?:\s*(?:-|–|to)\s*(?:\d+(?:[.,]\d+)?(?:\s*/\s*\d+)?))?\s*",
    )
    .unwrap()
});

fn parse_number(tok: &str) -> Option<f64> {
    let tok = tok.replace(',', ".");
    if let Some((a, b)) = tok.split_once('/') {
        let a: f64 = a.trim().parse().ok()?;
        let b: f64 = b.trim().parse().ok()?;
        if b == 0.0 {
            return None;
        }
        Some(a / b)
    } else {
        tok.trim().parse().ok()
    }
}

fn parse_quantity(s: &str) -> Option<f64> {
    // Join "1 / 2" into "1/2" before splitting on whitespace.
    let compact = Regex::new(r"\s*/\s*").unwrap().replace_all(s, "/").to_string();
    let mut total = 0.0;
    let mut any = false;
    for tok in compact.split_whitespace() {
        total += parse_number(tok)?;
        any = true;
    }
    any.then_some(total)
}

/// Parse a free-text ingredient line such as "1 1/2 cups plain flour, sifted".
pub fn parse_line(line: &str) -> Ingredient {
    let raw = line.trim().trim_start_matches(['-', '•', '*', '▢']).trim().to_string();
    let expanded = expand_fractions(&raw);
    let mut rest = expanded.trim().to_string();
    let mut qty = None;

    if let Some(m) = QTY_RE.captures(&rest) {
        if let Some(q) = m.get(1) {
            qty = parse_quantity(q.as_str());
        }
        let end = m.get(0).map(|m| m.end()).unwrap_or(0);
        if qty.is_some() {
            rest = rest[end..].to_string();
        }
    }

    // Drop a parenthetical right after the quantity, e.g. "2 (400g) cans tomatoes".
    let mut paren_note = String::new();
    if rest.starts_with('(') {
        if let Some(close) = rest.find(')') {
            paren_note = rest[1..close].trim().to_string();
            rest = rest[close + 1..].trim_start().to_string();
        }
    }

    let mut unit = String::new();
    if qty.is_some() || !rest.is_empty() {
        // Try two-word units first ("fl oz"), then one word.
        let owned = rest.clone();
        let words: Vec<&str> = owned.split_whitespace().collect();
        if words.len() >= 2 {
            let two = format!("{} {}", words[0], words[1]);
            if let Some(u) = normalize_unit(&two) {
                unit = u.to_string();
                rest = words[2..].join(" ");
            }
        }
        if unit.is_empty() && !words.is_empty() && qty.is_some() {
            if let Some(u) = normalize_unit(words[0]) {
                // Avoid treating a single-letter word as a unit when nothing follows.
                if words.len() > 1 || words[0].len() > 1 {
                    unit = u.to_string();
                    rest = words[1..].join(" ");
                }
            }
        }
    }
    let rest = rest.trim_start_matches("of ").trim();

    let (item, mut note) = match rest.split_once(',') {
        Some((a, b)) => (a.trim().to_string(), b.trim().to_string()),
        None => (rest.to_string(), String::new()),
    };
    if !paren_note.is_empty() {
        note = if note.is_empty() { paren_note } else { format!("{paren_note}, {note}") };
    }
    let item = if item.is_empty() { raw.clone() } else { item };

    Ingredient { qty, unit, item, note, raw, group: String::new() }
}

/// Format a quantity with friendly fractions: 1.5 -> "1½", 0.333 -> "⅓".
pub fn format_qty(q: f64) -> String {
    if q <= 0.0 {
        return String::new();
    }
    let whole = q.trunc();
    let frac = q - whole;
    let fracs = [
        (0.125, "⅛"),
        (0.25, "¼"),
        (1.0 / 3.0, "⅓"),
        (0.375, "⅜"),
        (0.5, "½"),
        (0.625, "⅝"),
        (2.0 / 3.0, "⅔"),
        (0.75, "¾"),
        (0.875, "⅞"),
    ];
    if frac < 0.06 {
        return format!("{}", whole as i64);
    }
    if frac > 0.94 {
        return format!("{}", whole as i64 + 1);
    }
    if q < 20.0 {
        for (v, s) in fracs {
            if (frac - v).abs() < 0.04 {
                return if whole > 0.0 { format!("{}{}", whole as i64, s) } else { s.to_string() };
            }
        }
    }
    let r = (q * 10.0).round() / 10.0;
    if r.fract() == 0.0 {
        format!("{}", r as i64)
    } else {
        format!("{r}")
    }
}

/// A simple aisle guess for shopping lists.
pub fn categorize(item: &str) -> &'static str {
    let s = item.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|w| s.contains(w));
    if has(&["chicken", "beef", "pork", "lamb", "turkey", "bacon", "sausage", "mince", "steak", "ham", "salmon", "tuna", "fish", "shrimp", "prawn", "cod", "chorizo"]) {
        "Meat & Fish"
    } else if has(&["milk", "cheese", "yogurt", "yoghurt", "butter", "cream", "egg", "feta", "parmesan", "mozzarella", "cheddar", "ricotta"]) {
        "Dairy & Eggs"
    } else if has(&["frozen", "ice cream", "peas"]) {
        "Frozen"
    } else if has(&["bread", "bun", "tortilla", "wrap", "pita", "bagel", "roll", "naan"]) {
        "Bakery"
    } else if has(&[
        "onion", "garlic", "tomato", "pepper", "carrot", "potato", "lettuce", "spinach", "kale", "broccoli",
        "cucumber", "zucchini", "courgette", "lemon", "lime", "apple", "banana", "berries", "berry", "avocado",
        "ginger", "cilantro", "coriander", "parsley", "basil", "mint", "celery", "mushroom", "cabbage", "corn",
        "squash", "sweet potato", "orange", "mango", "scallion", "spring onion", "leek", "herb", "thyme", "rosemary",
    ]) {
        "Produce"
    } else if has(&[
        "flour", "sugar", "salt", "oil", "vinegar", "rice", "pasta", "noodle", "oat", "bean", "lentil", "chickpea",
        "stock", "broth", "sauce", "spice", "cumin", "paprika", "cinnamon", "honey", "syrup", "baking", "vanilla",
        "nut", "seed", "peanut", "quinoa", "can", "tin", "soy", "mustard", "ketchup", "mayo", "cocoa", "chocolate",
    ]) {
        "Pantry"
    } else {
        "Other"
    }
}

/// Key used to merge identical ingredients across recipes.
pub fn merge_key(ing: &Ingredient) -> (String, String) {
    let mut item = ing.item.to_lowercase();
    for prefix in ["fresh ", "large ", "medium ", "small ", "chopped ", "diced ", "minced "] {
        if let Some(rest) = item.strip_prefix(prefix) {
            item = rest.to_string();
        }
    }
    (item.trim().to_string(), ing.unit.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_mixed_fraction_with_unit_and_note() {
        let i = parse_line("1 1/2 cups plain flour, sifted");
        assert_eq!(i.qty, Some(1.5));
        assert_eq!(i.unit, "cup");
        assert_eq!(i.item, "plain flour");
        assert_eq!(i.note, "sifted");
    }

    #[test]
    fn parses_unicode_fraction() {
        let i = parse_line("½ tsp salt");
        assert_eq!(i.qty, Some(0.5));
        assert_eq!(i.unit, "tsp");
        assert_eq!(i.item, "salt");
        let j = parse_line("1½ tbsp olive oil");
        assert_eq!(j.qty, Some(1.5));
        assert_eq!(j.unit, "tbsp");
    }

    #[test]
    fn parses_count_and_paren() {
        let i = parse_line("2 (400g) cans chopped tomatoes");
        assert_eq!(i.qty, Some(2.0));
        assert_eq!(i.unit, "can");
        assert_eq!(i.item, "chopped tomatoes");
        assert_eq!(i.note, "400g");
        let e = parse_line("3 eggs");
        assert_eq!(e.qty, Some(3.0));
        assert_eq!(e.unit, "");
        assert_eq!(e.item, "eggs");
    }

    #[test]
    fn parses_range_and_metric() {
        let i = parse_line("2-3 cloves garlic, crushed");
        assert_eq!(i.qty, Some(2.0));
        assert_eq!(i.unit, "clove");
        assert_eq!(i.item, "garlic");
        let g = parse_line("500g chicken thighs");
        assert_eq!(g.qty, Some(500.0));
        assert_eq!(g.unit, "g");
        assert_eq!(g.item, "chicken thighs");
    }

    #[test]
    fn no_quantity() {
        let i = parse_line("Salt and pepper, to taste");
        assert_eq!(i.qty, None);
        assert_eq!(i.item, "Salt and pepper");
        assert_eq!(i.note, "to taste");
    }

    #[test]
    fn formats_quantities() {
        assert_eq!(format_qty(1.5), "1½");
        assert_eq!(format_qty(0.333), "⅓");
        assert_eq!(format_qty(2.0), "2");
        assert_eq!(format_qty(450.0), "450");
        assert_eq!(format_qty(2.2), "2.2");
    }
}
