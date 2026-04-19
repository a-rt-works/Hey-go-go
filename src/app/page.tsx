"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useUser } from "@/lib/client/user-context";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/api";
import type { Session, Workout } from "@/lib/types";
import { CalendarClock, ChevronRight, Play, Plus } from "lucide-react";

export default function Home() {
  const { users, activeUser, setActiveUser, loading } = useUser();
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!activeUser) return;
    let cancelled = false;
    setBusy(true);
    Promise.all([api.workouts(activeUser.id), api.sessions(activeUser.id)])
      .then(([w, s]) => {
        if (!cancelled) {
          setWorkouts(w);
          setSessions(s);
        }
      })
      .finally(() => !cancelled && setBusy(false));
    return () => {
      cancelled = true;
    };
  }, [activeUser]);

  if (loading) return <p className="text-[var(--muted-foreground)]">Loading…</p>;

  if (!activeUser) {
    return (
      <div className="mx-auto max-w-xl space-y-6">
        <div className="space-y-2 text-center">
          <h1 className="text-3xl font-bold">Who's working out?</h1>
          <p className="text-[var(--muted-foreground)]">
            Pick your profile to continue. Two people share this app.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {users.map((u) => (
            <button
              key={u.id}
              onClick={() => setActiveUser(u)}
              className="group flex flex-col items-center gap-3 rounded-2xl border bg-[var(--card)] p-6 shadow-sm transition-all hover:shadow-md hover:-translate-y-0.5 active:translate-y-0"
            >
              <div
                className="flex h-20 w-20 items-center justify-center rounded-full text-3xl"
                style={{ backgroundColor: u.color, color: "white" }}
              >
                {u.avatar ?? u.name.charAt(0)}
              </div>
              <div className="text-lg font-semibold">{u.name}</div>
              <div className="text-xs text-[var(--muted-foreground)] group-hover:text-[var(--foreground)]">
                Tap to continue
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const scheduled = workouts.filter((w) => w.scheduledFor).sort((a, b) => (a.scheduledFor! > b.scheduledFor! ? 1 : -1));
  const recent = sessions.slice(0, 3);

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold">Hey {activeUser.name}, ready to move?</h1>
        <p className="text-[var(--muted-foreground)]">
          Start a scheduled workout, pick one from your list, or build a new one.
        </p>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="h-5 w-5" /> Upcoming
            </CardTitle>
            <CardDescription>Workouts you have scheduled.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {busy && <p className="text-sm text-[var(--muted-foreground)]">Loading…</p>}
            {!busy && scheduled.length === 0 && (
              <p className="text-sm text-[var(--muted-foreground)]">Nothing on the calendar yet.</p>
            )}
            {scheduled.slice(0, 4).map((w) => (
              <Link
                key={w.id}
                href={`/workouts/${w.id}`}
                className="group flex items-center justify-between rounded-lg border p-3 hover:bg-[var(--accent)] transition-colors"
              >
                <div>
                  <div className="font-medium">{w.name}</div>
                  <div className="text-xs text-[var(--muted-foreground)]">
                    {new Date(w.scheduledFor + "T00:00:00").toLocaleDateString(undefined, {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                    })}
                    · {w.exercises.length} exercises
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-[var(--muted-foreground)] group-hover:text-[var(--foreground)]" />
              </Link>
            ))}
          </CardContent>
          <CardFooter>
            <Button variant="outline" asChild className="w-full">
              <Link href="/workouts">
                <Plus className="h-4 w-4" /> Plan or edit workouts
              </Link>
            </Button>
          </CardFooter>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Play className="h-5 w-5" /> Quick start
            </CardTitle>
            <CardDescription>Jump into one of your workouts now.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {workouts.length === 0 && !busy && (
              <p className="text-sm text-[var(--muted-foreground)]">
                No workouts yet - head to Workouts to create one.
              </p>
            )}
            {workouts.slice(0, 4).map((w) => (
              <div key={w.id} className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <div className="font-medium">{w.name}</div>
                  <div className="text-xs text-[var(--muted-foreground)]">
                    {w.exercises.length} exercises
                  </div>
                </div>
                <Button size="sm" asChild>
                  <Link href={`/workouts/${w.id}/start`}>
                    <Play className="h-4 w-4" /> Start
                  </Link>
                </Button>
              </div>
            ))}
          </CardContent>
          <CardFooter>
            <Button asChild className="w-full">
              <Link href="/workouts/new">
                <Plus className="h-4 w-4" /> New workout
              </Link>
            </Button>
          </CardFooter>
        </Card>
      </section>

      {recent.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xl font-semibold">Recent sessions</h2>
          <div className="grid gap-2">
            {recent.map((s) => (
              <Link
                key={s.id}
                href={`/history/${s.id}`}
                className="flex items-center justify-between rounded-lg border p-3 hover:bg-[var(--accent)] transition-colors"
              >
                <div>
                  <div className="font-medium">{s.workoutName}</div>
                  <div className="text-xs text-[var(--muted-foreground)]">
                    {new Date(s.startedAt).toLocaleString()}
                    {s.completedAt ? " · completed" : " · in progress"}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-[var(--muted-foreground)]" />
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
