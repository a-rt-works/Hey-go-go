"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useUser } from "@/lib/client/user-context";
import { api } from "@/lib/client/api";
import type { Exercise, PerformedSet, Session, Workout, WorkoutExercise } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { CountdownTimer } from "@/components/countdown-timer";
import { CheckCircle2, ChevronLeft, ChevronRight, Flag, Minus, Plus, SkipForward, Trophy, X } from "lucide-react";
import { cn } from "@/lib/utils";

type Phase = "ready" | "working" | "resting" | "done";

function isTime(we: WorkoutExercise, ex?: Exercise) {
  const t = we.setType ?? ex?.defaultSetType;
  return t === "time" || t === "time-each-side";
}

export default function SessionPage() {
  const { activeUser, loading } = useUser();
  const params = useParams<{ sessionId: string }>();
  const router = useRouter();

  const [session, setSession] = useState<Session | null>(null);
  const [workout, setWorkout] = useState<Workout | null>(null);
  const [catalog, setCatalog] = useState<Exercise[]>([]);
  const [exerciseIndex, setExerciseIndex] = useState(0);
  const [setIndex, setSetIndex] = useState(0); // 0-based set within current exercise
  const [phase, setPhase] = useState<Phase>("ready");
  const [repsInput, setRepsInput] = useState<number>(0);

  useEffect(() => {
    if (!activeUser || !params.sessionId) return;
    api.getSession(activeUser.id, params.sessionId).then(async (s) => {
      setSession(s);
      const [w, c] = await Promise.all([api.getWorkout(activeUser.id, s.workoutId), api.catalog()]);
      setWorkout(w);
      setCatalog(c);
    });
  }, [activeUser, params.sessionId]);

  const catalogById = useMemo(() => new Map(catalog.map((e) => [e.id, e])), [catalog]);

  const currentWE = workout?.exercises[exerciseIndex];
  const currentEx = currentWE ? catalogById.get(currentWE.exerciseId) : undefined;
  const timeBased = currentWE ? isTime(currentWE, currentEx) : false;

  // Initialize reps input when moving to a new rep-based set.
  useEffect(() => {
    if (!currentWE) return;
    if (!timeBased) setRepsInput(currentWE.reps ?? 10);
  }, [currentWE, setIndex, timeBased]);

  async function persistSession(updater: (prev: Session) => Session) {
    if (!session || !activeUser) return;
    const next = updater(session);
    setSession(next);
    await api.updateSession(activeUser.id, session.id, next);
  }

  async function logSet(partial: Omit<PerformedSet, "setIndex" | "completedAt">) {
    if (!currentWE) return;
    const performedSet: PerformedSet = {
      setIndex: setIndex + 1,
      completedAt: new Date().toISOString(),
      ...partial,
    };
    await persistSession((s) => ({
      ...s,
      performed: s.performed.map((pe) =>
        pe.workoutExerciseId === currentWE.id
          ? { ...pe, sets: [...pe.sets.filter((x) => x.setIndex !== performedSet.setIndex), performedSet] }
          : pe
      ),
    }));
  }

  async function completeCurrentSet(opts: { skipped?: boolean; reps?: number; durationSec?: number }) {
    if (!currentWE) return;
    await logSet({
      skipped: opts.skipped,
      reps: opts.reps,
      durationSec: opts.durationSec,
      load: currentWE.load,
    });
    const isLastSet = setIndex + 1 >= currentWE.sets;
    if (isLastSet) {
      // Move to next exercise (no rest after the last set)
      const isLastExercise = exerciseIndex + 1 >= (workout?.exercises.length ?? 0);
      if (isLastExercise) {
        await persistSession((s) => ({ ...s, completedAt: new Date().toISOString() }));
        setPhase("done");
      } else {
        setExerciseIndex((i) => i + 1);
        setSetIndex(0);
        setPhase("ready");
      }
    } else {
      setPhase(currentWE.restSec > 0 ? "resting" : "ready");
      setSetIndex((i) => i + 1);
    }
  }

  function skipRest() {
    setPhase("ready");
  }

  async function abortWorkout() {
    if (!confirm("End this workout now? Your progress so far will be saved.")) return;
    await persistSession((s) => ({ ...s, completedAt: new Date().toISOString() }));
    router.push("/history");
  }

  function goToExercise(i: number) {
    if (!workout) return;
    setExerciseIndex(Math.max(0, Math.min(i, workout.exercises.length - 1)));
    setSetIndex(0);
    setPhase("ready");
  }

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
  if (!session || !workout)
    return <p className="text-[var(--muted-foreground)]">Loading session…</p>;

  // Done screen.
  if (phase === "done" || session.completedAt) {
    const totalSets = session.performed.reduce((acc, p) => acc + p.sets.length, 0);
    return (
      <div className="flex flex-col items-center gap-6 py-12 text-center">
        <Trophy className="h-20 w-20 text-[var(--success)]" />
        <div>
          <h1 className="text-3xl font-bold">Workout complete!</h1>
          <p className="text-[var(--muted-foreground)] mt-1">Great work, {activeUser.name}. That's {totalSets} sets banked.</p>
        </div>
        <div className="flex gap-3">
          <Button asChild>
            <Link href={`/history/${session.id}`}>
              <Flag className="h-4 w-4" /> See summary
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/">Home</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (!currentWE || !currentEx) {
    return <p className="text-[var(--muted-foreground)]">Exercise not found.</p>;
  }

  const totalSets = workout.exercises.reduce((acc, we) => acc + we.sets, 0);
  const completedSets = session.performed.reduce((acc, p) => acc + p.sets.length, 0);
  const progressPct = totalSets ? Math.min(100, (completedSets / totalSets) * 100) : 0;

  const restSeconds = currentWE.restSec;
  const workSeconds = currentWE.durationSec ?? currentEx.defaultDurationSec ?? 30;

  return (
    <div className="space-y-5">
      {/* Top: workout progress */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-sm text-[var(--muted-foreground)]">{workout.name}</div>
            <div className="font-semibold truncate">
              Exercise {exerciseIndex + 1} / {workout.exercises.length}
            </div>
          </div>
          <Button size="sm" variant="ghost" onClick={abortWorkout}>
            <X className="h-4 w-4" /> End
          </Button>
        </div>
        <Progress value={progressPct} />
        <div className="text-xs text-[var(--muted-foreground)]">
          {completedSets} / {totalSets} sets completed
        </div>
      </div>

      {/* Rest phase */}
      {phase === "resting" && (
        <Card>
          <CardContent className="p-6">
            <CountdownTimer
              key={`rest-${exerciseIndex}-${setIndex}`}
              seconds={restSeconds}
              label="Rest"
              accent="rest"
              autoStart
              onComplete={() => setPhase("ready")}
              onEndEarly={() => setPhase("ready")}
            />
            <div className="mt-4 flex justify-center">
              <Button variant="ghost" onClick={skipRest}>
                <SkipForward className="h-4 w-4" /> Skip rest
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Working / ready phase */}
      {(phase === "ready" || phase === "working") && (
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <CardTitle className="text-2xl">{currentEx.name}</CardTitle>
                <CardDescription className="flex gap-2 flex-wrap mt-1">
                  <Badge variant="muted">{currentEx.equipment.replace("-", " ")}</Badge>
                  <Badge variant="outline">{currentEx.primary}</Badge>
                  {currentWE.load && <Badge variant="secondary">Load: {currentWE.load}</Badge>}
                </CardDescription>
              </div>
              <div className="text-right">
                <div className="text-xs uppercase tracking-wider text-[var(--muted-foreground)]">Set</div>
                <div className="text-2xl font-bold tabular-nums">
                  {setIndex + 1}
                  <span className="text-[var(--muted-foreground)] text-lg"> / {currentWE.sets}</span>
                </div>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            <p className="text-sm text-[var(--muted-foreground)]">{currentEx.description}</p>

            {timeBased ? (
              phase === "ready" ? (
                <div className="flex flex-col items-center gap-4">
                  <div className="text-center">
                    <div className="text-xs uppercase tracking-wider text-[var(--muted-foreground)]">Target</div>
                    <div className="text-5xl font-mono font-bold">{workSeconds}s</div>
                  </div>
                  <Button size="xl" className="w-full max-w-xs" onClick={() => setPhase("working")}>
                    Start set
                  </Button>
                </div>
              ) : (
                <CountdownTimer
                  key={`work-${exerciseIndex}-${setIndex}`}
                  seconds={workSeconds}
                  label="Working"
                  autoStart
                  onComplete={(elapsed) => completeCurrentSet({ durationSec: Math.round(elapsed) })}
                  onEndEarly={(elapsed) => completeCurrentSet({ durationSec: Math.round(elapsed) })}
                />
              )
            ) : (
              <div className="flex flex-col items-center gap-4">
                <div className="text-center">
                  <div className="text-xs uppercase tracking-wider text-[var(--muted-foreground)]">
                    Target reps
                  </div>
                  <div className="text-5xl font-mono font-bold">{currentWE.reps ?? "-"}</div>
                </div>
                <div className="flex items-center gap-4">
                  <Button size="xl" variant="outline" onClick={() => setRepsInput((r) => Math.max(0, r - 1))} aria-label="-1 rep">
                    <Minus className="h-6 w-6" />
                  </Button>
                  <div className="min-w-[120px] text-center">
                    <div className="text-xs uppercase tracking-wider text-[var(--muted-foreground)]">Actual</div>
                    <div className="text-6xl font-mono font-bold tabular-nums">{repsInput}</div>
                  </div>
                  <Button size="xl" variant="outline" onClick={() => setRepsInput((r) => r + 1)} aria-label="+1 rep">
                    <Plus className="h-6 w-6" />
                  </Button>
                </div>
                <Button
                  size="xl"
                  className="w-full max-w-xs"
                  onClick={() => completeCurrentSet({ reps: repsInput })}
                >
                  <CheckCircle2 className="h-5 w-5" /> Log set
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => completeCurrentSet({ skipped: true })}
                >
                  Skip set
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Exercise list footer for jumping around */}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={() => goToExercise(exerciseIndex - 1)} disabled={exerciseIndex === 0}>
          <ChevronLeft className="h-4 w-4" /> Previous exercise
        </Button>
        <Button
          variant="outline"
          onClick={() => goToExercise(exerciseIndex + 1)}
          disabled={exerciseIndex + 1 >= workout.exercises.length}
        >
          Next exercise <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      <details className="rounded-md border p-3">
        <summary className="cursor-pointer text-sm font-medium">All exercises in this workout</summary>
        <ol className="mt-2 space-y-1 text-sm">
          {workout.exercises.map((we, i) => {
            const ex = catalogById.get(we.exerciseId);
            const done = session.performed[i]?.sets.length ?? 0;
            return (
              <li
                key={we.id}
                className={cn(
                  "flex items-center justify-between gap-2 rounded px-2 py-1",
                  i === exerciseIndex && "bg-[var(--accent)]"
                )}
              >
                <button className="text-left flex-1" onClick={() => goToExercise(i)}>
                  <span className="font-medium">
                    {i + 1}. {ex?.name}
                  </span>
                </button>
                <span className="text-xs text-[var(--muted-foreground)]">
                  {done} / {we.sets}
                </span>
              </li>
            );
          })}
        </ol>
      </details>
    </div>
  );
}
