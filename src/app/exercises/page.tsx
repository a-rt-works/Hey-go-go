"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client/api";
import type { Exercise } from "@/lib/types";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Search } from "lucide-react";

const EQUIPMENT = [
  { id: "all", label: "All" },
  { id: "bodyweight", label: "Bodyweight" },
  { id: "kettlebell", label: "Kettlebell" },
  { id: "functional-trainer", label: "Functional trainer" },
];

export default function ExercisesPage() {
  const [catalog, setCatalog] = useState<Exercise[]>([]);
  const [q, setQ] = useState("");
  const [equip, setEquip] = useState<string>("all");

  useEffect(() => {
    api.catalog().then(setCatalog);
  }, []);

  const filtered = useMemo(() => {
    const query = q.toLowerCase().trim();
    return catalog.filter((e) => {
      if (equip !== "all" && e.equipment !== equip) return false;
      if (!query) return true;
      return (
        e.name.toLowerCase().includes(query) ||
        e.primary.includes(query) ||
        e.description.toLowerCase().includes(query) ||
        (e.tags ?? []).some((t) => t.includes(query))
      );
    });
  }, [catalog, q, equip]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Exercise catalog</h1>
        <p className="text-sm text-[var(--muted-foreground)]">
          {catalog.length} curated exercises, biased toward joint-friendly options that work well for adults in their early 40s.
        </p>
      </div>

      <div className="flex flex-col gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--muted-foreground)]" />
          <Input
            placeholder="Search exercises…"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {EQUIPMENT.map((opt) => (
            <Button
              key={opt.id}
              size="sm"
              variant={equip === opt.id ? "default" : "outline"}
              onClick={() => setEquip(opt.id)}
            >
              {opt.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {filtered.map((ex) => (
          <Card key={ex.id}>
            <CardHeader>
              <div className="flex items-start justify-between gap-2">
                <CardTitle className="text-base">{ex.name}</CardTitle>
                <Badge variant="secondary">{ex.difficulty}</Badge>
              </div>
              <CardDescription className="flex gap-2 flex-wrap">
                <Badge variant="muted">{ex.equipment.replace("-", " ")}</Badge>
                <Badge variant="outline">{ex.primary}</Badge>
                {ex.secondary?.slice(0, 2).map((m) => (
                  <Badge key={m} variant="outline">
                    {m}
                  </Badge>
                ))}
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm space-y-2">
              <p>{ex.description}</p>
              {ex.notes && (
                <p className="text-xs italic text-[var(--muted-foreground)]">Note: {ex.notes}</p>
              )}
              <div className="text-xs text-[var(--muted-foreground)]">
                Default:{" "}
                {ex.defaultSetType === "time" || ex.defaultSetType === "time-each-side"
                  ? `${ex.defaultDurationSec ?? 30}s`
                  : `${ex.defaultReps ?? 10} reps`}
                {ex.defaultRestSec ? ` · rest ${ex.defaultRestSec}s` : ""}
              </div>
            </CardContent>
          </Card>
        ))}
        {filtered.length === 0 && <p className="text-sm text-[var(--muted-foreground)]">No exercises match your filters.</p>}
      </div>
    </div>
  );
}
