"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useUser } from "@/lib/client/user-context";
import { api } from "@/lib/client/api";
import type { Exercise, Session } from "@/lib/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Play } from "lucide-react";
import { formatSeconds } from "@/lib/utils";

export default function SessionDetailPage() {
  const { activeUser, loading } = useUser();
  const params = useParams<{ sessionId: string }>();
  const [session, setSession] = useState<Session | null>(null);
  const [catalog, setCatalog] = useState<Exercise[]>([]);

  useEffect(() => {
    if (!activeUser || !params.sessionId) return;
    Promise.all([
      api.getSession(activeUser.id, params.sessionId),
      api.catalog(),
    ]).then(([s, c]) => {
      setSession(s);
      setCatalog(c);
    });
  }, [activeUser, params.sessionId]);

  const catalogById = useMemo(() => new Map(catalog.map((e) => [e.id, e])), [catalog]);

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
  if (!session) return <p className="text-[var(--muted-foreground)]">Loading session…</p>;

  const totalSets = session.performed.reduce((a, p) => a + p.sets.length, 0);
  const durationMinutes = session.completedAt
    ? Math.max(1, Math.round((new Date(session.completedAt).getTime() - new Date(session.startedAt).getTime()) / 60000))
    : null;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Button size="icon" variant="ghost" asChild>
          <Link href="/history" aria-label="Back">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold truncate">{session.workoutName}</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            {new Date(session.startedAt).toLocaleString()}
            {durationMinutes ? ` · ${durationMinutes} min` : ""}
            {session.completedAt ? " · completed" : " · in progress"}
          </p>
        </div>
        {!session.completedAt && (
          <Button asChild size="sm" className="ml-auto">
            <Link href={`/session/${session.id}`}>
              <Play className="h-4 w-4" /> Resume
            </Link>
          </Button>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-3xl">{totalSets}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--muted-foreground)]">sets logged</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-3xl">{session.performed.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--muted-foreground)]">exercises</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-3xl">{durationMinutes ?? "—"}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--muted-foreground)]">minutes</CardContent>
        </Card>
      </div>

      <div className="space-y-3">
        {session.performed.map((pe) => {
          const ex = catalogById.get(pe.exerciseId);
          return (
            <Card key={pe.workoutExerciseId}>
              <CardHeader>
                <div className="flex items-center gap-2 flex-wrap">
                  <CardTitle>{ex?.name ?? pe.exerciseId}</CardTitle>
                  {ex && <Badge variant="muted">{ex.equipment.replace("-", " ")}</Badge>}
                </div>
              </CardHeader>
              <CardContent>
                {pe.sets.length === 0 ? (
                  <p className="text-sm text-[var(--muted-foreground)]">No sets completed.</p>
                ) : (
                  <ol className="space-y-1 text-sm">
                    {pe.sets
                      .slice()
                      .sort((a, b) => a.setIndex - b.setIndex)
                      .map((s) => (
                        <li key={s.setIndex} className="flex items-center justify-between rounded border px-2 py-1">
                          <span className="font-medium">Set {s.setIndex}</span>
                          <span className="text-[var(--muted-foreground)]">
                            {s.skipped
                              ? "skipped"
                              : s.durationSec != null
                                ? `${formatSeconds(s.durationSec)}`
                                : `${s.reps ?? 0} reps`}
                            {s.load ? ` · ${s.load}` : ""}
                          </span>
                        </li>
                      ))}
                  </ol>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
