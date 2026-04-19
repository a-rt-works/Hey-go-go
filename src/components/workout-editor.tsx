"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client/api";
import { useUser } from "@/lib/client/user-context";
import type { Exercise, Workout, WorkoutExercise, SetType } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { uid } from "@/lib/utils";
import { ArrowDown, ArrowUp, Dumbbell, Plus, Save, Search, Trash2 } from "lucide-react";

function isTime(t: SetType | undefined) {
  return t === "time" || t === "time-each-side";
}

interface Props {
  initial?: Workout;
}

export function WorkoutEditor({ initial }: Props) {
  const { activeUser } = useUser();
  const router = useRouter();
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [scheduledFor, setScheduledFor] = useState(initial?.scheduledFor ?? "");
  const [exercises, setExercises] = useState<WorkoutExercise[]>(initial?.exercises ?? []);
  const [catalog, setCatalog] = useState<Exercise[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.catalog().then(setCatalog);
  }, []);

  const catalogById = useMemo(() => {
    const m = new Map<string, Exercise>();
    catalog.forEach((e) => m.set(e.id, e));
    return m;
  }, [catalog]);

  function addExercise(ex: Exercise) {
    const item: WorkoutExercise = {
      id: uid("we"),
      exerciseId: ex.id,
      sets: 3,
      restSec: ex.defaultRestSec ?? 60,
      setType: ex.defaultSetType,
      reps: isTime(ex.defaultSetType) ? undefined : ex.defaultReps ?? 10,
      durationSec: isTime(ex.defaultSetType) ? ex.defaultDurationSec ?? 30 : undefined,
    };
    setExercises((xs) => [...xs, item]);
  }

  function updateExercise(id: string, patch: Partial<WorkoutExercise>) {
    setExercises((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }
  function removeExercise(id: string) {
    setExercises((xs) => xs.filter((x) => x.id !== id));
  }
  function move(id: string, dir: -1 | 1) {
    setExercises((xs) => {
      const i = xs.findIndex((x) => x.id === id);
      if (i < 0) return xs;
      const j = i + dir;
      if (j < 0 || j >= xs.length) return xs;
      const copy = xs.slice();
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });
  }

  async function save() {
    if (!activeUser) return;
    setSaving(true);
    try {
      const payload: Partial<Workout> = {
        name: name || "Untitled workout",
        description: description || undefined,
        scheduledFor: scheduledFor || undefined,
        exercises,
      };
      if (initial) {
        await api.updateWorkout(activeUser.id, initial.id, payload);
        router.push(`/workouts/${initial.id}`);
      } else {
        const created = await api.createWorkout(activeUser.id, payload);
        router.push(`/workouts/${created.id}`);
      }
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{initial ? "Edit workout" : "New workout"}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="name">Name</Label>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Full-body Tuesday" />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="desc">Notes</Label>
            <Input
              id="desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional focus or reminder"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="date">Schedule for (optional)</Label>
            <Input
              id="date"
              type="date"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Exercises</h2>
          <ExercisePickerDialog catalog={catalog} onAdd={addExercise} />
        </div>

        {exercises.length === 0 && (
          <Card>
            <CardContent className="p-8 text-center text-sm text-[var(--muted-foreground)]">
              No exercises yet. Tap "Add exercise" to build your workout.
            </CardContent>
          </Card>
        )}

        <div className="space-y-2">
          {exercises.map((we, idx) => {
            const ex = catalogById.get(we.exerciseId);
            const timeBased = isTime(we.setType ?? ex?.defaultSetType);
            return (
              <Card key={we.id}>
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start gap-2">
                    <div className="mt-1 text-xs font-semibold text-[var(--muted-foreground)] w-6">{idx + 1}.</div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center flex-wrap gap-2">
                        <div className="font-semibold truncate">{ex?.name ?? we.exerciseId}</div>
                        {ex && (
                          <>
                            <Badge variant="muted">{ex.equipment.replace("-", " ")}</Badge>
                            <Badge variant="outline">{ex.primary}</Badge>
                          </>
                        )}
                      </div>
                      {ex?.notes && (
                        <p className="text-xs text-[var(--muted-foreground)] mt-1">{ex.notes}</p>
                      )}
                    </div>
                    <div className="flex flex-col gap-1">
                      <Button size="icon" variant="ghost" onClick={() => move(we.id, -1)} aria-label="Move up">
                        <ArrowUp className="h-4 w-4" />
                      </Button>
                      <Button size="icon" variant="ghost" onClick={() => move(we.id, 1)} aria-label="Move down">
                        <ArrowDown className="h-4 w-4" />
                      </Button>
                    </div>
                    <Button size="icon" variant="ghost" onClick={() => removeExercise(we.id)} aria-label="Remove">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="space-y-1">
                      <Label className="text-xs">Sets</Label>
                      <Input
                        type="number"
                        min={1}
                        inputMode="numeric"
                        value={we.sets}
                        onChange={(e) => updateExercise(we.id, { sets: Math.max(1, Number(e.target.value || 1)) })}
                      />
                    </div>
                    {timeBased ? (
                      <div className="space-y-1">
                        <Label className="text-xs">Seconds / set</Label>
                        <Input
                          type="number"
                          min={5}
                          inputMode="numeric"
                          value={we.durationSec ?? 30}
                          onChange={(e) =>
                            updateExercise(we.id, { durationSec: Math.max(5, Number(e.target.value || 5)) })
                          }
                        />
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <Label className="text-xs">Reps / set</Label>
                        <Input
                          type="number"
                          min={1}
                          inputMode="numeric"
                          value={we.reps ?? 10}
                          onChange={(e) =>
                            updateExercise(we.id, { reps: Math.max(1, Number(e.target.value || 1)) })
                          }
                        />
                      </div>
                    )}
                    <div className="space-y-1">
                      <Label className="text-xs">Rest (s)</Label>
                      <Input
                        type="number"
                        min={0}
                        inputMode="numeric"
                        value={we.restSec}
                        onChange={(e) => updateExercise(we.id, { restSec: Math.max(0, Number(e.target.value || 0)) })}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Load</Label>
                      <Input
                        placeholder="e.g. 16kg"
                        value={we.load ?? ""}
                        onChange={(e) => updateExercise(we.id, { load: e.target.value })}
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      <div className="sticky bottom-4 flex justify-end">
        <Button size="lg" onClick={save} disabled={saving || !name}>
          <Save className="h-4 w-4" /> {saving ? "Saving…" : "Save workout"}
        </Button>
      </div>
    </div>
  );
}

function ExercisePickerDialog({ catalog, onAdd }: { catalog: Exercise[]; onAdd: (e: Exercise) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [equip, setEquip] = useState<string>("all");

  const filtered = useMemo(() => {
    const query = q.toLowerCase().trim();
    return catalog.filter((e) => {
      if (equip !== "all" && e.equipment !== equip) return false;
      if (!query) return true;
      return (
        e.name.toLowerCase().includes(query) ||
        e.primary.includes(query) ||
        (e.tags ?? []).some((t) => t.includes(query))
      );
    });
  }, [catalog, q, equip]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="lg">
          <Plus className="h-4 w-4" /> Add exercise
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Add an exercise</DialogTitle>
          <DialogDescription>Pick from the catalog. All exercises are curated for adults in their early 40s.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--muted-foreground)]" />
            <Input
              placeholder="Search (e.g. 'swing', 'core')"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              { id: "all", label: "All" },
              { id: "bodyweight", label: "Bodyweight" },
              { id: "kettlebell", label: "Kettlebell" },
              { id: "functional-trainer", label: "Functional trainer" },
            ].map((opt) => (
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
        <div className="overflow-y-auto space-y-2 pr-1">
          {filtered.map((ex) => (
            <button
              key={ex.id}
              className="w-full text-left rounded-lg border p-3 hover:bg-[var(--accent)] transition-colors"
              onClick={() => {
                onAdd(ex);
                setOpen(false);
              }}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <Dumbbell className="h-4 w-4 text-[var(--muted-foreground)]" />
                <div className="font-medium">{ex.name}</div>
                <Badge variant="muted">{ex.equipment.replace("-", " ")}</Badge>
                <Badge variant="outline">{ex.primary}</Badge>
                <Badge variant="secondary">{ex.difficulty}</Badge>
              </div>
              <p className="mt-1 text-xs text-[var(--muted-foreground)] line-clamp-2">{ex.description}</p>
            </button>
          ))}
          {filtered.length === 0 && (
            <p className="text-sm text-[var(--muted-foreground)] text-center py-8">No exercises match.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
