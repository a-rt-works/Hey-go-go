import { useState } from "react";
import { ActionIcon, Badge, Box, Button, Card, Grid, Group, Modal, NumberInput, Select, SegmentedControl, SimpleGrid, Stack, Text, TextInput } from "@mantine/core";
import { IconChevronLeft, IconChevronRight, IconPlus, IconScale, IconSparkles, IconTrash } from "@tabler/icons-react";
import { call } from "../api";
import type { BodyMetric, FoodEntry, Recipe, Slot } from "../types";
import { Empty, MemberSwitcher, PageHeader, attempt, useApp, useData } from "../ui";
import { SLOTS, SLOT_EMOJI, SLOT_LABEL, addDays, fromKg, relDay, round, toKg, today, weightLabel } from "../util";
import { NutritionSummary } from "./Today";

function AddFood({ date, slot, onClose }: { date: string; slot: Slot; onClose: (changed: boolean) => void }) {
  const { member } = useApp();
  const recipes = useData<Recipe[]>("recipes.list");
  const [mode, setMode] = useState<"recipe" | "quick">("recipe");
  const [s, setSlot] = useState<Slot>(slot);
  const [recipeId, setRecipeId] = useState<string | null>(null);
  const [servings, setServings] = useState(1);
  const [q, setQ] = useState({ name: "", calories: 0, protein: 0, carbs: 0, fat: 0 });
  const recipe = recipes.data?.find((r) => r.id === recipeId);

  const save = async () => {
    const ok = await attempt(() =>
      mode === "recipe"
        ? call("food.logRecipe", { recipeId, memberId: member!.id, date, slot: s, servings })
        : call("food.save", { entry: { ...q, memberId: member!.id, date, slot: s, servings: 1, recipeId: null } }),
    );
    if (ok) onClose(true);
  };

  return (
    <Modal opened onClose={() => onClose(false)} title={<Text fw={800} fz="lg">Log food for {member?.name}</Text>}>
      <Stack>
        <SegmentedControl fullWidth value={mode} onChange={(v) => setMode(v as "recipe" | "quick")} data={[{ value: "recipe", label: "From a recipe" }, { value: "quick", label: "Quick add" }]} />
        <Select label="Meal" value={s} onChange={(v) => v && setSlot(v as Slot)} data={SLOTS.map((x) => ({ value: x, label: `${SLOT_EMOJI[x]} ${SLOT_LABEL[x]}` }))} />
        {mode === "recipe" ? (
          <>
            <Select label="Recipe" searchable placeholder="Search recipes" value={recipeId} onChange={setRecipeId}
              data={(recipes.data ?? []).map((r) => ({ value: r.id, label: r.title }))} nothingFoundMessage="No recipes found" />
            <NumberInput label="Servings eaten" value={servings} min={0.25} step={0.25} decimalScale={2} onChange={(v) => setServings(Number(v) || 0)} />
            {recipe && (
              <Text size="sm" c="dimmed">
                ≈ {round((recipe.nutrition.calories ?? 0) * servings)} kcal · P {round((recipe.nutrition.protein ?? 0) * servings)} g · C {round((recipe.nutrition.carbs ?? 0) * servings)} g · F {round((recipe.nutrition.fat ?? 0) * servings)} g
              </Text>
            )}
          </>
        ) : (
          <>
            <TextInput label="What was it?" placeholder="Apple, protein bar, latte…" value={q.name} onChange={(e) => setQ({ ...q, name: e.currentTarget.value })} />
            <SimpleGrid cols={4}>
              <NumberInput label="kcal" value={q.calories} min={0} onChange={(v) => setQ({ ...q, calories: Number(v) || 0 })} />
              <NumberInput label="Protein" value={q.protein} min={0} onChange={(v) => setQ({ ...q, protein: Number(v) || 0 })} />
              <NumberInput label="Carbs" value={q.carbs} min={0} onChange={(v) => setQ({ ...q, carbs: Number(v) || 0 })} />
              <NumberInput label="Fat" value={q.fat} min={0} onChange={(v) => setQ({ ...q, fat: Number(v) || 0 })} />
            </SimpleGrid>
          </>
        )}
        <Group justify="flex-end" mt="sm">
          <Button variant="default" onClick={() => onClose(false)}>Cancel</Button>
          <Button disabled={mode === "recipe" ? !recipeId : !q.name.trim()} onClick={save}>Log it</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function WeightCard() {
  const { member, settings } = useApp();
  const metrics = useData<BodyMetric[]>("metrics.list", { memberId: member?.id }, [member?.id]);
  const [w, setW] = useState<number | string>("");
  const list = metrics.data ?? [];
  const last = list[list.length - 1];
  const prev = list[list.length - 2];
  const save = async () => {
    if (!w) return;
    await attempt(() => call("metrics.save", { metric: { memberId: member!.id, date: today(), weightKg: toKg(Number(w), settings) } }), "Weight saved");
    setW("");
    metrics.reload();
  };
  return (
    <Card>
      <Group justify="space-between" mb="sm">
        <Text fw={800}><IconScale size={17} style={{ verticalAlign: -3 }} /> Body weight</Text>
        {last && prev && (
          <Badge color={last.weightKg <= prev.weightKg ? "teal" : "orange"}>
            {last.weightKg > prev.weightKg ? "+" : ""}{fromKg(last.weightKg - prev.weightKg, settings)} {settings.units === "imperial" ? "lb" : "kg"}
          </Badge>
        )}
      </Group>
      {last ? <Text fz={30} fw={850}>{weightLabel(last.weightKg, settings)}</Text> : <Text c="dimmed" size="sm">No weigh-ins yet.</Text>}
      {last && <Text size="xs" c="dimmed">{relDay(last.date)}</Text>}
      <Group mt="md" wrap="nowrap">
        <NumberInput style={{ flex: 1 }} placeholder={settings.units === "imperial" ? "lb" : "kg"} decimalScale={1} value={w} onChange={setW} onKeyDown={(e) => e.key === "Enter" && save()} />
        <Button onClick={save} disabled={!w}>Save</Button>
      </Group>
    </Card>
  );
}

export default function FoodLog() {
  const { member } = useApp();
  const [date, setDate] = useState(today());
  const food = useData<FoodEntry[]>("food.list", { memberId: member?.id, start: date }, [member?.id]);
  const [adding, setAdding] = useState<Slot | null>(null);
  if (!member) return null;
  const entries = food.data ?? [];

  const logPlanned = () => attempt(async () => {
    const r = await call<{ logged: number }>("food.logPlanned", { memberId: member.id, date });
    food.reload();
    return r;
  }, "Planned meals logged");

  return (
    <>
      <PageHeader
        title="Food log"
        sub={`${member.name}'s day`}
        right={<MemberSwitcher />}
      />
      <Group mb="lg" gap="xs">
        <ActionIcon size="lg" variant="default" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day"><IconChevronLeft size={18} /></ActionIcon>
        <Button variant="default" miw={150} onClick={() => setDate(today())}>{relDay(date)}</Button>
        <ActionIcon size="lg" variant="default" onClick={() => setDate(addDays(date, 1))} aria-label="Next day"><IconChevronRight size={18} /></ActionIcon>
        <Button variant="light" leftSection={<IconSparkles size={16} />} onClick={logPlanned}>Log planned meals</Button>
      </Group>

      <Grid gutter="lg">
        <Grid.Col span={{ base: 12, md: 8 }}>
          <Card mb="lg">
            <NutritionSummary food={entries} targets={member.targets} size={140} />
          </Card>
          <Stack>
            {SLOTS.map((slot) => {
              const list = entries.filter((e) => e.slot === slot);
              const kcal = list.reduce((a, e) => a + e.calories, 0);
              return (
                <Card key={slot} padding="md">
                  <Group justify="space-between">
                    <Text fw={800}>{SLOT_EMOJI[slot]} {SLOT_LABEL[slot]} {kcal > 0 && <Text span c="dimmed" fw={500} size="sm">· {round(kcal)} kcal</Text>}</Text>
                    <Button size="compact-sm" variant="subtle" leftSection={<IconPlus size={14} />} onClick={() => setAdding(slot)}>Add</Button>
                  </Group>
                  {list.map((e) => (
                    <Group key={e.id} wrap="nowrap" mt="xs" py={4} style={{ borderTop: "1px dashed var(--mantine-color-default-border)" }}>
                      <Box style={{ flex: 1, minWidth: 0 }}>
                        <Text fw={600} truncate>{e.name}{e.servings !== 1 && <Text span c="dimmed" size="sm"> × {e.servings}</Text>}</Text>
                        <Text size="xs" c="dimmed">P {round(e.protein)} g · C {round(e.carbs)} g · F {round(e.fat)} g</Text>
                      </Box>
                      <Text fw={750}>{round(e.calories)}</Text>
                      <ActionIcon variant="subtle" color="gray" onClick={async () => { await call("food.delete", { id: e.id }); food.reload(); }} aria-label="Delete"><IconTrash size={15} /></ActionIcon>
                    </Group>
                  ))}
                </Card>
              );
            })}
            {entries.length === 0 && <Empty emoji="🍽️" title="Nothing logged yet">Tap “Log planned meals” to add everything from the meal plan in one go.</Empty>}
          </Stack>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 4 }}>
          <Stack>
            <WeightCard />
            <Card>
              <Text fw={800} mb="xs">🎯 Daily targets</Text>
              <Text size="sm" c="dimmed">{round(member.targets.calories)} kcal · {round(member.targets.protein)} g protein · {round(member.targets.carbs)} g carbs · {round(member.targets.fat)} g fat</Text>
              <Button mt="sm" size="xs" variant="default" component="a" href="#/settings">Change targets</Button>
            </Card>
          </Stack>
        </Grid.Col>
      </Grid>
      {adding && <AddFood date={date} slot={adding} onClose={(c) => { setAdding(null); if (c) food.reload(); }} />}
    </>
  );
}
