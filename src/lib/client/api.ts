import type { Exercise, Session, User, Workout } from "@/lib/types";

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`HTTP ${res.status}: ${text}`);
  }
  return (await res.json()) as T;
}

export const api = {
  async users(): Promise<User[]> {
    const res = await fetch("/api/users", { cache: "no-store" });
    const data = await json<{ users: User[] }>(res);
    return data.users;
  },
  async catalog(): Promise<Exercise[]> {
    const res = await fetch("/api/catalog", { cache: "no-store" });
    const data = await json<{ exercises: Exercise[] }>(res);
    return data.exercises;
  },
  async workouts(userId: string): Promise<Workout[]> {
    const res = await fetch(`/api/users/${userId}/workouts`, { cache: "no-store" });
    const data = await json<{ workouts: Workout[] }>(res);
    return data.workouts;
  },
  async getWorkout(userId: string, workoutId: string): Promise<Workout> {
    const res = await fetch(`/api/users/${userId}/workouts/${workoutId}`, { cache: "no-store" });
    const data = await json<{ workout: Workout }>(res);
    return data.workout;
  },
  async createWorkout(userId: string, workout: Partial<Workout>): Promise<Workout> {
    const res = await fetch(`/api/users/${userId}/workouts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(workout),
    });
    const data = await json<{ workout: Workout }>(res);
    return data.workout;
  },
  async updateWorkout(userId: string, workoutId: string, workout: Partial<Workout>): Promise<Workout> {
    const res = await fetch(`/api/users/${userId}/workouts/${workoutId}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(workout),
    });
    const data = await json<{ workout: Workout }>(res);
    return data.workout;
  },
  async deleteWorkout(userId: string, workoutId: string): Promise<void> {
    await fetch(`/api/users/${userId}/workouts/${workoutId}`, { method: "DELETE" });
  },
  async sessions(userId: string): Promise<Session[]> {
    const res = await fetch(`/api/users/${userId}/sessions`, { cache: "no-store" });
    const data = await json<{ sessions: Session[] }>(res);
    return data.sessions;
  },
  async getSession(userId: string, sessionId: string): Promise<Session> {
    const res = await fetch(`/api/users/${userId}/sessions/${sessionId}`, { cache: "no-store" });
    const data = await json<{ session: Session }>(res);
    return data.session;
  },
  async startSession(userId: string, workoutId: string): Promise<Session> {
    const res = await fetch(`/api/users/${userId}/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workoutId }),
    });
    const data = await json<{ session: Session }>(res);
    return data.session;
  },
  async updateSession(userId: string, sessionId: string, patch: Partial<Session>): Promise<Session> {
    const res = await fetch(`/api/users/${userId}/sessions/${sessionId}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await json<{ session: Session }>(res);
    return data.session;
  },
};
