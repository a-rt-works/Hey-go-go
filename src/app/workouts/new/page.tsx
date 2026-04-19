"use client";

import Link from "next/link";
import { useUser } from "@/lib/client/user-context";
import { WorkoutEditor } from "@/components/workout-editor";

export default function NewWorkoutPage() {
  const { activeUser, loading } = useUser();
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
  return <WorkoutEditor />;
}
