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

#[test]
fn appliances_keep_receipts_and_warranties() {
    let (app, _, _) = setup();
    let a = call(
        &app,
        "appliances.save",
        json!({ "appliance": { "name": "Water heater", "category": "Water heater", "fuel": "gas", "brand": "Acme", "purchaseDate": "2020-03-01", "price": 899.0, "warrantyUntil": "2026-12-31" } }),
    );
    let id = a["id"].as_str().unwrap().to_string();
    assert_eq!(a["fuel"], "gas");

    // "aGVsbG8=" is "hello": 5 bytes.
    let d = call(&app, "documents.save", json!({ "document": { "applianceId": id, "kind": "receipt", "name": "receipt.txt", "mime": "text/plain", "data": "aGVsbG8=" } }));
    assert_eq!(d["size"], 5);
    assert_eq!(d["data"], "", "saving does not send the file back");
    // A full data address works too.
    call(&app, "documents.save", json!({ "document": { "applianceId": id, "kind": "warranty", "name": "card.png", "data": "data:image/png;base64,aGVsbG8h" } }));

    let list = call(&app, "appliances.list", json!({}));
    let docs = list[0]["documents"].as_array().unwrap();
    assert_eq!(docs.len(), 2);
    assert!(docs.iter().all(|x| x["data"] == ""), "lists leave out the file contents");
    assert_eq!(docs[1]["mime"], "image/png");
    assert_eq!(call(&app, "documents.get", json!({ "id": d["id"] }))["data"], "aGVsbG8=");

    // Files travel with the backup.
    let other = App::in_memory().unwrap();
    call(&other, "data.import", json!({ "data": call(&app, "data.export", json!({})) }));
    assert_eq!(call(&other, "documents.get", json!({ "id": d["id"] }))["data"], "aGVsbG8=");

    assert!(rt().block_on(app.dispatch("documents.save", json!({ "document": { "applianceId": id, "data": "not base64!" } }))).is_err());
    assert!(rt().block_on(app.dispatch("documents.save", json!({ "document": { "applianceId": "nope", "data": "aGVsbG8=" } }))).is_err());

    // Deleting the appliance deletes its files.
    call(&app, "appliances.delete", json!({ "id": id }));
    assert!(rt().block_on(app.dispatch("documents.get", json!({ "id": d["id"] }))).is_err());
}

#[test]
fn maintenance_tasks_repeat_and_undo() {
    let (app, adult, _) = setup();
    let t = call(&app, "maintenance.save", json!({ "task": { "name": "Change water filter", "everyN": 6, "everyUnit": "months", "nextDue": "2026-12-01" } }));
    let id = t["id"].as_str().unwrap().to_string();

    let t = call(&app, "maintenance.complete", json!({ "id": id, "date": "2026-12-05", "memberId": adult, "cost": 24.5 }));
    assert_eq!(t["lastDone"], "2026-12-05");
    assert_eq!(t["nextDue"], "2027-06-05", "the next date counts from the day the work was done");

    let h = call(&app, "maintenance.history", json!({ "taskId": id }));
    assert_eq!(h[0]["taskName"], "Change water filter");
    assert_eq!(h[0]["cost"], 24.5);
    call(&app, "maintenance.undo", json!({ "logId": h[0]["id"] }));
    let t = &call(&app, "maintenance.list", json!({}))[0];
    assert_eq!(t["nextDue"], "2026-12-01");
    assert!(t["lastDone"].is_null());

    // Month ends stay valid dates.
    let t = call(&app, "maintenance.save", json!({ "task": { "name": "Test smoke alarms", "everyN": 1, "everyUnit": "months", "nextDue": "2027-01-31" } }));
    let t = call(&app, "maintenance.complete", json!({ "id": t["id"], "date": "2027-01-31" }));
    assert_eq!(t["nextDue"], "2027-02-28");

    // A one-time task has no next date after it is done.
    let once = call(&app, "maintenance.save", json!({ "task": { "name": "Fix the gate", "everyN": 0, "nextDue": "2026-12-10" } }));
    let once = call(&app, "maintenance.complete", json!({ "id": once["id"], "date": "2026-12-10" }));
    assert!(once["nextDue"].is_null());

    // A new task with no date gets one.
    let auto = call(&app, "maintenance.save", json!({ "task": { "name": "Clean gutters", "everyN": 6, "everyUnit": "months", "lastDone": "2026-10-01" } }));
    assert_eq!(auto["nextDue"], "2027-04-01");
}

#[test]
fn chores_points_and_rewards() {
    let (app, adult, kid) = setup();
    let bed = call(&app, "chores.save", json!({ "chore": { "name": "Make your bed", "emoji": "🛏️", "points": 5, "frequency": "daily", "active": true } }));
    let room = call(&app, "chores.save", json!({ "chore": { "name": "Tidy your room", "points": 20, "frequency": "weekly", "active": true } }));
    let movie = call(&app, "rewards.save", json!({ "reward": { "name": "Movie night", "emoji": "🎬", "cost": 20, "active": true } }));

    // The child ticks a chore: the points wait for an adult.
    let p = call(&app, "chores.complete", json!({ "choreId": bed["id"], "memberId": kid, "date": "2026-12-14" }));
    assert_eq!(p["status"], "pending");
    let board = call(&app, "chores.board", json!({ "date": "2026-12-14" }));
    assert_eq!(board["members"].as_array().unwrap().len(), 1, "only the child is on the board");
    assert_eq!(board["members"][0]["balance"], 0);
    assert_eq!(board["members"][0]["pending"], 5);
    call(&app, "points.approve", json!({ "id": p["id"] }));

    // The same daily chore cannot count twice in one day, but it can the next day.
    assert!(rt().block_on(app.dispatch("chores.complete", json!({ "choreId": bed["id"], "memberId": kid, "date": "2026-12-14" }))).is_err());
    call(&app, "chores.complete", json!({ "choreId": bed["id"], "memberId": kid, "date": "2026-12-15", "byAdult": true }));

    // A weekly chore counts once from Monday to Sunday.
    let p = call(&app, "chores.complete", json!({ "choreId": room["id"], "memberId": kid, "date": "2026-12-15", "byAdult": true }));
    assert_eq!(p["status"], "approved", "an adult's tick needs no approval");
    assert!(rt().block_on(app.dispatch("chores.complete", json!({ "choreId": room["id"], "memberId": kid, "date": "2026-12-20" }))).is_err());
    call(&app, "chores.complete", json!({ "choreId": room["id"], "memberId": kid, "date": "2026-12-21", "byAdult": true }));

    let board = call(&app, "chores.board", json!({ "date": "2026-12-15" }));
    assert_eq!(board["members"][0]["balance"], 50);
    assert_eq!(board["members"][0]["earnedWeek"], 30);
    assert_eq!(board["done"].as_array().unwrap().len(), 3);

    // Spend points. The balance can never go below zero.
    call(&app, "rewards.redeem", json!({ "rewardId": movie["id"], "memberId": kid }));
    call(&app, "rewards.redeem", json!({ "rewardId": movie["id"], "memberId": kid }));
    let err = rt().block_on(app.dispatch("rewards.redeem", json!({ "rewardId": movie["id"], "memberId": kid }))).unwrap_err();
    assert!(format!("{err}").contains("needs 10 more points"), "{err}");
    call(&app, "points.add", json!({ "memberId": kid, "points": 15, "description": "Helped a neighbour" }));
    let board = call(&app, "chores.board", json!({ "date": "2026-12-15" }));
    assert_eq!(board["members"][0]["balance"], 25);
    assert_eq!(board["members"][0]["earnedTotal"], 65);

    // A chore for one person only.
    let dog = call(&app, "chores.save", json!({ "chore": { "name": "Walk the dog", "points": 5, "frequency": "anytime", "memberIds": [adult], "active": true } }));
    assert!(rt().block_on(app.dispatch("chores.complete", json!({ "choreId": dog["id"], "memberId": kid }))).is_err());

    // Deleting a chore keeps the points already earned.
    call(&app, "chores.delete", json!({ "id": bed["id"] }));
    let board = call(&app, "chores.board", json!({ "date": "2026-12-15" }));
    let members = board["members"].as_array().unwrap();
    assert_eq!(members.len(), 2, "the adult has a chore, so the adult is on the board too");
    assert_eq!(members.iter().find(|m| m["memberId"] == kid.as_str()).unwrap()["balance"], 25);
}

#[test]
fn children_earn_points_for_workouts() {
    let (app, adult, kid) = setup();
    let log = call(&app, "logs.save", json!({ "log": { "memberId": kid, "workoutId": "wk-swing-emom", "workoutName": "Swing EMOM", "date": "2026-12-14", "durationSec": 600 } }));
    // Saving the same log again adds nothing, and adults earn nothing.
    call(&app, "logs.save", json!({ "log": log }));
    call(&app, "logs.save", json!({ "log": { "memberId": adult, "workoutName": "Swing EMOM", "date": "2026-12-14" } }));
    let pts = call(&app, "points.list", json!({}));
    assert_eq!(pts.as_array().unwrap().len(), 1);
    assert_eq!(pts[0]["points"], 10);
    assert_eq!(pts[0]["memberId"], kid.as_str());

    call(&app, "logs.delete", json!({ "id": log["id"] }));
    assert_eq!(call(&app, "points.list", json!({})).as_array().unwrap().len(), 0);

    // The household can turn workout points off.
    let mut s = call(&app, "settings.get", json!({}));
    s["rewards"]["workoutPoints"] = json!(0);
    call(&app, "settings.save", json!({ "settings": s }));
    call(&app, "logs.save", json!({ "log": { "memberId": kid, "workoutName": "Swing EMOM", "date": "2026-12-15" } }));
    assert_eq!(call(&app, "points.list", json!({})).as_array().unwrap().len(), 0);
}

#[test]
fn reminders_for_home_warranty_and_chores() {
    let (app, _, kid) = setup();
    call(&app, "maintenance.save", json!({ "task": { "name": "Clean gutters", "everyN": 6, "everyUnit": "months", "nextDue": "2026-12-12" } }));
    call(&app, "appliances.save", json!({ "appliance": { "name": "Dishwasher", "warrantyUntil": "2027-01-11" } }));
    let bed = call(&app, "chores.save", json!({ "chore": { "name": "Make your bed", "points": 5, "frequency": "daily", "active": true } }));
    call(&app, "chores.save", json!({ "chore": { "name": "Feed the cat", "points": 5, "frequency": "daily", "active": true } }));
    call(&app, "chores.complete", json!({ "choreId": bed["id"], "memberId": kid, "date": "2026-12-12" }));

    let r = call(&app, "reminders.upcoming", json!({ "from": "2026-12-11T00:00:00", "to": "2026-12-20T00:00:00" }));
    let find = |id: &str| r.as_array().unwrap().iter().find(|x| x["id"].as_str().unwrap().starts_with(id)).cloned();
    assert!(find("home:2026-12-11").is_none(), "not due yet");
    assert_eq!(find("home:2026-12-12").unwrap()["body"], "Due: Clean gutters");
    assert!(find("home:2026-12-13").is_none(), "a late task repeats once a week, not every day");
    assert!(find("home:2026-12-19").is_some());
    let w = find("warranty:").unwrap();
    assert_eq!(w["at"], "2026-12-12T09:05:00");
    assert!(w["body"].as_str().unwrap().contains("11 January 2027"));
    assert_eq!(find("chores:2026-12-12").unwrap()["body"], "Max: Feed the cat");
    assert_eq!(find("chores:2026-12-13").unwrap()["body"], "Max: Make your bed, Feed the cat");
}

fn fails(app: &App, cmd: &str, args: Value) -> String {
    format!("{:#}", rt().block_on(app.dispatch(cmd, args)).expect_err(&format!("{cmd} should fail")))
}

/// Send every change one way, as the screen does when it syncs.
fn sync_one_way(from: &App, to: &App) -> i64 {
    let ch = call(from, "sync.changes", json!({ "after": 0, "limit": 100000 }));
    call(to, "sync.apply", json!({ "changes": ch["changes"] }))["changed"].as_i64().unwrap()
}

#[test]
fn two_devices_sync_and_the_newer_change_wins() {
    let (phone, _, kid) = setup();
    let server = App::in_memory().unwrap();
    // Both start with the same starter recipes, so the first sync makes no copies.
    let recipes = call(&phone, "recipes.list", json!({})).as_array().unwrap().len();
    sync_one_way(&phone, &server);
    assert_eq!(call(&server, "recipes.list", json!({})).as_array().unwrap().len(), recipes);
    assert_eq!(call(&server, "members.list", json!({})).as_array().unwrap().len(), 2);
    sync_one_way(&server, &phone);
    assert_eq!(call(&phone, "recipes.list", json!({})).as_array().unwrap().len(), recipes);
    assert_eq!(sync_one_way(&phone, &server), 0, "a second sync changes nothing");
    assert_eq!(sync_one_way(&server, &phone), 0);

    // A change on each side reaches the other side.
    let task = call(&phone, "maintenance.save", json!({ "task": { "name": "Clean gutters", "everyN": 6, "nextDue": "2027-01-01" } }));
    let filter = call(&server, "pantry.save", json!({ "item": { "name": "Rice" } }));
    sync_one_way(&phone, &server);
    sync_one_way(&server, &phone);
    assert_eq!(call(&server, "maintenance.list", json!({}))[0]["name"], "Clean gutters");
    assert_eq!(call(&phone, "pantry.list", json!({}))[0]["name"], "Rice");

    // Both sides edit the same row. The later edit wins on both sides.
    std::thread::sleep(std::time::Duration::from_millis(5));
    let mut t = task.clone();
    t["name"] = json!("Clean gutters (phone)");
    call(&phone, "maintenance.save", json!({ "task": t }));
    std::thread::sleep(std::time::Duration::from_millis(5));
    t["name"] = json!("Clean gutters (server)");
    call(&server, "maintenance.save", json!({ "task": t }));
    sync_one_way(&phone, &server);
    sync_one_way(&server, &phone);
    assert_eq!(call(&server, "maintenance.list", json!({}))[0]["name"], "Clean gutters (server)");
    assert_eq!(call(&phone, "maintenance.list", json!({}))[0]["name"], "Clean gutters (server)");

    // A delete travels, and so do the rows that go with it.
    call(&phone, "logs.save", json!({ "log": { "memberId": kid, "workoutName": "Swings", "date": "2026-12-14" } }));
    sync_one_way(&phone, &server);
    assert_eq!(call(&server, "points.list", json!({})).as_array().unwrap().len(), 1);
    std::thread::sleep(std::time::Duration::from_millis(5));
    call(&phone, "members.delete", json!({ "id": kid }));
    call(&phone, "pantry.delete", json!({ "id": filter["id"] }));
    sync_one_way(&phone, &server);
    assert_eq!(call(&server, "members.list", json!({})).as_array().unwrap().len(), 1);
    assert_eq!(call(&server, "points.list", json!({})).as_array().unwrap().len(), 0, "the member's points went too");
    assert_eq!(call(&server, "pantry.list", json!({})).as_array().unwrap().len(), 0);
    // The deleted rows do not come back from a device that still had them.
    assert_eq!(sync_one_way(&server, &phone), 0);
    assert_eq!(call(&phone, "members.list", json!({})).as_array().unwrap().len(), 1);

    // Changes arrive in pages.
    let page = call(&phone, "sync.changes", json!({ "after": 0, "limit": 3 }));
    assert_eq!(page["more"], true);
    assert!(page["seq"].as_i64().unwrap() > 0);
    assert!(fails(&server, "sync.apply", json!({ "changes": [{ "tbl": "settings", "id": "x", "op": "D", "at": "2026" }] })).contains("does not know"));
}

#[test]
fn parent_pin_guards_adult_actions() {
    let (app, _, kid) = setup();
    let bed = call(&app, "chores.save", json!({ "chore": { "name": "Make your bed", "points": 5, "frequency": "daily", "active": true } }));
    assert!(fails(&app, "rewards.setPin", json!({ "pin": "12" })).contains("4 to 8 digits"));
    let s = call(&app, "rewards.setPin", json!({ "pin": "2468" }));
    assert_eq!(s["hasPin"], true);
    assert_eq!(s["rewards"]["pin"], "", "the PIN never reaches the screen");
    assert_eq!(call(&app, "rewards.checkPin", json!({ "pin": "0000" }))["ok"], false);
    assert_eq!(call(&app, "rewards.checkPin", json!({ "pin": "2468" }))["ok"], true);

    // A child can tick a chore and take it back, but cannot approve it or mark it as an adult.
    let p = call(&app, "chores.complete", json!({ "choreId": bed["id"], "memberId": kid, "date": "2026-12-14" }));
    assert!(fails(&app, "points.approve", json!({ "id": p["id"] })).contains("parent PIN"));
    assert!(fails(&app, "chores.complete", json!({ "choreId": bed["id"], "memberId": kid, "date": "2026-12-15", "byAdult": true })).contains("parent PIN"));
    assert!(fails(&app, "points.add", json!({ "memberId": kid, "points": 500 })).contains("parent PIN"));
    assert!(fails(&app, "chores.save", json!({ "chore": { "name": "Free points", "points": 999 } })).contains("parent PIN"));
    call(&app, "points.delete", json!({ "id": p["id"] }));

    let p = call(&app, "chores.complete", json!({ "choreId": bed["id"], "memberId": kid, "date": "2026-12-14" }));
    call(&app, "points.approve", json!({ "id": p["id"], "pin": "2468" }));
    assert!(fails(&app, "points.delete", json!({ "id": p["id"] })).contains("parent PIN"), "approved points need an adult to remove");

    // Saving other settings keeps the PIN. Changing the rules needs it.
    let mut s = call(&app, "settings.get", json!({}));
    s["householdName"] = json!("New name");
    call(&app, "settings.save", json!({ "settings": s }));
    s["rewards"]["approval"] = json!(false);
    assert!(fails(&app, "settings.save", json!({ "settings": s })).contains("parent PIN"));
    call(&app, "settings.save", json!({ "settings": s, "pin": "2468" }));
    assert_eq!(call(&app, "settings.get", json!({}))["hasPin"], true);

    // Removing the PIN needs the current one.
    assert!(fails(&app, "rewards.setPin", json!({ "pin": "" })).contains("parent PIN"));
    assert_eq!(call(&app, "rewards.setPin", json!({ "pin": "", "current": "2468" }))["hasPin"], false);
}

#[test]
fn chores_rotate_need_photos_and_pay_allowance() {
    let app = App::in_memory().unwrap();
    let ms = call(&app, "household.setup", json!({ "members": [
        { "name": "Pat", "kind": "adult" }, { "name": "Mia", "kind": "child" }, { "name": "Leo", "kind": "child" } ] }));
    let (pat, mia, leo) = (ms[0]["id"].as_str().unwrap(), ms[1]["id"].as_str().unwrap(), ms[2]["id"].as_str().unwrap());

    // A rotating chore belongs to one child each week, and to the other child the week after.
    let bins = call(&app, "chores.save", json!({ "chore": { "name": "Take out the bins", "points": 10, "frequency": "weekly", "rotate": true, "active": true } }));
    let turn = |date: &str| call(&app, "chores.board", json!({ "date": date }))["chores"][0]["currentMemberId"].as_str().unwrap().to_string();
    let (w1, w2, w3) = (turn("2026-12-14"), turn("2026-12-21"), turn("2026-12-28"));
    assert_ne!(w1, w2);
    assert_eq!(w1, w3);
    assert_eq!(turn("2026-12-20"), w1, "the turn lasts from Monday to Sunday");
    let other = if w1 == mia { leo } else { mia };
    assert!(fails(&app, "chores.complete", json!({ "choreId": bins["id"], "memberId": other, "date": "2026-12-14" })).contains("this week"));
    call(&app, "chores.complete", json!({ "choreId": bins["id"], "memberId": w1, "date": "2026-12-14", "byAdult": true }));
    let board = call(&app, "chores.board", json!({ "date": "2026-12-14" }));
    assert_eq!(board["assignments"][&w1], json!([bins["id"]]));
    assert!(board["assignments"].get(other).is_none());

    // Chores for adults, and for everyone.
    let cook = call(&app, "chores.save", json!({ "chore": { "name": "Cook dinner", "points": 0, "frequency": "daily", "audience": "adults", "active": true } }));
    assert!(fails(&app, "chores.complete", json!({ "choreId": cook["id"], "memberId": mia, "date": "2026-12-14" })).contains("not for this person"));
    call(&app, "chores.complete", json!({ "choreId": cook["id"], "memberId": pat, "date": "2026-12-14", "byAdult": true }));
    let board = call(&app, "chores.board", json!({ "date": "2026-12-14" }));
    assert_eq!(board["members"].as_array().unwrap().len(), 3, "the adult is on the board now");

    // Photo proof: needed from a child, shown to the adult, removed on approval.
    let room = call(&app, "chores.save", json!({ "chore": { "name": "Tidy your room", "points": 20, "frequency": "daily", "needsPhoto": true, "active": true } }));
    assert!(fails(&app, "chores.complete", json!({ "choreId": room["id"], "memberId": mia, "date": "2026-12-14" })).contains("Add a photo"));
    let p = call(&app, "chores.complete", json!({ "choreId": room["id"], "memberId": mia, "date": "2026-12-14", "photo": "data:image/jpeg;base64,aGVsbG8=" }));
    assert_eq!(p["hasPhoto"], true);
    assert!(p.get("photo").is_none(), "lists never carry the photo itself");
    assert_eq!(call(&app, "points.photo", json!({ "id": p["id"] }))["data"], "aGVsbG8=");
    call(&app, "points.approve", json!({ "id": p["id"] }));
    assert!(fails(&app, "points.photo", json!({ "id": p["id"] })).contains("no photo"));
    call(&app, "chores.complete", json!({ "choreId": room["id"], "memberId": mia, "date": "2026-12-15", "byAdult": true }));

    // Streak: two days in a row. It stays alive on the next day until that day ends.
    let streak = |date: &str| {
        let b = call(&app, "chores.board", json!({ "date": date }));
        b["members"].as_array().unwrap().iter().find(|m| m["memberId"] == mia).unwrap()["streak"].as_i64().unwrap()
    };
    assert_eq!(streak("2026-12-15"), 2);
    assert_eq!(streak("2026-12-16"), 2);
    assert_eq!(streak("2026-12-17"), 0);

    // Allowance: points turn into money at the household's rate.
    assert!(fails(&app, "rewards.payout", json!({ "memberId": mia, "points": 10 })).contains("worth"));
    let mut s = call(&app, "settings.get", json!({}));
    s["rewards"]["pointValue"] = json!(0.05);
    s["rewards"]["goals"] = json!({ mia: { "name": "Skateboard", "points": 400 } });
    s["currency"] = json!("£");
    let s = call(&app, "settings.save", json!({ "settings": s }));
    assert_eq!(s["rewards"]["goals"][mia]["name"], "Skateboard");
    let paid = call(&app, "rewards.payout", json!({ "memberId": mia, "points": 30 }));
    assert_eq!(paid["description"], "💰 Allowance paid: £1.50");
    assert_eq!(paid["points"], -30);
    assert!(fails(&app, "rewards.payout", json!({ "memberId": mia, "points": 5000 })).contains("points"));
}

#[test]
fn pantry_papers_utilities_providers_and_calendar() {
    let (app, adult, _) = setup();
    // Pantry items stay off the shopping list, whatever the plural.
    let r = call(&app, "recipes.save", json!({ "recipe": { "title": "Tomato rice", "servings": 2, "ingredients": [
        { "qty": 2.0, "unit": "", "item": "tomatoes" }, { "qty": 1.0, "unit": "cup", "item": "rice" }, { "qty": 1.0, "unit": "", "item": "onion" } ] } }));
    call(&app, "plan.save", json!({ "entry": { "date": "2026-12-14", "slot": "dinner", "recipeId": r["id"], "servings": 2, "memberIds": [] } }));
    call(&app, "pantry.save", json!({ "item": { "name": "Tomato" } }));
    call(&app, "pantry.save", json!({ "item": { "name": "Rice", "qty": "2 kg" } }));
    call(&app, "pantry.save", json!({ "item": { "name": "rice" } }));
    assert_eq!(call(&app, "pantry.list", json!({})).as_array().unwrap().len(), 2, "the same food is one row");
    let list = call(&app, "shopping.generate", json!({ "start": "2026-12-14", "end": "2026-12-20" }));
    let names: Vec<&str> = list.as_array().unwrap().iter().map(|i| i["name"].as_str().unwrap()).collect();
    assert_eq!(names, vec!["onion"]);
    // Ticked items move to the pantry.
    let mut onion = list[0].clone();
    onion["checked"] = json!(true);
    call(&app, "shopping.save", json!({ "item": onion }));
    assert_eq!(call(&app, "pantry.fromShopping", json!({}))["moved"], 1);
    assert_eq!(call(&app, "shopping.list", json!({})).as_array().unwrap().len(), 0);
    assert_eq!(call(&app, "pantry.list", json!({})).as_array().unwrap().len(), 3);

    // Papers: a file is optional, and editing the details keeps the file.
    let paint = call(&app, "papers.save", json!({ "paper": { "name": "Hallway paint", "category": "Paint", "notes": "Dulux Timeless, matt" } }));
    assert_eq!(paint["size"], 0);
    let mut policy = call(&app, "papers.save", json!({ "paper": { "name": "Home insurance", "category": "Insurance", "expiresOn": "2027-01-13", "fileName": "policy.pdf", "mime": "application/pdf", "data": "aGVsbG8=" } }));
    assert_eq!(policy["size"], 5);
    policy["notes"] = json!("Policy 123");
    call(&app, "papers.save", json!({ "paper": policy }));
    assert_eq!(call(&app, "papers.get", json!({ "id": policy["id"] }))["data"], "aGVsbG8=");
    assert!(call(&app, "papers.list", json!({})).as_array().unwrap().iter().all(|p| p["data"] == ""));
    let cleared = call(&app, "papers.save", json!({ "paper": policy, "removeFile": true }));
    assert_eq!(cleared["fileName"], "");
    // The paper's end date makes a reminder 30 days before.
    let rem = call(&app, "reminders.upcoming", json!({ "from": "2026-12-14T00:00:00", "to": "2026-12-15T00:00:00" }));
    assert!(rem.as_array().unwrap().iter().any(|x| x["body"] == "Home insurance ends on 13 January 2027."));

    // Utilities.
    call(&app, "utilities.save", json!({ "entry": { "utility": "electricity", "date": "2026-11-30", "reading": 12000.0 } }));
    call(&app, "utilities.save", json!({ "entry": { "utility": "electricity", "date": "2026-12-31", "reading": 12350.0, "cost": 98.0 } }));
    assert!(fails(&app, "utilities.save", json!({ "entry": { "utility": "electricity", "date": "2026-12-31" } })).contains("Enter"));
    assert_eq!(call(&app, "utilities.list", json!({})).as_array().unwrap().len(), 2);

    // Providers link to appliances and tasks. Deleting a provider clears the links.
    let pro = call(&app, "providers.save", json!({ "provider": { "name": "City Plumbing", "trade": "Plumber", "phone": "555 0100" } }));
    let a = call(&app, "appliances.save", json!({ "appliance": { "name": "Water heater", "providerId": pro["id"], "replaceCost": 2400.0, "warrantyUntil": "2026-12-16" } }));
    let t = call(&app, "maintenance.save", json!({ "task": { "name": "Flush the water heater", "everyN": 2, "everyUnit": "days", "nextDue": "2026-12-15", "providerId": pro["id"], "applianceId": a["id"], "memberId": adult } }));
    assert_eq!(t["providerId"], pro["id"]);
    assert_eq!(a["replaceCost"], 2400.0);
    call(&app, "providers.delete", json!({ "id": pro["id"] }));
    assert!(call(&app, "appliances.list", json!({}))[0]["providerId"].is_null());
    assert!(call(&app, "maintenance.list", json!({}))[0]["providerId"].is_null());

    // The calendar shows the meal, the repeating task and the dates that end.
    let cal = call(&app, "calendar.list", json!({ "start": "2026-12-14", "end": "2026-12-20" }));
    let got: Vec<String> = cal.as_array().unwrap().iter().map(|e| format!("{} {} {}", e["date"].as_str().unwrap(), e["kind"].as_str().unwrap(), e["title"].as_str().unwrap())).collect();
    assert_eq!(got, vec![
        "2026-12-14 meal Tomato rice",
        "2026-12-15 maintenance Flush the water heater",
        "2026-12-16 warranty Warranty ends: Water heater",
        "2026-12-17 maintenance Flush the water heater",
        "2026-12-19 maintenance Flush the water heater",
    ]);
}

#[test]
fn recalls_match_the_model_and_receipts_fill_fields() {
    let records = vec![
        json!({ "Title": "Acme Recalls Dishwashers Due to Fire Hazard", "RecallDate": "2022-03-01T00:00:00", "URL": "https://example.org/1",
                "Description": "This recall involves models SMS-4HVI 33E and SMS5.", "Hazards": [{ "Name": "Fire hazard." }], "Products": [] }),
        json!({ "Title": "Acme Recalls Dishwashers", "RecallDate": "2024-05-01T00:00:00", "URL": "https://example.org/2", "Description": "Other models.", "Products": [] }),
        json!({ "Title": "Acme Recalls Drills", "RecallDate": "2025-01-01T00:00:00", "URL": "https://example.org/3", "Description": "Cordless drills.", "Products": [] }),
    ];
    let got = recalls::pick(&records, "sms4hvi33e", &recalls::kind_words("Dishwasher", "Kitchen dishwasher"));
    assert_eq!(got.len(), 2, "the drill recall is left out");
    assert!(got[0].model_match, "the recall that names the model comes first");
    assert_eq!(got[0].date, "2022-03-01");
    assert_eq!(got[0].hazard, "Fire hazard.");
    assert!(!got[1].model_match);

    let fields = home::receipt_fields(&json!({ "is_receipt": true, "name": "Dishwasher", "brand": "Bosch", "model": "SMS4", "serial": "", "vendor": "Appliance World",
        "purchase_date": "2025-02-05", "price": 649.0, "warranty_months": 24 })).unwrap();
    assert_eq!(fields["warrantyUntil"], "2027-02-05");
    assert_eq!(fields["price"], 649.0);
    assert!(home::receipt_fields(&json!({ "is_receipt": false })).is_err());
    // With no Claude set up, the app says what to do.
    let app = App::in_memory().unwrap();
    if std::env::var("ANTHROPIC_API_KEY").is_err() {
        assert!(fails(&app, "appliances.readReceipt", json!({ "mime": "image/png", "data": "aGVsbG8=" })).contains("Set up Claude"));
    }
}

#[test]
fn settings_sync_and_the_pin_is_scrambled() {
    let (phone, _, kid) = setup();
    let server = App::in_memory().unwrap();
    let s = call(&phone, "rewards.setPin", json!({ "pin": "2468" }));
    assert_eq!(s["hasPin"], true);
    // The database holds a scrambled form, and a backup does too.
    let backup = call(&phone, "data.export", json!({})).to_string();
    assert!(!backup.contains("2468"), "the PIN is not in the backup");
    assert!(backup.contains("h1$"));
    assert_eq!(call(&phone, "rewards.checkPin", json!({ "pin": "2468" }))["ok"], true);
    assert_eq!(call(&phone, "rewards.checkPin", json!({ "pin": "2469" }))["ok"], false);
    assert!(rewards::pin_matches("1234", "1234"), "a plain PIN from an old backup still works");

    let mut s = call(&phone, "settings.get", json!({}));
    s["currency"] = json!("€");
    s["energy"]["region"] = json!("DE");
    s["aiModel"] = json!("device-only-model");
    call(&phone, "settings.save", json!({ "settings": s, "pin": "2468" }));
    sync_one_way(&phone, &server);
    let got = call(&server, "settings.get", json!({}));
    assert_eq!(got["currency"], "€");
    assert_eq!(got["energy"]["region"], "DE");
    assert_eq!(got["householdName"], "Test House");
    assert_eq!(got["hasPin"], true, "the PIN reached the other device");
    assert_ne!(got["aiModel"], "device-only-model", "device settings stay on the device");
    assert!(fails(&server, "points.add", json!({ "memberId": kid, "points": 5 })).contains("parent PIN"));
    call(&server, "points.add", json!({ "memberId": kid, "points": 5, "pin": "2468" }));
    // Saving with no change sends nothing.
    let before = call(&phone, "sync.changes", json!({ "after": 0, "limit": 100000 }));
    let s = call(&phone, "settings.get", json!({}));
    call(&phone, "settings.save", json!({ "settings": s, "pin": "2468" }));
    let after = call(&phone, "sync.changes", json!({ "after": before["seq"], "limit": 100000 }));
    assert_eq!(after["changes"].as_array().unwrap().iter().filter(|c| c["tbl"] == "shared_settings").count(), 0);
}

#[test]
fn bills_events_cars_pets_todos_and_the_calendar_file() {
    let (app, adult, _) = setup();
    let rent = call(&app, "bills.save", json!({ "bill": { "name": "Internet", "category": "Internet", "amount": 40.0, "everyN": 1, "everyUnit": "months", "nextDue": "2026-12-17" } }));
    call(&app, "bills.save", json!({ "bill": { "name": "Car tax", "amount": 120.0, "everyN": 1, "everyUnit": "years", "nextDue": "2027-03-01", "autopay": true } }));
    assert!(fails(&app, "bills.save", json!({ "bill": { "name": " " } })).contains("name"));
    let list = call(&app, "bills.list", json!({}));
    assert_eq!(list["bills"][0]["name"], "Internet");
    assert_eq!(list["bills"][1]["autopay"], true);
    assert_eq!(list["yearly"], 600.0);
    // Paying moves the bill one month on. Taking the payment back restores the date.
    let paid = call(&app, "bills.pay", json!({ "id": rent["id"], "date": "2026-12-16" }));
    assert_eq!(paid["nextDue"], "2027-01-17");
    let log = call(&app, "bills.list", json!({}))["log"].clone();
    assert_eq!(log[0]["amount"], 40.0);
    call(&app, "bills.unpay", json!({ "logId": log[0]["id"] }));
    assert_eq!(call(&app, "bills.list", json!({}))["bills"][0]["nextDue"], "2026-12-17");
    // A partial save keeps the other fields.
    call(&app, "bills.save", json!({ "bill": { "id": rent["id"], "amount": 45.0 } }));
    assert_eq!(call(&app, "bills.list", json!({}))["bills"][0]["name"], "Internet");

    call(&app, "events.save", json!({ "event": { "title": "Grandma", "date": "2020-12-18", "kind": "birthday", "yearly": true } }));
    call(&app, "events.save", json!({ "event": { "title": "School play", "date": "2026-12-15", "time": "18:00", "kind": "school" } }));
    assert!(fails(&app, "events.save", json!({ "event": { "title": "No date" } })).contains("date"));
    let car = call(&app, "vehicles.save", json!({ "vehicle": { "name": "Family car", "make": "Toyota", "year": 2019, "inspectionUntil": "2026-12-19", "serviceDue": "" } }));
    assert!(car["serviceDue"].is_null(), "an empty date is stored as no date");
    let pet = call(&app, "pets.save", json!({ "pet": { "name": "Biscuit", "species": "Dog" } }));
    call(&app, "petEvents.save", json!({ "event": { "petId": pet["id"], "kind": "vaccine", "name": "Rabies vaccine", "date": "2025-12-20", "nextDue": "2026-12-20" } }));
    let todo = call(&app, "todos.save", json!({ "todo": { "text": "Book the dentist", "memberId": adult, "due": "2026-12-14" } }));
    assert!(todo["createdAt"].as_str().unwrap().len() > 10);

    let cal = call(&app, "calendar.list", json!({ "start": "2026-12-14", "end": "2026-12-20" }));
    let got: Vec<String> = cal.as_array().unwrap().iter().map(|e| format!("{} {} {}", e["date"].as_str().unwrap(), e["kind"].as_str().unwrap(), e["title"].as_str().unwrap())).collect();
    assert_eq!(got, vec![
        "2026-12-14 todo Book the dentist",
        "2026-12-15 event School play",
        "2026-12-17 bill Bill: Internet",
        "2026-12-18 event 🎂 Grandma",
        "2026-12-19 car Inspection due: Family car",
        "2026-12-20 pet Biscuit: Rabies vaccine",
    ]);
    // A monthly bill shows each month in a longer range.
    let long = call(&app, "calendar.list", json!({ "start": "2026-12-01", "end": "2027-03-31" }));
    assert_eq!(long.as_array().unwrap().iter().filter(|e| e["title"] == "Bill: Internet").count(), 4);

    // Reminders: the bill three days before and on the day, the event on the day.
    let rem = |day: &str| call(&app, "reminders.upcoming", json!({ "from": format!("{day}T00:00:00"), "to": format!("{day}T23:59:00") }));
    let bodies = |day: &str| rem(day).as_array().unwrap().iter().map(|r| r["body"].as_str().unwrap().to_string()).collect::<Vec<_>>();
    assert!(bodies("2026-12-14").contains(&"Bill: Internet · 45.00 · on 17 December".to_string()));
    assert!(bodies("2026-12-14").contains(&"Book the dentist · today".to_string()));
    assert!(bodies("2026-12-17").contains(&"Bill: Internet · 45.00 · today".to_string()));
    assert!(bodies("2026-12-15").contains(&"School play · 18:00 · today".to_string()));
    assert!(bodies("2026-12-13").contains(&"Biscuit: Rabies vaccine · vaccine · on 20 December".to_string()));

    // A done to-do leaves the calendar.
    call(&app, "todos.save", json!({ "todo": { "id": todo["id"], "done": true } }));
    assert!(call(&app, "todos.list", json!({}))[0]["doneAt"].is_string());
    assert!(!call(&app, "calendar.list", json!({ "start": "2026-12-14", "end": "2026-12-14" })).to_string().contains("dentist"));
    call(&app, "todos.clearDone", json!({}));
    assert_eq!(call(&app, "todos.list", json!({})).as_array().unwrap().len(), 0);

    // The calendar file.
    call(&app, "events.save", json!({ "event": { "title": "Dinner; with, friends", "date": dates::fmt(dates::today()) } }));
    let ics = call(&app, "calendar.ics", json!({}))["ics"].as_str().unwrap().to_string();
    assert!(ics.starts_with("BEGIN:VCALENDAR\r\n") && ics.ends_with("END:VCALENDAR\r\n"));
    assert!(ics.contains("SUMMARY:Dinner\\; with\\, friends"));
    assert!(ics.contains("X-WR-CALNAME:Test House"));

    // Sheets and projects.
    call(&app, "sheets.save", json!({ "id": "emergency", "data": { "waterValve": "Under the kitchen sink" } }));
    assert_eq!(call(&app, "sheets.get", json!({ "id": "emergency" }))["data"]["waterValve"], "Under the kitchen sink");
    assert_eq!(call(&app, "sheets.get", json!({ "id": "sitter" }))["data"], json!({}));
    assert!(fails(&app, "sheets.save", json!({ "id": "other", "data": {} })).contains("Unknown"));
    let project = call(&app, "projects.save", json!({ "project": { "name": "New bathroom", "status": "done", "cost": 8200.0, "finished": "2026-06-01" } }));
    let photo = call(&app, "papers.save", json!({ "paper": { "name": "Bathroom after", "category": "Other", "projectId": project["id"], "fileName": "a.png", "mime": "image/png", "data": "aGVsbG8=" } }));
    assert_eq!(photo["projectId"], project["id"]);
    call(&app, "projects.delete", json!({ "id": project["id"] }));
    assert!(call(&app, "papers.list", json!({}))[0]["projectId"].is_null());
}

#[test]
fn extra_jobs_reading_and_pantry_dates() {
    let app = App::in_memory().unwrap();
    let ms = call(&app, "household.setup", json!({ "members": [{ "name": "Pat", "kind": "adult" }, { "name": "Mia", "kind": "child" }, { "name": "Leo", "kind": "child" }] }));
    let (mia, leo) = (ms[1]["id"].as_str().unwrap(), ms[2]["id"].as_str().unwrap());
    let balance = |id: &str| {
        let b = call(&app, "chores.board", json!({}));
        b["members"].as_array().unwrap().iter().find(|m| m["memberId"] == id).unwrap()["balance"].as_i64().unwrap()
    };
    // The first child to take a job has it.
    let job = call(&app, "jobs.save", json!({ "job": { "name": "Wash the car", "emoji": "🚗", "points": 40 } }));
    assert!(fails(&app, "jobs.done", json!({ "id": job["id"] })).contains("Take the job first"));
    call(&app, "jobs.claim", json!({ "id": job["id"], "memberId": mia }));
    assert!(fails(&app, "jobs.claim", json!({ "id": job["id"], "memberId": leo })).contains("Someone else"));
    call(&app, "jobs.release", json!({ "id": job["id"] }));
    call(&app, "jobs.claim", json!({ "id": job["id"], "memberId": leo }));
    let p = call(&app, "jobs.done", json!({ "id": job["id"] }));
    assert_eq!(p["status"], "pending");
    assert_eq!(p["description"], "🚗 Wash the car");
    call(&app, "points.approve", json!({ "id": p["id"] }));
    assert_eq!(balance(leo), 40);
    assert_eq!(call(&app, "jobs.list", json!({}))[0]["status"], "done");

    // Reading earns 2 points for each 10 minutes.
    let r = call(&app, "reading.save", json!({ "memberId": mia, "date": "2026-12-14", "minutes": 35, "title": "The Hobbit", "byAdult": true }));
    assert_eq!(balance(mia), 7);
    assert_eq!(call(&app, "reading.list", json!({ "memberId": mia }))[0]["title"], "The Hobbit");
    assert_eq!(call(&app, "reading.list", json!({ "memberId": leo })).as_array().unwrap().len(), 0);
    assert!(fails(&app, "reading.save", json!({ "memberId": mia, "minutes": 0 })).contains("minutes"));
    call(&app, "reading.delete", json!({ "id": r["id"] }));
    assert_eq!(balance(mia), 0);

    // Pantry use-by dates make a reminder two days before.
    call(&app, "pantry.save", json!({ "item": { "name": "Chicken", "useBy": "2026-12-16" } }));
    call(&app, "pantry.save", json!({ "item": { "name": "Rice" } }));
    assert_eq!(call(&app, "pantry.list", json!({})).as_array().unwrap().iter().find(|p| p["name"] == "Chicken").unwrap()["useBy"], "2026-12-16");
    let rem = call(&app, "reminders.upcoming", json!({ "from": "2026-12-14T00:00:00", "to": "2026-12-14T23:59:00" }));
    assert!(rem.as_array().unwrap().iter().any(|x| x["body"] == "Chicken — use by 16 December."));
    let prompt = extras::cook_prompt(&app.conn()).unwrap();
    assert!(prompt.contains("- Chicken, use by 2026-12-16") && prompt.contains("Saved recipes:"));
    if std::env::var("ANTHROPIC_API_KEY").is_err() {
        assert!(fails(&app, "pantry.suggest", json!({})).contains("Set up Claude"));
    }
    assert!(fails(&app, "pantry.lookupBarcode", json!({ "code": "12" })).contains("6 to 14 digits"));
    // Solar is a utility.
    call(&app, "utilities.save", json!({ "entry": { "utility": "solar", "date": "2026-12-01", "usage": 210.0 } }));
}

#[test]
fn offers_match_on_the_device() {
    let (app, _, _) = setup();
    let list: offers::OfferList = serde_json::from_value(json!({
        "updated": "2026-12-01", "clickUrl": "http://evil.example/track",
        "offers": [
            { "id": "hp-1", "kind": "product", "vendor": "Warm Co", "title": "Heat pump water heater", "url": "https://warm.example/hp", "categories": ["Water heater"], "fuels": ["gas", "oil"], "minAge": 8, "regions": ["US"] },
            { "id": "hp-uk", "kind": "product", "vendor": "Warm UK", "title": "Heat pump", "url": "https://warm.example/uk", "categories": ["Water heater"], "regions": ["GB"] },
            { "id": "inst-1", "kind": "installer", "vendor": "Plumb Right", "title": "Water heater installers", "url": "https://plumb.example", "categories": ["Water heater"] },
            { "id": "bad-1", "kind": "product", "vendor": "Shady", "title": "Click me", "url": "javascript:alert(1)" },
            { "id": "", "vendor": "No id", "title": "x", "url": "https://x.example" }
        ]
    })).unwrap();
    let list = offers::clean(list);
    assert_eq!(list.offers.len(), 3, "unsafe and incomplete offers are dropped");
    assert_eq!(list.click_url, "", "a tap address must be https");
    offers::store(&app.conn(), &list).unwrap();

    let mut s = call(&app, "settings.get", json!({}));
    assert_eq!(s["offers"]["enabled"], true);
    s["energy"]["region"] = json!("US");
    call(&app, "settings.save", json!({ "settings": s }));
    let old = call(&app, "appliances.save", json!({ "appliance": { "name": "Old heater", "category": "Water heater", "fuel": "gas", "purchaseDate": "2012-01-01" } }));
    let new = call(&app, "appliances.save", json!({ "appliance": { "name": "New heater", "category": "Water heater", "fuel": "gas", "purchaseDate": dates::fmt(dates::today()) } }));
    let electric = call(&app, "appliances.save", json!({ "appliance": { "name": "Fridge", "category": "Fridge or freezer", "fuel": "electric" } }));
    let m = call(&app, "offers.matched", json!({}));
    let ids = |a: &Value, kind: &str| m["byAppliance"][a["id"].as_str().unwrap()][kind].as_array().map(|l| l.iter().map(|o| o["id"].as_str().unwrap().to_string()).collect::<Vec<_>>()).unwrap_or_default();
    assert_eq!(ids(&old, "products"), vec!["hp-1"], "old and gas and in the US");
    assert_eq!(ids(&old, "installers"), vec!["inst-1"]);
    assert!(ids(&new, "products").is_empty(), "too new for the offer");
    assert_eq!(ids(&new, "installers"), vec!["inst-1"]);
    assert!(m["byAppliance"].get(electric["id"].as_str().unwrap()).is_none());

    // The household can turn sponsored suggestions off.
    let mut s = call(&app, "settings.get", json!({}));
    s["offers"]["enabled"] = json!(false);
    call(&app, "settings.save", json!({ "settings": s }));
    assert_eq!(call(&app, "offers.matched", json!({}))["byAppliance"], json!({}));
    assert_eq!(call(&app, "offers.refresh", json!({}))["count"], 0);
}

#[test]
fn bin_days_remind_the_evening_before() {
    let (app, _, _) = setup();
    let mut s = call(&app, "settings.get", json!({}));
    s["notifications"]["bins"] = json!([{ "name": "Recycling", "next": "2026-12-16", "everyWeeks": 2 }, { "name": "Rubbish", "next": "2026-12-09", "everyWeeks": 1 }]);
    call(&app, "settings.save", json!({ "settings": s }));
    let rem = |day: &str| call(&app, "reminders.upcoming", json!({ "from": format!("{day}T00:00:00"), "to": format!("{day}T23:59:00") }));
    let r = rem("2026-12-15");
    let bin = r.as_array().unwrap().iter().find(|x| x["title"] == "Bin day tomorrow 🗑️").expect("a bin reminder");
    assert_eq!(bin["body"], "Put out: Recycling, Rubbish.");
    assert_eq!(bin["at"], "2026-12-15T19:00:00");
    assert!(rem("2026-12-22").to_string().contains("Put out: Rubbish."));
    assert!(!rem("2026-12-16").to_string().contains("Bin day"));
    let cal = call(&app, "calendar.list", json!({ "start": "2026-12-14", "end": "2026-12-27" }));
    let bins: Vec<&str> = cal.as_array().unwrap().iter().filter(|e| e["kind"] == "bin").map(|e| e["date"].as_str().unwrap()).collect();
    assert_eq!(bins, vec!["2026-12-16", "2026-12-23"]);
}
