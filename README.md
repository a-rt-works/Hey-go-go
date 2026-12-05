# Hey Go Go

A family food, diet and kettlebell training app.
It is built in Rust with a SQLite database.
It runs as a macOS app today, and it is ready for iOS and Android.

![Today](docs/screenshots/01-today.png)

## Features

**Food**
- **Recipes**: 16 family recipes are included. You can scale servings, tick off ingredients and use cook mode.
- **Import from a link**: Paste a recipe URL. The app reads the recipe data that most recipe sites publish.
  With an Anthropic API key, Claude cleans up the recipe and estimates nutrition. Claude can also read pasted text.
- **Meal planner**: Plan a week of breakfast, lunch, dinner and snacks. Copy last week with one click.
- **Shopping list**: The app builds the list from the meal plan, merges amounts and groups items by aisle.
- **Food log**: Log a planned meal, a recipe or a quick entry. Track calories, protein, carbs, fat and body weight.

**Fitness (kettlebells)**
- **Plan generator**: The app builds a 4-week kettlebell plan for each person. Plans differ for beginners, intermediates and kids.
- **Workout library**: 13 built-in workouts and 45 exercises. You can edit them or create your own.
- **Workout runner**: A full-screen timer with large text. It handles sets, rest, EMOM, AMRAP and intervals.
  It names the bell weight for each person.
- **Progress**: Streaks, workouts per week, swing counts, plan completion, nutrition and weight charts.

**Household**
- Four people with their own avatars, nutrition targets and kettlebell weights.
- No accounts and no sign-in.
- Export and restore a JSON backup.

## Screens

| | |
|---|---|
| ![Recipes](docs/screenshots/02-recipes.png) | ![Recipe](docs/screenshots/03-recipe-detail.png) |
| ![Meal plan](docs/screenshots/05-meal-plan.png) | ![Training](docs/screenshots/07-training.png) |
| ![Runner](docs/screenshots/14-runner-set.png) | ![Progress](docs/screenshots/10-progress.png) |

More screens, including dark mode and phone sizes, are in [docs/screenshots](docs/screenshots).

## How it is built

```
crates/core     hgg-core: SQLite database, all app logic, recipe import, plan generator
crates/server   hgg-server: optional household server (HTTP) for sharing one database
src-tauri       hey-go-go: the Tauri 2 app for macOS, iOS and Android
ui              React + TypeScript + Mantine user interface
```

- The UI calls one function: `api(cmd, args)`.
- In the app, Tauri passes that call to `hgg-core` directly.
- When a household server is set, the UI sends the same call over HTTP to `POST /api/<cmd>`.
- Every table uses UUID ids and an `updated_at` time. This prepares the data for sync between devices.

## Install on macOS

You need Rust and Node.js.

```bash
# 1. Install tools (once)
xcode-select --install
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
brew install node

# 2. Get the code
git clone https://github.com/a-rt-works/Hey-go-go.git
cd Hey-go-go
git checkout claude/ecstatic-hamilton-r0tjpr

# 3. Build the app
cd ui
npm install
npm run tauri build
```

The build puts the app in `target/release/bundle/macos/Hey Go Go.app`.
It also puts an installer in `target/release/bundle/dmg/`.
Drag the app into Applications.

The app is not signed.
The first time, right-click the app and choose **Open**.

To run the app while you change code, use `npm run tauri dev` from the `ui` folder.

The database lives in `~/Library/Application Support/app.heygogo.family/hey-go-go.db`.

## Turn on AI recipe import

1. Create an API key in the Anthropic Console at console.anthropic.com.
2. Open **Settings → AI recipe import** in the app.
3. Paste the key and press **Save key**.

The app stores the key in the local database. It never shows the key again.
Without a key, link import still works for most recipe sites.

## Share data between devices (household server)

Run the server on a computer that stays on, such as a Mac mini or a small cloud machine.

```bash
cd ui && npm run build && cd ..
cargo run --release -p hgg-server -- --db ~/hey-go-go.db --port 8787
```

Then open **Settings → Sync between devices** on each device.
Enter the server address, for example `http://192.168.1.20:8787`.
Phones can also open that address in a browser.

The server has no sign-in. Only run it on a home network or behind a private network such as Tailscale.

## iOS and Android

The Tauri app already has a mobile entry point. To build the mobile apps:

```bash
cd ui
npx tauri ios init        # needs Xcode
npx tauri ios dev
npx tauri android init    # needs Android Studio and the NDK
npx tauri android dev
```

Each phone keeps its own database. Point phones at the household server to share one database.

## Roadmap

- Sync that merges changes from offline devices, using the `updated_at` times.
- An optional low-cost cloud host for the household server.
- Recipe photos from the phone camera.

## Development

```bash
cargo test -p hgg-core           # core tests
cd ui && npx tsc --noEmit        # type check
cargo run -p hgg-server          # API on http://localhost:8787
cd ui && npm run dev             # UI on http://localhost:1420 (calls the server above)
```
