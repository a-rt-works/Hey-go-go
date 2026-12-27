# Our Homes

A family app for food, meal plans, training and the home.
It covers kettlebells, cycling and Pilates.
It also covers chores with reward points, home maintenance, and appliance receipts and warranties.
It is built in Rust with a SQLite database, and it runs as a macOS app.
The code is ready for iOS and Android.

Your data stays on your own devices. There are no accounts and no tracking.

The app was called Hey Go Go before. Its new home is [our.homes](https://our.homes). The database, the app identifier and the code names keep the old name, so existing data stays in place.

![Today](docs/screenshots/01-today.png)

## Features

- **Family calendar**: One month view for meals, training, home tasks, warranty dates and paper dates.

### Food
- **Recipes**: The app comes with 16 family recipes. You can scale servings, tick off ingredients and use a full-screen cook mode.
- **Import from a link**: Paste a recipe URL. The app reads the recipe data that most recipe sites publish.
- **AI import with Claude**: Claude tidies up imported recipes and estimates nutrition. It can also read pasted text. You choose how the app reaches Claude:
  - **Claude Code on this Mac**: The app runs the `claude` command in the background and uses your Claude sign-in. You need no API key. If a site blocks the download, Claude Code reads the page itself.
  - **Anthropic API key**: Paste a key from the Anthropic Console.
- **Meal planner**: Plan breakfast, lunch, dinner and snacks for each day of the week. Click a planned meal to open its recipe. From there you can change the meal for that slot.
- **Unit conversion**: Imported recipes can convert to your units: grams, millilitres and °C, or pounds, ounces and cups. Oven temperatures and pan sizes in the steps convert too. You can also convert any saved recipe from its menu.
- **Cook mode**: A full-screen mode shows one step at a time, with the ingredients to tick off on the left. It can read each step aloud.
- **Shopping list**: The app builds the list from the meal plan, merges amounts and groups items by store section.
- **Pantry**: List the food you have at home. The shopping list leaves those items out. You can move ticked shopping items to the pantry.
- **Food log**: Log a planned meal, a recipe or a quick entry. Track calories, protein, carbs, fat and body weight for each person.

### Training
- **Kettlebells**: 13 built-in workouts for adults and kids, from strength to swing conditioning and mobility.
- **Cycling**: 13 built-in workouts:
  - HIIT: 30/30s, Tabata sprints and VO2 max intervals
  - Threshold and sweet spot efforts
  - Endurance, tempo and long distance rides
  - Hill repeats and cadence drills
  - Recovery spins, a family bike ride and a rest day
- **Pilates**: A Pilates session you can schedule and log. Set the minutes to match your class.
- **Plan builder**: The app builds a plan of up to 8 weeks for each person. You choose kettlebells, cycling or both, plus experience level and days per week. You can also add rest days.
- **Workout timer**: A full-screen timer with large text you can read from across the room. It handles sets, rest, EMOM, AMRAP and intervals. It tells each person which kettlebell weight to use. You can end a workout early and still save the sets you finished.
- **Spoken cues**: The workout timer announces each exercise, the bell weight, rest and the last seconds. You choose the voice and speed in Settings.
- **Progress**: Streaks, workouts per week, swing counts, plan completion, nutrition and weight charts.
- **Your own workouts**: Edit any workout, or create your own for any sport.

### Home
- **Chores and rewards**: Children earn points for chores and spend the points on rewards that you choose.
  - A chore repeats every day, once a week, or any time.
  - A chore is for every child, every adult, everyone, or the people you name. A chore with 0 points works as a plain shared task.
  - A chore can take turns. One person has it each week, and the turn moves every Monday.
  - A chore can ask for a photo as proof. The app deletes the photo when an adult approves.
  - A chore that a child ticks off waits for an adult to approve it. You can turn this rule off.
  - Adults give bonus points or take points away. Children can also earn points for each finished workout.
  - The history lists every point earned and spent.
  - **Allowance**: Set what one point is worth in money. An adult pays out points, and the history records the amount.
  - **Savings goals**: Each person can save points for one goal. The card shows the progress.
  - **Streaks and badges**: The card shows days in a row with a chore done, and badges for milestones.
  - **Parent PIN**: With a PIN, only a person who knows it can approve chores, give points, pay out or change the rules. The app checks the PIN in the core, not only on the screen.
- **Home maintenance**: Reminders for jobs such as changing the water filter or cleaning the gutters.
  - A task repeats every few days, weeks, months or years, or happens once.
  - When you mark a task as done, the next date counts from that day.
  - You can record who did the work, the cost and notes.
  - A list of common tasks gets you started. A seasonal checklist suggests jobs for the current season, north or south of the equator.
  - **Costs**: A report shows what you spent each year, by category and by job.
  - **Providers**: Keep your plumber, electrician and shops in one list. Link a provider to a task or an appliance, then call or email with one tap.
- **Appliances and warranties**: A catalog of your appliances, with brand, model, serial number, purchase date, price and warranty end date.
  - Attach photos or PDFs of receipts, warranties and manuals. On a phone, you can take a photo.
  - The app stores the files in its database, so the backup includes them. The limit is 12 MB for each file.
  - Each appliance records its fuel: electric, gas, oil or wood.
  - For an old appliance, the app shows a replacement plan. For gas and oil appliances, the plan names an electric option.
  - You can link maintenance tasks to an appliance. The app suggests tasks for each type of appliance.
  - **Read a receipt with Claude**: Choose a photo or PDF. Claude fills in the brand, model, shop, price, purchase date and warranty. This sends the file to Claude, and only when you tap the button.
  - **Safety recalls**: One tap checks the brand against the US Consumer Product Safety Commission list. The check sends only the brand name.
  - **Replacement plan**: A budget by year, a rough yearly running cost for gas against electric, and links to official grant and rebate pages for ten countries.
  - **Ask for a quote**: The app writes a request with the details you tick. You copy it or open it in your email app. The app sends nothing itself.
  - **Inventory report**: A list by room with serial numbers and prices, for your insurance company. You can print it or save it as a PDF.
- **Energy and utilities**: Enter your country and energy prices. Record meter readings and bills for electricity, gas and water, and see each one by month.
- **Household papers**: Keep insurance policies, inspection reports, paint colours and other papers, with or without a file. The app reminds you 30 days before a paper ends.
- **Solar and file import**: Record what your solar panels made, and see it next to the electricity you bought. Import a CSV file from your energy company. The app adds the rows up by month.
- **Bills and subscriptions**: Enter each bill with its amount and due date. Mark a bill as paid, and the app moves it to its next date. The app shows what everything costs in a year.
- **Home projects**: Record each renovation with its cost, its provider and its photos.
- **Bin days**: Enter one collection day for each bin. The app reminds you the evening before.
- **Cars and pets**: Keep the insurance, inspection, service and tyre dates for each vehicle. Keep vet visits, vaccines and medicine for each pet.
- **Sponsored suggestions**: Vendors can pay to suggest a replacement appliance or an installer. Each suggestion carries the mark "Ad". See [Sponsored suggestions](#sponsored-suggestions).

### Family
- **To-do list**: One shared list. Give a to-do to one person, and add a date to get a reminder.
- **Dates**: Birthdays, school dates and appointments. A birthday repeats every year.
- **Calendar export**: Save the family calendar as a file for Apple Calendar, Google Calendar or Outlook. The household server also offers the calendar as a link that stays up to date.
- **Emergency sheet**: Where the water valve, the gas valve and the fuse box are, and who to call. Print it.
- **Sitter sheet**: Phone numbers, allergies, bedtimes and house rules for one evening. Print it.
- **Extra jobs**: One-time jobs for extra points. The first child to take a job has it.
- **Reading log**: Record reading time. Children earn points for each 10 minutes.

### Pantry
- Add a use-by date to food. The app shows what to use soon, and it warns you two days before.
- Read a barcode with the camera, or type its number. The app asks Open Food Facts, a public product list, for the name. It sends the barcode number and nothing else.
- Ask Claude what you can cook from the pantry. The app sends the food names and your recipe titles.

### Reminders
The app sends system notifications from your plan and your home tasks. You choose which ones and when:
- Today's training, for each person with a planned workout
- When to start cooking dinner, based on the recipe's prep and cook time
- A defrost reminder the night before a recipe with meat or fish
- A reminder to log meals in the evening
- A reminder to plan next week's meals
- A weekend nudge when a weekly streak is at risk
- "Rest is over" during a workout, when the app is in the background
- A home maintenance task on the day it is due, then once a week while it is late
- A warranty that ends in 30 days
- Daily chores that a child has not done yet
- A bill, three days before it is due and on the day
- Family dates, to-dos, car dates and pet dates
- Bin day, the evening before
- Food in the pantry that reaches its use-by date in two days

On a Mac, the app must be open, even in the background, to send reminders.

### Household
- Each family member has their own avatar, nutrition targets and kettlebell weights. The app is built for two adults and two kids.
- Export and restore a JSON backup.
- Optional household server to share one database between devices.
- Optional cloud sync with no computer at home. See [`cloud/README.md`](cloud/README.md).
- Add a new device with a QR code.
- The household settings sync between devices, and the app stores the parent PIN in a scrambled form.

## Screens

| | |
|---|---|
| ![Recipes](docs/screenshots/02-recipes.png) | ![Recipe](docs/screenshots/03-recipe-detail.png) |
| ![Import](docs/screenshots/04-import.png) | ![Meal plan](docs/screenshots/05-meal-plan.png) |
| ![Shopping list](docs/screenshots/06-shopping.png) | ![Food log](docs/screenshots/11-food-log.png) |
| ![Training](docs/screenshots/07-training.png) | ![Workout](docs/screenshots/09-workout-detail.png) |
| ![Workout timer](docs/screenshots/14-runner-set.png) | ![Rest timer](docs/screenshots/15-runner-rest.png) |
| ![Progress](docs/screenshots/10-progress.png) | ![Dark mode](docs/screenshots/16-today-dark.png) |

The home screens:

| | |
|---|---|
| ![Chores](docs/screenshots/21-chores.png) | ![Rewards](docs/screenshots/22-rewards.png) |
| ![Home maintenance](docs/screenshots/23-maintenance.png) | ![Appliances](docs/screenshots/24-appliances.png) |
| ![Appliance](docs/screenshots/25-appliance-detail.png) | ![Replacement plan](docs/screenshots/29-replacement-plan.png) |
| ![Maintenance costs](docs/screenshots/28-costs.png) | ![Energy and utilities](docs/screenshots/30-energy.png) |
| ![Household papers](docs/screenshots/31-papers.png) | ![Pantry](docs/screenshots/32-pantry.png) |
| ![Bills](docs/screenshots/33-bills.png) | ![To-do list](docs/screenshots/34-todos.png) |
| ![Dates](docs/screenshots/35-dates.png) | ![Emergency sheet](docs/screenshots/36-emergency-sheet.png) |
| ![Cars](docs/screenshots/37-cars.png) | ![Pets](docs/screenshots/38-pets.png) |
| ![Home projects](docs/screenshots/39-projects.png) | ![Extra jobs and reading](docs/screenshots/40-jobs-reading.png) |
| ![Pantry dates](docs/screenshots/41-pantry-dates.png) | ![Sponsored suggestions](docs/screenshots/42-sponsored.png) |
| ![Solar](docs/screenshots/43-solar.png) | ![Add a device](docs/screenshots/44-pairing.png) |
| ![Family calendar](docs/screenshots/27-calendar.png) | |

On a phone:

| | | | |
|---|---|---|---|
| ![Phone today](docs/screenshots/17-phone-today.png) | ![Phone meal plan](docs/screenshots/18-phone-plan.png) | ![Phone recipe](docs/screenshots/19-phone-recipe.png) | ![Phone training](docs/screenshots/20-phone-training.png) |

The screenshots use a made-up demo family. All 25 screens are in [docs/screenshots](docs/screenshots).

## How it is built

```
crates/core     hgg-core: SQLite database, app logic, recipe import, plan builder
crates/server   hgg-server: optional household server (HTTP) that shares one database
src-tauri       hey-go-go: the Tauri 2 app for macOS, iOS and Android
ui              React + TypeScript + Mantine user interface
```

- The user interface calls one function: `api(cmd, args)`.
- In the app, Tauri passes that call straight to `hgg-core`.
- When a household server is set, the user interface sends the same call over HTTP to `POST /api/<cmd>`.
- Every table uses UUID ids and an `updated_at` time. This prepares the data for sync between devices.

## Install on macOS

You need Rust and Node.js.

```bash
# 1. Install the tools (once)
xcode-select --install
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
brew install node

# 2. Get the code
git clone https://github.com/a-rt-works/Hey-go-go.git
cd Hey-go-go

# 3. Build the app
cd ui
npm install
npm run tauri build -- --bundles app
```

The build puts the app in `target/release/bundle/macos/Our Homes.app`.
Drag it into your Applications folder.
To also build a disk image installer, leave out `-- --bundles app`.

The app is not signed.
The first time you open it, right-click the app and choose **Open**.

To work on the app with live reload, run `npm run tauri dev` from the `ui` folder.

The database lives in `~/Library/Application Support/app.heygogo.family/hey-go-go.db`.

## Set up AI recipe import

Open **Settings → AI recipe import** and choose one option.

**Claude Code on this Mac (no API key)**
1. Install Claude Code.
2. Run `claude` once in Terminal and sign in.
3. In the app, choose **Claude Code on this Mac**. The app finds the `claude` command by itself.
4. Optional: set the model to `sonnet` for faster imports.

**Anthropic API key**
1. Create an API key in the Anthropic Console at console.anthropic.com.
2. In the app, choose **Anthropic API key**, paste the key and press **Save key**.

The app stores the key in the local database and never shows it again.
Without either option, link import still works for most recipe sites.

## Share data between devices (household server)

Run the server on a computer that stays on, such as a Mac mini or a small cloud machine.

```bash
cd ui && npm run build && cd ..
cargo run --release -p hgg-server -- --db ~/hey-go-go.db --port 8787 --password "choose your own words"
```

Then open **Settings → Sync between devices** on each device.
Enter the server address, for example `http://192.168.1.20:8787`, and the password.
Phones can also open that address in a browser.

Each device chooses one of two ways to use the server:

- **Use the server's data directly.** Every change goes straight to the server. The device needs the network to work.
- **Keep a copy on this device and sync.** The device works with no network. It exchanges changes with the server when it can. When two devices change the same thing, the later change wins.

You can also set the password with the `HGG_PASSWORD` environment variable.
The password travels as plain text over `http`. Run the server on your home network, on a private network such as Tailscale, or behind `https`.
Without a password, anyone on the network can read your data.

**Add a device with a QR code.** On a device that already uses the server, open **Settings → Sync between devices → Add another device**. On the new device, choose **Join a household** and read the code. The code holds the server address and the password.

**What syncs.** All lists sync. The household settings sync too: the name, the units, the reminder times, the reward rules, the energy prices and the parent PIN. The Claude API key, the voice and the server address stay on each device.

**No computer at home.** The [`cloud`](cloud/README.md) folder holds a small sync server for a free Cloudflare account. Each family runs it in its own account. I tested its sync rules on a local computer, and not on Cloudflare itself.

**Calendar link.** The server offers the family calendar at `/calendar.ics`. With a password, add `?key=your password` to the address.

## Sponsored suggestions

The app can show paid suggestions from vendors in the replacement plan and in the quote request. The design keeps household data private:

1. The app downloads one public list of offers. Every household gets the same list.
2. The device matches the list against its own appliances: by type, fuel, age and country.
3. Each suggestion carries the mark "Ad".
4. A tap on a suggestion can report the offer's id, so a vendor can count taps. The report holds nothing else.

The household enters the address of the list in **Settings → Sponsored suggestions**, and can turn the feature off there. With no address, the app shows no suggestions.

[`docs/offers.example.json`](docs/offers.example.json) shows the format. The household server can hand out a list and count taps:

```bash
cargo run --release -p hgg-server -- --db ~/hey-go-go.db --offers offers.json
# The list:        GET  /offers.json
# One tap:         POST /offers/tap   {"id": "offer id"}
# Totals by offer: GET  /offers/taps
```

## iOS (iPhone Simulator)

You need Xcode with the iOS platform, plus CocoaPods.

```bash
brew install cocoapods
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
rustup target add aarch64-apple-ios aarch64-apple-ios-sim

cd ui
npm run tauri ios init                                   # creates src-tauri/gen/apple (not committed)
npm run tauri ios build -- --target aarch64-sim --debug  # builds for the simulator
```

Install and open the app in a simulator:

```bash
open -a Simulator
xcrun simctl install booted "src-tauri/gen/apple/build/arm64-sim/Our Homes.app"
xcrun simctl launch booted app.heygogo.family
```

To run on a real iPhone, add your Apple developer team ID as `bundle > iOS > developmentTeam` in `src-tauri/tauri.conf.json`, then run `npm run tauri ios dev`.

On a phone, the system schedules the next 7 days of reminders, so they arrive even when the app is closed.
Each phone keeps its own database. To share one database, point the phones at the household server.

## Android

```bash
cd ui
npx tauri android init    # needs Android Studio and the NDK
npx tauri android dev
```

## Roadmap

- Apple Health and Android Health Connect: read weight and workouts, and write finished workouts and meals.
- Recipe photos from the phone camera.
- A public offer list and a way for vendors to buy a place on it.
- A new icon and a website at our.homes.

## Development

```bash
cargo test -p hgg-core                                  # core tests
cargo test -p hgg-core -- --ignored claude_code         # live test with the claude command
cd ui && npx tsc --noEmit                               # type check
cargo run -p hgg-server                                 # API on http://localhost:8787
cd ui && npm run dev                                    # web UI on http://localhost:1420
```

## License

MIT. See [LICENSE](LICENSE).
