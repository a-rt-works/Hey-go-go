import { promises as fs } from "node:fs";
import path from "node:path";
import type { Exercise, Session, User, Workout } from "@/lib/types";

const DATA_DIR = path.join(process.cwd(), "data");
const STORE_DIR = path.join(DATA_DIR, "store");

async function ensureDir(p: string) {
  await fs.mkdir(p, { recursive: true });
}

async function readJSON<T>(file: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(file, "utf8");
    return JSON.parse(raw) as T;
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    if (e.code === "ENOENT") return fallback;
    throw err;
  }
}

async function writeJSON(file: string, data: unknown) {
  await ensureDir(path.dirname(file));
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
  await fs.rename(tmp, file);
}

export async function loadCatalog(): Promise<{ exercises: Exercise[] }> {
  const file = path.join(DATA_DIR, "catalog.json");
  const raw = await fs.readFile(file, "utf8");
  const parsed = JSON.parse(raw) as { exercises: Exercise[] };
  return { exercises: parsed.exercises };
}

export async function loadUsers(): Promise<User[]> {
  const file = path.join(DATA_DIR, "users.json");
  const raw = await fs.readFile(file, "utf8");
  const parsed = JSON.parse(raw) as { users: User[] };
  return parsed.users;
}

function userDir(userId: string) {
  return path.join(STORE_DIR, userId);
}

export async function loadWorkouts(userId: string): Promise<Workout[]> {
  const file = path.join(userDir(userId), "workouts.json");
  const data = await readJSON<{ workouts: Workout[] }>(file, { workouts: [] });
  return data.workouts;
}

export async function saveWorkouts(userId: string, workouts: Workout[]) {
  const file = path.join(userDir(userId), "workouts.json");
  await writeJSON(file, { workouts });
}

export async function getWorkout(userId: string, workoutId: string): Promise<Workout | undefined> {
  const workouts = await loadWorkouts(userId);
  return workouts.find((w) => w.id === workoutId);
}

export async function upsertWorkout(userId: string, workout: Workout) {
  const workouts = await loadWorkouts(userId);
  const idx = workouts.findIndex((w) => w.id === workout.id);
  if (idx === -1) workouts.unshift(workout);
  else workouts[idx] = workout;
  await saveWorkouts(userId, workouts);
}

export async function deleteWorkout(userId: string, workoutId: string) {
  const workouts = await loadWorkouts(userId);
  await saveWorkouts(
    userId,
    workouts.filter((w) => w.id !== workoutId)
  );
}

export async function loadSessions(userId: string): Promise<Session[]> {
  const file = path.join(userDir(userId), "sessions.json");
  const data = await readJSON<{ sessions: Session[] }>(file, { sessions: [] });
  return data.sessions;
}

export async function saveSessions(userId: string, sessions: Session[]) {
  const file = path.join(userDir(userId), "sessions.json");
  await writeJSON(file, { sessions });
}

export async function getSession(userId: string, sessionId: string): Promise<Session | undefined> {
  const sessions = await loadSessions(userId);
  return sessions.find((s) => s.id === sessionId);
}

export async function upsertSession(userId: string, session: Session) {
  const sessions = await loadSessions(userId);
  const idx = sessions.findIndex((s) => s.id === session.id);
  if (idx === -1) sessions.unshift(session);
  else sessions[idx] = session;
  await saveSessions(userId, sessions);
}
