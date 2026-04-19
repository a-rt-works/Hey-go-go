"use client";

import { useEffect, useRef } from "react";
import { useRouter, useParams } from "next/navigation";
import { useUser } from "@/lib/client/user-context";
import { api } from "@/lib/client/api";

export default function StartWorkoutPage() {
  const { activeUser, loading } = useUser();
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const started = useRef(false);

  useEffect(() => {
    if (loading || !activeUser || !params.id || started.current) return;
    started.current = true;
    api.startSession(activeUser.id, params.id).then((session) => {
      router.replace(`/session/${session.id}`);
    });
  }, [activeUser, loading, params.id, router]);

  return (
    <div className="flex flex-col items-center justify-center py-24 text-center gap-3">
      <div className="h-10 w-10 rounded-full border-4 border-[var(--muted)] border-t-[var(--primary)] animate-spin" />
      <p className="text-[var(--muted-foreground)]">Starting your workout…</p>
    </div>
  );
}
