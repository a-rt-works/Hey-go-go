"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useUser } from "@/lib/client/user-context";
import { api } from "@/lib/client/api";
import type { Exercise, Session } from "@/lib/types";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ChevronRight, Flame, TrendingUp } from "lucide-react";

export default function HistoryPage() {
  const { activeUser, loading } = useUser();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [catalog, setCatalog] = useState<Exercise[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!activeUser) return;
    setBusy(true);
    Promise.all([api.sessions(activeUser.id), api.catalog()])
      .then(([s, c]) => {
        setSessions(s);
        setCatalog(c);
      })
      .finally(() => setBusy(false));
  }, [activeUser]);

  const catalogById = useMemo(() => new Map(catalog.map((e) => [e.id, e])), [catalog]);

  const stats = useMemo(() => {
    const completed = sessions.filter((s) => s.completedAt);
    const totalSets = sessions.reduce(
      (acc, s) => acc + s.performed.reduce((a, p) => a + p.sets.length, 0),
      0
    );
    // Volume per exercise (number of sets) for a simple progression tracker.
    const perExercise = new Map<string, { sets: number; lastDate: string }>();
    for (const s of sessions) {
      for (const p of s.performed) {
        const entry = perExercise.get(p.exerciseId) ?? { sets: 0, lastDate: s.startedAt };
        entry.sets += p.sets.length;
        if (s.startedAt > entry.lastDate) entry.lastDate = s.startedAt;
        perExercise.set(p.exerciseId, entry);
      }
    }
    const top = Array.from(perExercise.entries())
      .sort((a, b) => b[1].sets - a[1].sets)
      .slice(0, 5);
    return { completed: completed.length, totalSets, top };
  }, [sessions]);

  if (loading) return <p className="text-[var(--muted-foreground)]">Loading…</p>;
  if (!activeUser)
    return (
      <p>
        <Link href="/" className="underline">
          Select a user
        </Link>{" "}
        first.
      </p>
    );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">History</h1>
        <p className="text-sm text-[var(--muted-foreground)]">
          Review past sessions and track trends.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Sessions completed</CardDescription>
            <CardTitle className="text-3xl">{stats.completed}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--muted-foreground)]">
            out of {sessions.length} started
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total sets logged</CardDescription>
            <CardTitle className="text-3xl">{stats.totalSets}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--muted-foreground)]">
            <Flame className="inline h-3 w-3" /> lifetime
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Most-performed</CardDescription>
            <CardTitle className="text-lg">
              {stats.top[0] ? catalogById.get(stats.top[0][0])?.name ?? stats.top[0][0] : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--muted-foreground)]">
            {stats.top[0] ? `${stats.top[0][1].sets} sets` : "No data yet"}
          </CardContent>
        </Card>
      </div>

      {stats.top.length > 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5" /> Top exercises
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {stats.top.map(([id, info]) => {
                const ex = catalogById.get(id);
                return (
                  <li key={id} className="flex items-center justify-between rounded border p-2">
                    <div>
                      <div className="font-medium">{ex?.name ?? id}</div>
                      <div className="text-xs text-[var(--muted-foreground)]">
                        last: {new Date(info.lastDate).toLocaleDateString()}
                      </div>
                    </div>
                    <Badge variant="secondary">{info.sets} sets</Badge>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Sessions</h2>
        {busy && <p className="text-[var(--muted-foreground)]">Loading…</p>}
        {!busy && sessions.length === 0 && (
          <p className="text-sm text-[var(--muted-foreground)]">No sessions yet.</p>
        )}
        <div className="grid gap-2">
          {sessions.map((s) => (
            <Link
              key={s.id}
              href={`/history/${s.id}`}
              className="flex items-center justify-between rounded-lg border p-3 hover:bg-[var(--accent)] transition-colors"
            >
              <div className="min-w-0">
                <div className="font-medium truncate">{s.workoutName}</div>
                <div className="text-xs text-[var(--muted-foreground)]">
                  {new Date(s.startedAt).toLocaleString()} · {s.performed.reduce((a, p) => a + p.sets.length, 0)} sets
                </div>
              </div>
              <div className="flex items-center gap-2">
                {!s.completedAt && <Badge variant="outline">incomplete</Badge>}
                <ChevronRight className="h-4 w-4 text-[var(--muted-foreground)]" />
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
