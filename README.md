# Hey Go Go

A local, two-person fitness workout app. Schedule workouts, track sets live during the workout, and see your progress over time. Built with Next.js 15 (App Router), React 19, Tailwind CSS v4, and shadcn-style components.

## Features

- Two statically defined users (Alex and Sam) - no login.
- Curated exercise catalog (~55 exercises) focused on:
  - Bodyweight
  - Kettlebell
  - Functional trainer / cable machine
- Exercises biased toward options that are well-tolerated by healthy adults in their early 40s (joint-friendly defaults, sensible rep/time prescriptions, and notes on regressions where relevant).
- Workout builder: drag-free ordering, default reps/time/rest pulled from the catalog, optional scheduling date, per-exercise load notes.
- In-workout runner that is thumb-friendly on a touch screen:
  - Big "Start set" buttons and `+`/`-` rep steppers.
  - Engaging radial countdown for time-based sets (with a pulsing ring and red urgency flash in the last 5 seconds).
  - Auto-advancing rest timer between sets.
  - Skip, pause, and reset controls.
- History view with lifetime sets, top exercises, and per-session breakdowns.
- Data stored on the local filesystem (no database, no cloud):
  - `data/catalog.json` - read-only exercise catalog.
  - `data/users.json` - static user list.
  - `data/store/<userId>/workouts.json` - saved workout plans.
  - `data/store/<userId>/sessions.json` - completed and in-progress sessions.

## Getting started

```bash
npm install
npm run dev
# open http://localhost:3000
```

To run the built app:

```bash
npm run build
npm start
```

## Notes on the catalog

The catalog is hand-curated rather than scraped. Scraping exercise databases at runtime is brittle (layouts change, many sites forbid it, and rate limiting can break the app), and most public "early 40s" guidance comes from a small set of well-known sources anyway. The included exercises and their defaults are drawn from widely published strength-training guidance (ACE, NSCA, ACSM, StrongFirst) with dosing that matches what coaches typically prescribe for intermediate adults.

This is not medical or training advice. If you are new to training, coming back from injury, or have a medical condition, consult a qualified professional before starting.

## Routes

- `/` - user select / dashboard
- `/workouts` - list of saved workouts
- `/workouts/new` - create a workout
- `/workouts/[id]` - edit a workout
- `/workouts/[id]/start` - start a new session from a workout
- `/session/[sessionId]` - live workout runner
- `/history` - stats and session list
- `/history/[sessionId]` - per-session summary
- `/exercises` - browse the catalog

## Stack

- Next.js 15 App Router with server route handlers for filesystem I/O
- React 19
- Tailwind CSS 4 (CSS-first `@theme` config)
- Radix primitives + shadcn-style components (button, card, dialog, progress, etc.)
- lucide-react icons
