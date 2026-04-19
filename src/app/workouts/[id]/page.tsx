"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useUser } from "@/lib/client/user-context";
import { api } from "@/lib/client/api";
import type { Workout } from "@/lib/types";
import { WorkoutEditor } from "@/components/workout-editor";
import { Button } from "@/components/ui/button";
import { Play } from "lucide-react";

export default function WorkoutDetailPage() {
  const { activeUser, loading } = useUser();
  const params = useParams<{ id: string }>();
  const [workout, setWorkout] = useState<Workout | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeUser || !params.id) return;
    api
      .getWorkout(activeUser.id, params.id)
      .then(setWorkout)
      .catch((e) => setError(String(e)));
  }, [activeUser, params.id]);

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
  if (error) return <p className="text-[var(--destructive)]">{error}</p>;
  if (!workout) return <p className="text-[var(--muted-foreground)]">Loading workout…</p>;

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button size="lg" asChild>
          <Link href={`/workouts/${workout.id}/start`}>
            <Play className="h-4 w-4" /> Start workout
          </Link>
        </Button>
      </div>
      <WorkoutEditor initial={workout} />
    </div>
  );
}
