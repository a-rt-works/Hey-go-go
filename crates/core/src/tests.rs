use super::*;

fn rt() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap()
}

fn call(app: &App, cmd: &str, args: Value) -> Value {
    rt().block_on(app.dispatch(cmd, args)).unwrap_or_else(|e| panic!("{cmd} failed: {e:#}"))
}

fn setup() -> (App, String, String) {
    let app = App::in_memory().unwrap();
    let members = call(
        &app,
        "household.setup",
        json!({
            "householdName": "Test House",
            "members": [
                { "name": "Pat", "kind": "adult", "avatar": "🦊", "color": "#f97316", "targets": { "calories": 2200, "protein": 140, "carbs": 220, "fat": 70 }, "kbLight": 12, "kbMedium": 16, "kbHeavy": 24 },
                { "name": "Max", "kind": "child", "avatar": "🐯", "color": "#22c55e", "targets": { "calories": 1600 } }
            ]
        }),
    );
    let adult = members[0]["id"].as_str().unwrap().to_string();
    let kid = members[1]["id"].as_str().unwrap().to_string();
    (app, adult, kid)
}

#[test]
fn bootstrap_has_seed_data() {
    let (app, _, _) = setup();
    let boot = call(&app, "app.bootstrap", json!({}));
    assert_eq!(boot["members"].as_array().unwrap().len(), 2);
    assert_eq!(boot["settings"]["householdName"], "Test House");
    assert!(call(&app, "recipes.list", json!({})).as_array().unwrap().len() >= 10);
    assert!(call(&app, "workouts.list", json!({})).as_array().unwrap().len() >= 10);
    let ex = call(&app, "exercises.list", json!({}));
    assert!(ex.as_array().unwrap().iter().any(|e| e["id"] == "kb-swing"));
}

#[test]
fn seeded_workouts_reference_real_exercises() {
    let app = App::in_memory().unwrap();
    let ex = call(&app, "exercises.list", json!({}));
    let ids: Vec<&str> = ex.as_array().unwrap().iter().map(|e| e["id"].as_str().unwrap()).collect();
    for w in call(&app, "workouts.list", json!({})).as_array().unwrap() {
        for b in w["blocks"].as_array().unwrap() {
            for it in b["items"].as_array().unwrap() {
                let id = it["exerciseId"].as_str().unwrap();
                assert!(ids.contains(&id), "workout {} uses unknown exercise {id}", w["id"]);
            }
        }
    }
}

#[test]
fn seeded_recipes_have_parsed_ingredients() {
    let app = App::in_memory().unwrap();
    for r in call(&app, "recipes.list", json!({})).as_array().unwrap() {
        for i in r["ingredients"].as_array().unwrap() {
            assert!(!i["item"].as_str().unwrap().is_empty(), "{}: {i}", r["title"]);
        }
    }
}

#[test]
fn api_key_is_never_returned() {
    let (app, _, _) = setup();
    let s = call(&app, "settings.get", json!({}));
    let saved = call(&app, "settings.save", json!({ "settings": s, "apiKey": "sk-ant-test" }));
    assert_eq!(saved["anthropicApiKey"], "");
    assert_eq!(saved["hasApiKey"], true);
    // Saving again without apiKey keeps the stored key.
    let again = call(&app, "settings.save", json!({ "settings": saved }));
    assert_eq!(again["hasApiKey"], true);
}

#[test]
fn meal_plan_shopping_and_food_log() {
    let (app, adult, kid) = setup();
    let recipes = call(&app, "recipes.list", json!({}));
    let chili = recipes.as_array().unwrap().iter().find(|r| r["title"] == "Beef & Black Bean Chili").unwrap().clone();
    let bolo = recipes.as_array().unwrap().iter().find(|r| r["title"] == "Hidden-Veg Bolognese").unwrap().clone();
    let date = "2026-12-07";

    call(&app, "plan.save", json!({ "entry": { "date": date, "slot": "dinner", "recipeId": chili["id"], "servings": 12 } }));
    call(&app, "plan.save", json!({ "entry": { "date": "2026-12-08", "slot": "dinner", "recipeId": bolo["id"], "servings": 6, "memberIds": [adult] } }));

    let plan = call(&app, "plan.list", json!({ "start": date, "end": "2026-12-13" }));
    assert_eq!(plan.as_array().unwrap().len(), 2);
    assert_eq!(plan[0]["recipeTitle"], "Beef & Black Bean Chili");

    let list = call(&app, "shopping.generate", json!({ "start": date, "end": "2026-12-13" }));
    let items = list.as_array().unwrap();
    // Chili doubled (12 of 6 servings): 500g beef mince -> 1000 g; bolognese adds another 500g beef mince.
    let beef = items.iter().find(|i| i["name"].as_str().unwrap().to_lowercase() == "lean beef mince").unwrap();
    assert_eq!(beef["qty"], "1000 g");
    assert_eq!(beef["category"], "Meat & Fish");
    let toms = items.iter().find(|i| i["name"] == "chopped tomatoes").unwrap();
    assert_eq!(toms["qty"], "6 can");

    // Manual items survive regeneration, ticked plan items stay ticked.
    call(&app, "shopping.save", json!({ "item": { "name": "Coffee beans" } }));
    let mut t = toms.clone();
    t["checked"] = json!(true);
    call(&app, "shopping.save", json!({ "item": t }));
    let list2 = call(&app, "shopping.generate", json!({ "start": date, "end": "2026-12-13" }));
    assert!(list2.as_array().unwrap().iter().any(|i| i["name"] == "Coffee beans"));
    assert!(list2.as_array().unwrap().iter().any(|i| i["name"] == "chopped tomatoes" && i["checked"] == true));

    // Logging planned meals: the kid is not on the bolognese.
    assert_eq!(call(&app, "food.logPlanned", json!({ "memberId": adult, "date": "2026-12-08" }))["logged"], 1);
    assert_eq!(call(&app, "food.logPlanned", json!({ "memberId": kid, "date": "2026-12-08" }))["logged"], 0);
    assert_eq!(call(&app, "food.logPlanned", json!({ "memberId": adult, "date": "2026-12-08" }))["logged"], 0, "no duplicates");
    let food = call(&app, "food.list", json!({ "memberId": adult, "start": "2026-12-08" }));
    assert_eq!(food[0]["calories"], 580.0);

    // Copy the week forward.
    assert_eq!(call(&app, "plan.copyWeek", json!({ "from": date, "to": "2026-12-14" }))["copied"], 2);
}

#[test]
fn kettlebell_plan_generation_and_logging() {
    let (app, adult, kid) = setup();
    let plan = call(&app, "schedule.generate", json!({ "memberId": adult, "startDate": "2026-12-07", "weeks": 4, "daysPerWeek": 3, "level": "beginner" }));
    let entries = plan.as_array().unwrap();
    assert_eq!(entries.len(), 12);
    assert_eq!(entries[0]["date"], "2026-12-07");
    assert_eq!(entries[0]["workoutId"], "wk-foundations-a");
    assert_eq!(entries[1]["workoutId"], "wk-swing-emom");
    assert!(entries[11]["notes"].as_str().unwrap().contains("Deload"));

    let kids = call(&app, "schedule.generate", json!({ "memberId": kid, "startDate": "2026-12-07", "weeks": 1, "daysPerWeek": 2 }));
    assert!(kids.as_array().unwrap().iter().all(|e| e["workoutId"].as_str().unwrap().starts_with("wk-kids")));

    // Regenerating replaces planned entries instead of duplicating them.
    call(&app, "schedule.generate", json!({ "memberId": adult, "startDate": "2026-12-07", "weeks": 4, "daysPerWeek": 3 }));
    let sched = call(&app, "schedule.list", json!({ "start": "2026-12-07", "end": "2027-01-03", "memberId": adult }));
    assert_eq!(sched.as_array().unwrap().len(), 12);

    let first = &sched[0];
    let log = call(
        &app,
        "logs.save",
        json!({ "log": {
            "memberId": adult, "workoutId": first["workoutId"], "scheduleId": first["id"], "workoutName": "Foundations A",
            "date": dates::fmt(dates::today()), "durationSec": 1800, "rpe": 7,
            "sets": [ { "exerciseId": "kb-swing", "reps": 10, "kg": 16 }, { "exerciseId": "kb-swing", "reps": 10, "kg": 16 }, { "exerciseId": "kb-deadlift", "reps": 8, "kg": 24 } ]
        } }),
    );
    assert_eq!(log["volumeKg"], 512.0);
    let sched = call(&app, "schedule.list", json!({ "start": "2026-12-07", "end": "2026-12-07", "memberId": adult }));
    assert_eq!(sched[0]["status"], "done");

    let stats = call(&app, "stats.summary", json!({ "memberId": adult }));
    assert_eq!(stats["workouts7d"], 1);
    assert_eq!(stats["swings30d"], 20);
    assert_eq!(stats["streakWeeks"], 1);

    call(&app, "logs.delete", json!({ "id": log["id"] }));
    let sched = call(&app, "schedule.list", json!({ "start": "2026-12-07", "end": "2026-12-07", "memberId": adult }));
    assert_eq!(sched[0]["status"], "planned");
}

#[test]
fn editing_builtin_workout_makes_a_copy() {
    let (app, _, _) = setup();
    let w = call(&app, "workouts.get", json!({ "id": "wk-swing-emom" }));
    let copy = call(&app, "workouts.save", json!({ "workout": w }));
    assert_ne!(copy["id"], "wk-swing-emom");
    assert_eq!(copy["builtin"], false);
    assert!(rt().block_on(app.dispatch("workouts.delete", json!({ "id": "wk-swing-emom" }))).is_err());
}

#[test]
fn export_import_round_trip() {
    let (app, adult, _) = setup();
    call(&app, "metrics.save", json!({ "metric": { "memberId": adult, "date": "2026-12-01", "weightKg": 80.5 } }));
    let dump = call(&app, "data.export", json!({}));
    let other = App::in_memory().unwrap();
    call(&other, "data.import", json!({ "data": dump }));
    assert_eq!(call(&other, "members.list", json!({})).as_array().unwrap().len(), 2);
    assert_eq!(call(&other, "metrics.list", json!({ "memberId": adult }))[0]["weightKg"], 80.5);
    assert_eq!(
        call(&other, "recipes.list", json!({})).as_array().unwrap().len(),
        call(&app, "recipes.list", json!({})).as_array().unwrap().len()
    );
}

#[test]
fn import_without_key_or_json_ld_explains_itself() {
    // No network needed: an invalid scheme fails before any request.
    let (app, _, _) = setup();
    let err = rt().block_on(app.dispatch("recipes.import", json!({ "url": "ftp://example.com/x" }))).unwrap_err();
    assert!(err.to_string().contains("http"));
}

/// Runs the real `claude` command. Run with: cargo test -p hgg-core -- --ignored claude_code
#[tokio::test]
#[ignore]
async fn claude_code_import_text() {
    let app = App::in_memory().unwrap();
    let mut s = app.dispatch("settings.get", json!({})).await.unwrap();
    s["aiProvider"] = json!("claudeCode");
    s["aiModel"] = json!("sonnet");
    let s = app.dispatch("settings.save", json!({ "settings": s })).await.unwrap();
    assert_eq!(s["hasAi"], true, "claude command not found");
    let check = app.dispatch("ai.checkClaudeCode", json!({})).await.unwrap();
    println!("{check}");
    let r = app
        .dispatch("recipes.importText", json!({ "text": "Garlic toast. Serves 2. 4 slices sourdough, 2 tbsp butter, 1 clove garlic minced. Mix butter and garlic, spread on bread, toast 5 minutes." }))
        .await
        .unwrap();
    println!("{}", r["method"]);
    assert_eq!(r["method"], "Claude Code");
    assert!(r["recipe"]["ingredients"].as_array().unwrap().len() >= 3);
    assert!(r["recipe"]["nutrition"]["calories"].is_number());
}

#[tokio::test]
async fn cycling_plan_with_rest_days() {
    let app = App::in_memory().unwrap();
    let members = app
        .dispatch("household.setup", json!({ "name": "Test", "members": [{ "name": "Ana", "kind": "adult" }] }))
        .await
        .unwrap();
    let id = members[0]["id"].as_str().unwrap().to_string();
    let w = app.dispatch("workouts.get", json!({ "id": "cy-long-ride" })).await.unwrap();
    assert_eq!(w["sport"], "cycling");
    let kb = app.dispatch("workouts.get", json!({ "id": "wk-swing-emom" })).await.unwrap();
    assert_eq!(kb["sport"], "kettlebell");
    let ex = app.dispatch("exercises.list", json!({})).await.unwrap();
    let swing = ex.as_array().unwrap().iter().find(|e| e["id"] == "bw-pushup").unwrap();
    assert_eq!(swing["setType"], "reps", "seed keys must load");

    let plan = app
        .dispatch("schedule.generate", json!({ "memberId": id, "startDate": "2026-12-07", "weeks": 1, "daysPerWeek": 3, "level": "beginner", "sport": "cycling", "restDays": true }))
        .await
        .unwrap();
    let ids: Vec<&str> = plan.as_array().unwrap().iter().map(|e| e["workoutId"].as_str().unwrap()).collect();
    assert_eq!(ids.len(), 7);
    assert_eq!(ids.iter().filter(|w| **w == "cy-rest-day").count(), 4);
    assert!(ids.contains(&"cy-long-ride") && ids.contains(&"cy-hiit-3030"));

    let mixed = app
        .dispatch("schedule.generate", json!({ "memberId": id, "startDate": "2026-12-14", "weeks": 1, "daysPerWeek": 4, "sport": "mixed" }))
        .await
        .unwrap();
    let ids: Vec<&str> = mixed.as_array().unwrap().iter().map(|e| e["workoutId"].as_str().unwrap()).collect();
    assert_eq!(ids.len(), 4);
    assert_eq!(ids.iter().filter(|w| w.starts_with("cy-")).count(), 2);
}

#[tokio::test]
async fn reminders_from_plan_and_schedule() {
    let app = App::in_memory().unwrap();
    let members = app
        .dispatch("household.setup", json!({ "name": "Test", "members": [{ "name": "Ana", "kind": "adult" }, { "name": "Bo", "kind": "adult" }] }))
        .await
        .unwrap();
    let ana = members[0]["id"].as_str().unwrap().to_string();
    app.dispatch("schedule.save", json!({ "entry": { "memberId": ana, "date": "2026-12-12", "workoutId": "cy-hiit-3030", "status": "planned" } })).await.unwrap();
    let recipes = app.dispatch("recipes.list", json!({})).await.unwrap();
    let chicken = recipes
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["ingredients"].as_array().unwrap().iter().any(|i| {
            let t = i["item"].as_str().unwrap_or("").to_lowercase();
            t.contains("chicken") && !t.contains("cooked") && !t.contains("stock")
        }))
        .unwrap();
    app.dispatch("plan.save", json!({ "entry": { "date": "2026-12-12", "slot": "dinner", "recipeId": chicken["id"], "servings": 4, "memberIds": [] } })).await.unwrap();

    let r = app.dispatch("reminders.upcoming", json!({ "from": "2026-12-11T00:00:00", "to": "2026-12-13T00:00:00" })).await.unwrap();
    let ids: Vec<&str> = r.as_array().unwrap().iter().map(|x| x["id"].as_str().unwrap()).collect();
    println!("{r:#}");
    assert!(ids.contains(&"workout:2026-12-12"));
    assert!(ids.iter().any(|i| i.starts_with("cook:")));
    assert!(ids.contains(&"defrost:2026-12-11"));
    assert!(ids.contains(&"log:2026-12-11"));
    assert!(ids.contains(&"plan:2026-12-12") == false, "Saturday is not the plan day");

    // Turning reminders off silences them.
    let mut s = app.dispatch("settings.get", json!({})).await.unwrap();
    s["notifications"]["enabled"] = json!(false);
    app.dispatch("settings.save", json!({ "settings": s })).await.unwrap();
    let r = app.dispatch("reminders.upcoming", json!({ "from": "2026-12-11T00:00:00", "to": "2026-12-13T00:00:00" })).await.unwrap();
    assert_eq!(r.as_array().unwrap().len(), 0);
}
