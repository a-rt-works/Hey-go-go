import { useEffect, useState } from "react";
import { ActionIcon, Button, Card, Group, NumberInput, Select, SimpleGrid, Stack, Switch, Text, TextInput, Textarea } from "@mantine/core";
import { IconArrowDown, IconArrowLeft, IconArrowUp, IconDeviceFloppy, IconPlus, IconTrash } from "@tabler/icons-react";
import { call } from "../api";
import type { Block, BlockItem, BlockKind, Exercise, Workout } from "../types";
import { PageHeader, attempt, navigate, useData } from "../ui";
import { KIND_LABEL, focusLabel } from "./workoutUtil";

const BLANK: Workout = { id: "", name: "", description: "", sport: "kettlebell", focus: "strength", level: "beginner", estMinutes: 30, kidFriendly: false, blocks: [], builtin: false };
const newBlock = (): Block => ({ name: "Main", kind: "sets", rounds: 3, minutes: null, workSec: null, restSec: 60, items: [], notes: "" });
const newItem = (e?: Exercise): BlockItem => ({
  exerciseId: e?.id ?? "kb-swing", reps: e?.setType === "time" ? null : e?.defaultReps ?? 10, seconds: e?.setType === "time" ? e.defaultSeconds ?? 30 : null,
  load: e?.equipment === "kettlebell" ? "medium" : "bodyweight", perSide: false, notes: "",
});

export default function WorkoutEdit({ id }: { id?: string }) {
  const { data: ex } = useData<Exercise[]>("exercises.list");
  const [w, setW] = useState<Workout>({ ...BLANK, blocks: [newBlock()] });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (id) call<Workout>("workouts.get", { id }).then(setW); }, [id]);

  const exOptions = (ex ?? []).map((e) => ({ value: e.id, label: `${e.equipment === "kettlebell" ? "🔔" : "🤸"} ${e.name}` }));
  const setBlock = (bi: number, patch: Partial<Block>) => setW((x) => ({ ...x, blocks: x.blocks.map((b, i) => (i === bi ? { ...b, ...patch } : b)) }));
  const setItem = (bi: number, ii: number, patch: Partial<BlockItem>) =>
    setBlock(bi, { items: w.blocks[bi].items.map((it, j) => (j === ii ? { ...it, ...patch } : it)) });
  const move = (bi: number, d: -1 | 1) => setW((x) => {
    const b = [...x.blocks];
    const j = bi + d;
    if (j < 0 || j >= b.length) return x;
    [b[bi], b[j]] = [b[j], b[bi]];
    return { ...x, blocks: b };
  });

  const save = async () => {
    setBusy(true);
    const saved = await attempt(() => call<Workout>("workouts.save", { workout: w }), w.builtin ? "Saved as your own copy" : "Workout saved");
    setBusy(false);
    if (saved) navigate(`/workouts/${saved.id}`);
  };

  return (
    <>
      <Button variant="subtle" color="gray" mb="md" leftSection={<IconArrowLeft size={17} />} onClick={() => history.back()}>Back</Button>
      <PageHeader
        title={id ? (w.builtin ? "Customise workout" : "Edit workout") : "New workout"}
        sub={w.builtin ? "Built-in workouts stay as they are. Saving makes your own copy." : undefined}
        right={<Button size="md" loading={busy} disabled={!w.name.trim() || !w.blocks.some((b) => b.items.length)} leftSection={<IconDeviceFloppy size={18} />} onClick={save}>Save workout</Button>}
      />
      <Card mb="lg">
        <Stack>
          <TextInput label="Name" size="md" value={w.name} onChange={(e) => setW({ ...w, name: e.currentTarget.value })} placeholder="Saturday swing session" />
          <Textarea label="Description" autosize minRows={2} value={w.description} onChange={(e) => setW({ ...w, description: e.currentTarget.value })} />
          <SimpleGrid cols={{ base: 2, sm: 5 }}>
            <Select label="Sport" value={w.sport ?? "kettlebell"} onChange={(v) => v && setW({ ...w, sport: v as Workout["sport"] })} data={[{ value: "kettlebell", label: "Kettlebell" }, { value: "cycling", label: "Cycling" }]} />
            <Select label="Focus" value={w.focus} onChange={(v) => v && setW({ ...w, focus: v })}
              data={(w.sport === "cycling" ? ["hiit", "endurance", "threshold", "strength", "skill", "recovery", "kids", "rest"] : ["strength", "conditioning", "mobility", "skill", "kids", "mixed"]).map((f) => ({ value: f, label: focusLabel(f) }))} />
            <Select label="Level" value={w.level} onChange={(v) => v && setW({ ...w, level: v })} data={["beginner", "intermediate", "advanced"]} />
            <NumberInput label="Minutes" value={w.estMinutes} min={5} onChange={(v) => setW({ ...w, estMinutes: Number(v) || 30 })} />
            <Switch mt={30} label="Family friendly" checked={w.kidFriendly} onChange={(e) => setW({ ...w, kidFriendly: e.currentTarget.checked })} />
          </SimpleGrid>
        </Stack>
      </Card>

      <Stack>
        {w.blocks.map((b, bi) => (
          <Card key={bi}>
            <Group justify="space-between" mb="sm">
              <TextInput value={b.name} onChange={(e) => setBlock(bi, { name: e.currentTarget.value })} fw={700} w={220} />
              <Group gap={4}>
                <ActionIcon variant="subtle" color="gray" onClick={() => move(bi, -1)} aria-label="Move up"><IconArrowUp size={16} /></ActionIcon>
                <ActionIcon variant="subtle" color="gray" onClick={() => move(bi, 1)} aria-label="Move down"><IconArrowDown size={16} /></ActionIcon>
                <ActionIcon variant="subtle" color="red" onClick={() => setW({ ...w, blocks: w.blocks.filter((_, i) => i !== bi) })} aria-label="Delete block"><IconTrash size={16} /></ActionIcon>
              </Group>
            </Group>
            <SimpleGrid cols={{ base: 2, sm: 4 }} mb="md">
              <Select label="Type" value={b.kind} onChange={(v) => v && setBlock(bi, { kind: v as BlockKind })} data={Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))} />
              {(b.kind === "emom" || b.kind === "amrap") ? (
                <NumberInput label="Minutes" value={b.minutes ?? 10} min={1} onChange={(v) => setBlock(bi, { minutes: Number(v) || 10, rounds: Number(v) || 10 })} />
              ) : (
                <NumberInput label={b.kind === "ladder" ? "Rungs" : "Rounds"} value={b.rounds} min={1} onChange={(v) => setBlock(bi, { rounds: Number(v) || 1 })} />
              )}
              {b.kind === "intervals" && <NumberInput label="Work (s)" value={b.workSec ?? 30} min={5} onChange={(v) => setBlock(bi, { workSec: Number(v) || 30 })} />}
              {b.kind !== "emom" && b.kind !== "amrap" && <NumberInput label="Rest (s)" value={b.restSec ?? 0} min={0} step={15} onChange={(v) => setBlock(bi, { restSec: Number(v) || 0 })} />}
            </SimpleGrid>
            <Stack gap="xs">
              {b.items.map((it, ii) => (
                <Group key={ii} wrap="wrap" gap="xs" align="flex-end">
                  <Select style={{ flex: 2, minWidth: 220 }} searchable value={it.exerciseId} data={exOptions}
                    onChange={(v) => v && setItem(bi, ii, newItem(ex?.find((e) => e.id === v)))} />
                  <NumberInput w={90} placeholder="reps" value={it.reps ?? ""} min={0} onChange={(v) => setItem(bi, ii, { reps: v === "" ? null : Number(v), seconds: v === "" ? it.seconds : null })} />
                  <NumberInput w={90} placeholder="secs" value={it.seconds ?? ""} min={0} onChange={(v) => setItem(bi, ii, { seconds: v === "" ? null : Number(v), reps: v === "" ? it.reps : null })} />
                  <Select w={130} value={it.load} onChange={(v) => v && setItem(bi, ii, { load: v as BlockItem["load"] })} data={["bodyweight", "light", "medium", "heavy"]} />
                  <Switch label="per side" checked={it.perSide} onChange={(e) => setItem(bi, ii, { perSide: e.currentTarget.checked })} mb={8} />
                  <ActionIcon variant="subtle" color="gray" mb={4} onClick={() => setBlock(bi, { items: b.items.filter((_, j) => j !== ii) })} aria-label="Remove"><IconTrash size={16} /></ActionIcon>
                </Group>
              ))}
              <Button variant="light" size="xs" w="fit-content" leftSection={<IconPlus size={14} />} onClick={() => setBlock(bi, { items: [...b.items, newItem(ex?.find((e) => e.id === "kb-swing"))] })}>Add exercise</Button>
            </Stack>
            <Textarea mt="md" placeholder="Coaching notes for this block" autosize value={b.notes} onChange={(e) => setBlock(bi, { notes: e.currentTarget.value })} />
          </Card>
        ))}
        <Button variant="default" leftSection={<IconPlus size={16} />} onClick={() => setW({ ...w, blocks: [...w.blocks, newBlock()] })}>Add block</Button>
        <Text size="xs" c="dimmed">Loads use each person's own light / medium / heavy bells from Settings, so one workout fits the whole family.</Text>
      </Stack>
    </>
  );
}
