"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useUser } from "@/lib/client/user-context";
import { api } from "@/lib/client/api";
import type { Workout } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Pencil, Play, Plus, Trash2 } from "lucide-react";

export default function WorkoutsPage() {
  const { activeUser, loading } = useUser();
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!activeUser) return;
    setBusy(true);
    api.workouts(activeUser.id).then(setWorkouts).finally(() => setBusy(false));
  }, [activeUser]);

  async function remove(id: string) {
    if (!activeUser) return;
    if (!confirm("Delete this workout?")) return;
    await api.deleteWorkout(activeUser.id, id);
    setWorkouts((ws) => ws.filter((w) => w.id !== id));
  }

  if (loading) return <p className="text-[var(--muted-foreground)]">Loading…</p>;
  if (!activeUser)
    return (
      <p>
        <Link href="/" className="underline">
          Pick a user
        </Link>{" "}
        to see workouts.
      </p>
    );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Workouts</h1>
          <p className="text-sm text-[var(--muted-foreground)]">Plan, edit, or launch a workout.</p>
        </div>
        <Button asChild size="lg">
          <Link href="/workouts/new">
            <Plus className="h-4 w-4" /> New
          </Link>
        </Button>
      </div>

      {busy && <p className="text-[var(--muted-foreground)]">Loading…</p>}

      {!busy && workouts.length === 0 && (
        <Card>
          <CardHeader>
            <CardTitle>No workouts yet</CardTitle>
            <CardDescription>Create your first workout to get rolling.</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button asChild className="w-full">
              <Link href="/workouts/new">
                <Plus className="h-4 w-4" /> Create workout
              </Link>
            </Button>
          </CardFooter>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {workouts.map((w) => (
          <Card key={w.id}>
            <CardHeader>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <CardTitle>{w.name}</CardTitle>
                  {w.description && <CardDescription className="mt-1">{w.description}</CardDescription>}
                </div>
                {w.scheduledFor && (
                  <Badge variant="secondary">
                    {new Date(w.scheduledFor + "T00:00:00").toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                    })}
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent className="text-sm text-[var(--muted-foreground)]">
              {w.exercises.length} exercises · updated {new Date(w.updatedAt).toLocaleDateString()}
            </CardContent>
            <CardFooter className="gap-2">
              <Button asChild className="flex-1">
                <Link href={`/workouts/${w.id}/start`}>
                  <Play className="h-4 w-4" /> Start
                </Link>
              </Button>
              <Button variant="outline" asChild>
                <Link href={`/workouts/${w.id}`}>
                  <Pencil className="h-4 w-4" />
                </Link>
              </Button>
              <Button variant="ghost" onClick={() => remove(w.id)}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </CardFooter>
          </Card>
        ))}
      </div>
    </div>
  );
}
