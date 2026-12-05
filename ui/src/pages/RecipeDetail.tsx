import { useCallback, useEffect, useState } from "react";
import {
  ActionIcon, Alert, Anchor, Badge, Box, Button, Card, Grid, Group, Menu, Modal, NumberInput, Select, SimpleGrid, Skeleton, Stack, Text, Title,
} from "@mantine/core";
import { DateInput } from "./DateInput";
import {
  IconArrowLeft, IconCalendar, IconCalendarPlus, IconChefHat, IconChevronLeft, IconChevronRight, IconDots, IconExternalLink, IconHeart, IconHeartFilled,
  IconMinus, IconPencil, IconRepeat, IconRuler, IconVolume, IconVolumeOff, IconPlus, IconSparkles, IconToolsKitchen2, IconTrash, IconX,
} from "@tabler/icons-react";
import { call } from "../api";
import type { Ingredient, MealPlanEntry, Recipe, Slot } from "../types";
import { Avatar, ask, attempt, navigate, query, toast, useApp, useData } from "../ui";
import { SLOTS, SLOT_EMOJI, SLOT_LABEL, dayLabel, formatQty, round, today } from "../util";
import { PlanModal } from "./MealPlan";
import { recipeEmoji } from "./Recipes";
import { sayable, speak, stopSpeaking, voicePrefs } from "../speech";

function ingText(i: Ingredient, scale: number) {
  const q = i.qty != null ? formatQty(i.qty * scale) : "";
  return { qty: [q, i.unit].filter(Boolean).join(" "), item: i.item, note: i.note };
}

/** Ingredients with tap-to-tick. Used on the recipe page and in cook mode, sharing one ticked set. */
function IngredientList({ r, scale, done, toggle, large = false }: { r: Recipe; scale: number; done: Set<number>; toggle: (idx: number) => void; large?: boolean }) {
  let group = "";
  return (
    <>
      {r.ingredients.map((ing, idx) => {
        const t = ingText(ing, scale);
        const showGroup = ing.group && ing.group !== group;
        group = ing.group;
        return (
          <Box key={idx}>
            {showGroup && <Text fw={800} size="sm" c="dimmed" mt="sm" tt="uppercase">{ing.group}</Text>}
            <Group wrap="nowrap" gap="md" align="flex-start" className={`hgg-ing${done.has(idx) ? " done" : ""}`} onClick={() => toggle(idx)}
              role="checkbox" aria-checked={done.has(idx)} tabIndex={0} onKeyDown={(e) => (e.key === " " || e.key === "Enter") && (e.preventDefault(), toggle(idx))}>
              <Text fw={750} c="orange.7" miw={large ? 70 : 78} fz={large ? "lg" : undefined}>{t.qty}</Text>
              <Text style={{ flex: 1 }} fz={large ? "lg" : undefined}>{t.item}{t.note && <Text span c="dimmed">, {t.note}</Text>}</Text>
            </Group>
          </Box>
        );
      })}
    </>
  );
}

function CookMode({ r, scale, servings, done, toggle, onClose }: { r: Recipe; scale: number; servings: number; done: Set<number>; toggle: (idx: number) => void; onClose: () => void }) {
  const [i, setI] = useState(0);
  const n = r.steps.length;
  const [reading, setReading] = useState(() => voicePrefs().cookReading);
  const readStep = (k: number) => speak(sayable(`Step ${k + 1}. ${r.steps[k]}`));
  useEffect(() => {
    if (reading) readStep(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, reading]);
  useEffect(() => () => stopSpeaking(), []);
  const readIngredients = () => {
    const left = r.ingredients.map((ing, idx) => ({ t: ingText(ing, scale), idx })).filter((x) => !done.has(x.idx));
    speak(sayable(left.length ? `You need: ${left.map(({ t }) => `${t.qty} ${t.item}`.trim()).join(". ")}.` : "All ingredients are ticked off."));
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") setI((x) => Math.min(n - 1, x + 1));
      else if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [n, onClose]);
  return (
    <div className="hgg-cook">
      <Group justify="space-between">
        <Text fw={800} c="dimmed">{r.title}</Text>
        <Group gap="xs">
          <Button variant={reading ? "light" : "default"} radius="xl" leftSection={reading ? <IconVolume size={18} /> : <IconVolumeOff size={18} />}
            onClick={() => { if (reading) stopSpeaking(); setReading(!reading); }}>{reading ? "Reading aloud" : "Read aloud"}</Button>
          <ActionIcon size="xl" variant="default" radius="xl" onClick={onClose} aria-label="Close"><IconX /></ActionIcon>
        </Group>
      </Group>
      <div className="hgg-cook-body">
        <aside className="hgg-cook-ings">
          <Group justify="space-between" mb={4}>
            <Text fw={800} fz="lg">Ingredients</Text>
            <Text size="sm" c="dimmed">{done.size}/{r.ingredients.length} · {servings} serving{servings === 1 ? "" : "s"}</Text>
          </Group>
          <IngredientList r={r} scale={scale} done={done} toggle={toggle} large />
          <Button variant="subtle" size="xs" mt="sm" leftSection={<IconVolume size={14} />} onClick={readIngredients}>Read what is left</Button>
        </aside>
        <Stack justify="center" className="hgg-cook-main">
          <Text fw={800} c="orange" tt="uppercase" style={{ letterSpacing: "0.08em" }}>Step {i + 1} of {n}</Text>
          <div className="hgg-cook-step">{r.steps[i]}</div>
          <Button variant="subtle" w="fit-content" leftSection={<IconRepeat size={16} />} onClick={() => readStep(i)}>Read this step again</Button>
        </Stack>
      </div>
      <Group justify="space-between">
        <Button size="xl" radius="xl" variant="default" leftSection={<IconChevronLeft />} disabled={i === 0} onClick={() => setI(i - 1)}>Back</Button>
        {i < n - 1 ? (
          <Button size="xl" radius="xl" rightSection={<IconChevronRight />} onClick={() => setI(i + 1)}>Next</Button>
        ) : (
          <Button size="xl" radius="xl" color="teal" onClick={onClose}>Done 🎉</Button>
        )}
      </Group>
    </div>
  );
}

export function AddToPlanModal({ recipe, opened, onClose }: { recipe: Recipe; opened: boolean; onClose: () => void }) {
  const { members } = useApp();
  const [date, setDate] = useState(today());
  const [slot, setSlot] = useState<Slot>("dinner");
  const [servings, setServings] = useState<number>(Math.max(members.length, 1));
  const [who, setWho] = useState<string[]>([]);
  const save = async () => {
    const ok = await attempt(() => call("plan.save", { entry: { date, slot, recipeId: recipe.id, title: recipe.title, servings, memberIds: who } }), "Added to the meal plan");
    if (ok) onClose();
  };
  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={800} fz="lg">Add to meal plan</Text>}>
      <Stack>
        <SimpleGrid cols={2}>
          <DateInput label="Day" value={date} onChange={setDate} />
          <Select label="Meal" value={slot} onChange={(v) => v && setSlot(v as Slot)} data={SLOTS.map((s) => ({ value: s, label: SLOT_LABEL[s] }))} />
        </SimpleGrid>
        <NumberInput label="Servings to cook" value={servings} onChange={(v) => setServings(Number(v) || 1)} min={1} step={1} />
        <Box>
          <Text size="sm" fw={600} mb={6}>Who's eating? <Text span c="dimmed" size="xs">(none selected = everyone)</Text></Text>
          <Group gap={6}>
            {members.map((m) => {
              const on = who.includes(m.id);
              return (
                <Button key={m.id} size="compact-md" radius="xl" variant={on ? "light" : "default"} leftSection={<Avatar m={m} size={22} />}
                  onClick={() => setWho(on ? who.filter((x) => x !== m.id) : [...who, m.id])}>
                  {m.name}
                </Button>
              );
            })}
          </Group>
        </Box>
        <Group justify="flex-end" mt="sm">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button onClick={save} leftSection={<IconCalendarPlus size={17} />}>Add</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function LogModal({ recipe, opened, onClose }: { recipe: Recipe; opened: boolean; onClose: () => void }) {
  const { member } = useApp();
  const [servings, setServings] = useState(1);
  const [slot, setSlot] = useState<Slot>("dinner");
  const save = async () => {
    const ok = await attempt(() => call("food.logRecipe", { recipeId: recipe.id, memberId: member!.id, date: today(), slot, servings }), `Logged for ${member!.name}`);
    if (ok) onClose();
  };
  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={800} fz="lg">Log for {member?.name}</Text>}>
      <Stack>
        <SimpleGrid cols={2}>
          <NumberInput label="Servings eaten" value={servings} onChange={(v) => setServings(Number(v) || 0)} min={0.25} step={0.25} decimalScale={2} />
          <Select label="Meal" value={slot} onChange={(v) => v && setSlot(v as Slot)} data={SLOTS.map((s) => ({ value: s, label: SLOT_LABEL[s] }))} />
        </SimpleGrid>
        <Text size="sm" c="dimmed">≈ {round((recipe.nutrition.calories ?? 0) * servings)} kcal · {round((recipe.nutrition.protein ?? 0) * servings)} g protein</Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Log it</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Shown when the recipe was opened from a meal plan slot. */
function PlannedBanner({ planId, date, onServings }: { planId: string; date: string; onServings: (n: number) => void }) {
  const { memberById } = useApp();
  const { data: entries, reload } = useData<MealPlanEntry[]>("plan.list", { start: date, end: date });
  const { data: recipes } = useData<Recipe[]>("recipes.list");
  const [changing, setChanging] = useState(false);
  const entry = entries?.find((e) => e.id === planId);
  // Show the recipe at the number of servings planned for this meal.
  useEffect(() => {
    if (entry) onServings(entry.servings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.id]);
  if (!entries) return null;
  if (!entry) return null;
  const closed = async (changed: boolean) => {
    setChanging(false);
    if (!changed) return;
    const fresh = await call<MealPlanEntry[]>("plan.list", { start: date, end: date });
    const e = fresh.find((x) => x.id === planId);
    if (!e) return navigate("/plan");
    if (e.recipeId && e.recipeId !== entry.recipeId) return navigate(`/recipes/${e.recipeId}?plan=${e.id}&date=${date}`);
    if (!e.recipeId) return navigate("/plan");
    onServings(e.servings);
    reload();
  };
  return (
    <>
      <Alert variant="light" color="orange" mb="md" radius="lg" icon={<Text fz={20} lh={1}>{SLOT_EMOJI[entry.slot]}</Text>}
        title={`Planned for ${SLOT_LABEL[entry.slot].toLowerCase()} · ${dayLabel(date)}`}>
        <Group justify="space-between" wrap="wrap" gap="sm">
          <Group gap={6}>
            <Text size="sm">{entry.servings} serving{entry.servings === 1 ? "" : "s"}</Text>
            {entry.memberIds.map((m) => <Avatar key={m} m={memberById(m)} size={22} />)}
          </Group>
          <Group gap="xs">
            <Button size="xs" variant="default" leftSection={<IconCalendar size={14} />} onClick={() => navigate("/plan")}>Back to planner</Button>
            <Button size="xs" leftSection={<IconPencil size={14} />} onClick={() => setChanging(true)}>Change this meal</Button>
          </Group>
        </Group>
      </Alert>
      {changing && <PlanModal editing={{ entry, date, slot: entry.slot }} recipes={recipes ?? []} onClose={closed} />}
    </>
  );
}

export default function RecipeDetail({ id }: { id: string }) {
  const { settings } = useApp();
  const planId = query("plan");
  const planDate = query("date");
  const { data: r, reload, setData } = useData<Recipe>("recipes.get", { id });
  const [servings, setServings] = useState<number | null>(null);
  const [done, setDone] = useState<Set<number>>(new Set());
  const closeCook = useCallback(() => setCook(false), []);
  const toggle = (idx: number) => setDone((d) => { const x = new Set(d); x.has(idx) ? x.delete(idx) : x.add(idx); return x; });
  const [cook, setCook] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [logging, setLogging] = useState(false);
  const [estimating, setEstimating] = useState(false);

  if (!r) return <Stack><Skeleton h={300} radius="xl" /><Skeleton h={40} w="60%" /><Skeleton h={200} /></Stack>;
  const s = servings ?? r.servings;
  const scale = s / r.servings;
  const n = r.nutrition;

  const fav = async () => setData(await call<Recipe>("recipes.save", { recipe: { ...r, favorite: !r.favorite } }));
  const del = async () => {
    if (!(await ask(`Delete “${r.title}”?`, "This removes the recipe from your collection.", "Delete"))) return;
    await attempt(() => call("recipes.delete", { id: r.id }), "Recipe deleted");
    navigate("/recipes");
  };
  const convert = async (to: "metric" | "imperial") => {
    const res = await attempt(() => call<{ recipe: Recipe; changed: number }>("recipes.convertUnits", { id: r.id, to }));
    if (!res) return;
    setData(res.recipe);
    toast(res.changed ? `Converted ${res.changed} measurement${res.changed === 1 ? "" : "s"}` : "Nothing to convert");
  };
  const estimate = async () => {
    setEstimating(true);
    await attempt(async () => setData(await call<Recipe>("recipes.estimateNutrition", { id: r.id })), "Nutrition estimated");
    setEstimating(false);
  };

  return (
    <>
      <Group justify="space-between" mb="md">
        <Button variant="subtle" color="gray" leftSection={<IconArrowLeft size={17} />} onClick={() => navigate(planId ? "/plan" : "/recipes")}>{planId ? "Meal plan" : "Recipes"}</Button>
        <Group gap="xs">
          <ActionIcon size="lg" variant="default" color={r.favorite ? "red" : "gray"} onClick={fav} aria-label="Favourite">
            {r.favorite ? <IconHeartFilled size={18} color="var(--mantine-color-red-6)" /> : <IconHeart size={18} />}
          </ActionIcon>
          <Button variant="default" leftSection={<IconPencil size={16} />} onClick={() => navigate(`/recipes/${r.id}/edit`)}>Edit</Button>
          <Menu position="bottom-end" shadow="md">
            <Menu.Target><ActionIcon size="lg" variant="default"><IconDots size={18} /></ActionIcon></Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<IconSparkles size={16} />} disabled={!settings.hasAi} onClick={estimate}>Estimate nutrition with Claude</Menu.Item>
              <Menu.Item leftSection={<IconRuler size={16} />} onClick={() => convert("metric")}>Convert to metric</Menu.Item>
              <Menu.Item leftSection={<IconRuler size={16} />} onClick={() => convert("imperial")}>Convert to US units</Menu.Item>
              <Menu.Divider />
              <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={del}>Delete recipe</Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </Group>

      {planId && planDate && <PlannedBanner key={planId} planId={planId} date={planDate} onServings={setServings} />}

      <div className={r.imageUrl ? "hgg-recipe-hero" : "hgg-recipe-hero noimg"} style={r.imageUrl ? { backgroundImage: `url("${r.imageUrl}")` } : undefined}>{!r.imageUrl && recipeEmoji(r)}</div>

      <Stack gap="sm" mt="lg">
        <Title order={1} fz={{ base: 28, sm: 36 }} fw={850} style={{ letterSpacing: "-0.03em" }}>{r.title}</Title>
        {r.description && <Text c="dimmed" fz="lg">{r.description}</Text>}
        <Group gap={6}>
          {r.prepMinutes != null && <Badge size="lg" color="gray">Prep {r.prepMinutes} min</Badge>}
          {r.cookMinutes != null && <Badge size="lg" color="gray">Cook {r.cookMinutes} min</Badge>}
          {r.kidFriendly && <Badge size="lg" color="teal">Kid friendly</Badge>}
          {r.tags.filter((t) => t !== "nutrition-estimated").map((t) => <Badge key={t} size="lg" variant="outline" color="gray">{t}</Badge>)}
        </Group>
        {r.sourceUrl && (
          <Anchor href={r.sourceUrl} target="_blank" size="sm" c="dimmed">
            <Group gap={4}><IconExternalLink size={14} />{new URL(r.sourceUrl).hostname.replace(/^www\./, "")}</Group>
          </Anchor>
        )}
        <Group mt="xs">
          <Button size="md" leftSection={<IconChefHat size={19} />} disabled={!r.steps.length} onClick={() => setCook(true)}>Cook mode</Button>
          <Button size="md" variant="light" leftSection={<IconCalendarPlus size={19} />} onClick={() => setPlanning(true)}>Add to plan</Button>
          <Button size="md" variant="default" leftSection={<IconToolsKitchen2 size={19} />} onClick={() => setLogging(true)}>I ate this</Button>
        </Group>
      </Stack>

      <Grid mt="xl" gutter="lg">
        <Grid.Col span={{ base: 12, md: 5 }}>
          <Stack>
            <Card>
              <Group justify="space-between" mb="sm">
                <Text fw={800} fz="lg">Ingredients</Text>
                <Group gap={6}>
                  <ActionIcon variant="default" radius="xl" onClick={() => setServings(Math.max(1, s - 1))} aria-label="Fewer servings"><IconMinus size={16} /></ActionIcon>
                  <Text fw={750} miw={88} ta="center">{s} serving{s === 1 ? "" : "s"}</Text>
                  <ActionIcon variant="default" radius="xl" onClick={() => setServings(s + 1)} aria-label="More servings"><IconPlus size={16} /></ActionIcon>
                </Group>
              </Group>
              <IngredientList r={r} scale={scale} done={done} toggle={toggle} />
              <Text size="xs" c="dimmed" mt="sm">Tap an ingredient to tick it off.</Text>
            </Card>

            <Card>
              <Group justify="space-between" mb="sm">
                <Text fw={800} fz="lg">Nutrition <Text span size="sm" c="dimmed" fw={500}>per serving</Text></Text>
                {r.tags.includes("nutrition-estimated") && <Badge color="violet" leftSection={<IconSparkles size={12} />}>AI estimate</Badge>}
              </Group>
              {n.calories == null ? (
                <Stack align="flex-start" gap="xs">
                  <Text c="dimmed" size="sm">No nutrition info yet.</Text>
                  <Button size="xs" variant="light" leftSection={<IconSparkles size={14} />} loading={estimating} disabled={!settings.hasAi} onClick={estimate}>Estimate with Claude</Button>
                </Stack>
              ) : (
                <SimpleGrid cols={5} spacing="xs">
                  {[
                    ["kcal", n.calories, "orange"], ["protein", n.protein, "red"], ["carbs", n.carbs, "yellow"], ["fat", n.fat, "blue"], ["fibre", n.fiber, "teal"],
                  ].map(([k, v, c]) => (
                    <Stack key={k as string} gap={0} align="center" p="xs" style={{ borderRadius: 12, background: `var(--mantine-color-${c}-light)` }}>
                      <Text fw={850} fz="lg">{v == null ? "–" : round(v as number)}</Text>
                      <Text size="xs" c="dimmed" fw={600}>{k}{k !== "kcal" && v != null ? " g" : ""}</Text>
                    </Stack>
                  ))}
                </SimpleGrid>
              )}
            </Card>
          </Stack>
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 7 }}>
          <Card>
            <Text fw={800} fz="lg" mb="sm">Method</Text>
            <Stack gap="md">
              {r.steps.map((step, i) => (
                <Group key={i} wrap="nowrap" align="flex-start" gap="md">
                  <Box w={32} h={32} style={{ borderRadius: "50%", flex: "none", display: "grid", placeItems: "center", fontWeight: 800, background: "var(--mantine-color-orange-light)", color: "var(--mantine-color-orange-7)" }}>{i + 1}</Box>
                  <Text pt={4} lh={1.6}>{step}</Text>
                </Group>
              ))}
            </Stack>
            {r.notes && (<><Text fw={800} mt="lg" mb={4}>Notes</Text><Text c="dimmed" style={{ whiteSpace: "pre-wrap" }}>{r.notes}</Text></>)}
          </Card>
        </Grid.Col>
      </Grid>

      {cook && <CookMode r={r} scale={scale} servings={s} done={done} toggle={toggle} onClose={closeCook} />}
      <AddToPlanModal recipe={r} opened={planning} onClose={() => { setPlanning(false); reload(); }} />
      <LogModal recipe={r} opened={logging} onClose={() => setLogging(false)} />
    </>
  );
}
