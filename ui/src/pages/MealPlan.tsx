import { useMemo, useState } from "react";
import { ActionIcon, Avatar as MAvatar, Box, Button, Card, Group, Modal, NumberInput, ScrollArea, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { IconChevronLeft, IconChevronRight, IconCopy, IconPlus, IconSearch, IconShoppingCart, IconTrash } from "@tabler/icons-react";
import { call } from "../api";
import type { MealPlanEntry, Recipe, Slot } from "../types";
import { Avatar, PageHeader, attempt, navigate, useApp, useData } from "../ui";
import { SLOTS, SLOT_EMOJI, SLOT_LABEL, addDays, dayLabel, dayName, parseDate, today, weekDays, weekStart } from "../util";
import { recipeEmoji } from "./Recipes";

export interface Editing { entry: Partial<MealPlanEntry>; date: string; slot: Slot }

export function PlanModal({ editing, recipes, onClose }: { editing: Editing | null; recipes: Recipe[]; onClose: (changed: boolean) => void }) {
  const { members } = useApp();
  const e = editing?.entry ?? {};
  const [q, setQ] = useState("");
  const [recipeId, setRecipeId] = useState<string | null>(e.recipeId ?? null);
  const [title, setTitle] = useState(e.title ?? "");
  const [servings, setServings] = useState<number>(e.servings ?? Math.max(members.length, 1));
  const [who, setWho] = useState<string[]>(e.memberIds ?? []);

  const list = recipes.filter((r) => {
    const s = q.toLowerCase();
    if (!s) return editing?.slot === "breakfast" ? r.tags.includes("breakfast") || r.favorite : editing?.slot === "snack" ? r.tags.includes("snack") : true;
    return r.title.toLowerCase().includes(s) || r.tags.some((t) => t.includes(s));
  });

  if (!editing) return null;
  const save = async () => {
    const r = recipes.find((x) => x.id === recipeId);
    const ok = await attempt(() =>
      call("plan.save", { entry: { ...e, date: editing.date, slot: editing.slot, recipeId, title: r?.title ?? title, servings, memberIds: who } }),
    );
    if (ok) onClose(true);
  };
  const del = async () => {
    await attempt(() => call("plan.delete", { id: e.id }));
    onClose(true);
  };

  return (
    <Modal opened onClose={() => onClose(false)} size="lg"
      title={<Text fw={800} fz="lg">{SLOT_EMOJI[editing.slot]} {SLOT_LABEL[editing.slot]} · {dayLabel(editing.date)}</Text>}>
      <Stack>
        <TextInput leftSection={<IconSearch size={17} />} placeholder="Search your recipes" value={q} onChange={(ev) => setQ(ev.currentTarget.value)} autoFocus />
        <ScrollArea.Autosize mah={280} type="auto">
          <Stack gap={4}>
            {list.map((r) => {
              const on = recipeId === r.id;
              return (
                <UnstyledButton key={r.id} onClick={() => { setRecipeId(on ? null : r.id); if (!on) setTitle(""); }}
                  p={6} style={{ borderRadius: 12, border: `1.5px solid ${on ? "var(--mantine-color-orange-6)" : "transparent"}`, background: on ? "var(--mantine-color-orange-light)" : undefined }}>
                  <Group wrap="nowrap">
                    <MAvatar src={r.imageUrl || null} radius="md" size={44}>{recipeEmoji(r)}</MAvatar>
                    <Box style={{ minWidth: 0 }}>
                      <Text fw={650} truncate>{r.title}</Text>
                      <Text size="xs" c="dimmed">{r.nutrition.calories ? `${Math.round(r.nutrition.calories)} kcal · ` : ""}serves {r.servings}</Text>
                    </Box>
                  </Group>
                </UnstyledButton>
              );
            })}
          </Stack>
        </ScrollArea.Autosize>
        <TextInput label="…or just write something" placeholder="Leftovers, eating out, cereal…" value={title}
          onChange={(ev) => { setTitle(ev.currentTarget.value); if (ev.currentTarget.value) setRecipeId(null); }} />
        <NumberInput label="Servings to cook" value={servings} min={1} onChange={(v) => setServings(Number(v) || 1)} />
        <Box>
          <Text size="sm" fw={600} mb={6}>Who's eating? <Text span size="xs" c="dimmed">(none selected = everyone)</Text></Text>
          <Group gap={6}>
            {members.map((m) => {
              const on = who.includes(m.id);
              return (
                <Button key={m.id} size="compact-md" radius="xl" variant={on ? "light" : "default"} leftSection={<Avatar m={m} size={22} />}
                  onClick={() => setWho(on ? who.filter((x) => x !== m.id) : [...who, m.id])}>{m.name}</Button>
              );
            })}
          </Group>
        </Box>
        <Group justify="space-between" mt="sm">
          {e.id ? <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={del}>Remove</Button> : <span />}
          <Group>
            <Button variant="default" onClick={() => onClose(false)}>Cancel</Button>
            <Button disabled={!recipeId && !title.trim()} onClick={save}>Save</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

export default function MealPlan() {
  const { memberById } = useApp();
  const [start, setStart] = useState(weekStart(today()));
  const end = addDays(start, 6);
  const plan = useData<MealPlanEntry[]>("plan.list", { start, end });
  const recipes = useData<Recipe[]>("recipes.list");
  const [editing, setEditing] = useState<Editing | null>(null);
  const days = weekDays(start);
  const kcal = useMemo(() => {
    const byId = new Map((recipes.data ?? []).map((r) => [r.id, r]));
    return (d: string) =>
      (plan.data ?? []).filter((p) => p.date === d && p.recipeId)
        .reduce((a, p) => a + (byId.get(p.recipeId!)?.nutrition.calories ?? 0), 0);
  }, [plan.data, recipes.data]);

  const rangeLabel = `${parseDate(start).toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${parseDate(end).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;

  const copyLast = () => attempt(async () => {
    const r = await call<{ copied: number }>("plan.copyWeek", { from: addDays(start, -7), to: start });
    plan.reload();
    return r;
  }, "Copied last week's meals");
  const shop = async () => {
    const ok = await attempt(() => call("shopping.generate", { start, end }), "Shopping list updated");
    if (ok) navigate("/shopping");
  };

  return (
    <>
      <PageHeader
        title="Meal plan"
        sub={rangeLabel}
        right={
          <Group gap="xs">
            <ActionIcon size="lg" variant="default" onClick={() => setStart(addDays(start, -7))} aria-label="Previous week"><IconChevronLeft size={18} /></ActionIcon>
            <Button variant="default" onClick={() => setStart(weekStart(today()))}>This week</Button>
            <ActionIcon size="lg" variant="default" onClick={() => setStart(addDays(start, 7))} aria-label="Next week"><IconChevronRight size={18} /></ActionIcon>
            <Button variant="light" leftSection={<IconCopy size={16} />} onClick={copyLast}>Copy last week</Button>
            <Button leftSection={<IconShoppingCart size={16} />} onClick={shop}>Make shopping list</Button>
          </Group>
        }
      />
      <div className="hgg-week-wrap"><div className="hgg-week">
        {days.map((d) => {
          const isToday = d === today();
          const k = kcal(d);
          return (
            <Card key={d} padding="sm" style={isToday ? { borderColor: "var(--mantine-color-orange-6)", boxShadow: "0 0 0 3px var(--mantine-color-orange-light)" } : undefined}>
              <Group justify="space-between" align="baseline" mb={8} px={4} gap={4}>
                <Text fw={800} c={isToday ? "orange" : undefined}>{dayName(d)} <Text span fw={500} c="dimmed">{parseDate(d).getDate()}</Text></Text>
                {k > 0 && <Text size="xs" c="dimmed" className="nowrap">{Math.round(k)} kcal</Text>}
              </Group>
              <div className="hgg-day-slots" style={{ display: "grid", gap: 6 }}>
                {SLOTS.map((slot) => {
                  const entries = (plan.data ?? []).filter((p) => p.date === d && p.slot === slot);
                  return (
                    <div key={slot} className="hgg-slot" onClick={() => setEditing({ entry: {}, date: d, slot })}>
                      <Group justify="space-between" gap={2}>
                        <Text fz={10.5} fw={800} c="dimmed" tt="uppercase" style={{ letterSpacing: "0.06em" }}>{SLOT_LABEL[slot]}</Text>
                        {entries.length === 0 && <IconPlus size={13} color="var(--mantine-color-dimmed)" />}
                      </Group>
                      {entries.map((e) => (
                        <Group key={e.id} gap={6} wrap="nowrap" mt={4}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            if (e.recipeId) navigate(`/recipes/${e.recipeId}?plan=${e.id}&date=${d}`);
                            else setEditing({ entry: e, date: d, slot });
                          }}>
                          {e.recipeImage ? <MAvatar src={e.recipeImage} radius="sm" size={26} /> : <Text fz={16}>{e.recipeId ? recipeEmoji({ tags: [], title: e.recipeTitle ?? "" }) : "📝"}</Text>}
                          <Text fz={13} fw={650} lh={1.25} lineClamp={2} style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{e.recipeTitle ?? e.title}</Text>
                          {e.memberIds.length > 0 && (
                            <MAvatar.Group spacing={6}>
                              {e.memberIds.slice(0, 3).map((id) => <Avatar key={id} m={memberById(id)} size={18} />)}
                            </MAvatar.Group>
                          )}
                        </Group>
                      ))}
                    </div>
                  );
                })}
              </div>
            </Card>
          );
        })}
      </div></div>
      {editing && (
        <PlanModal key={`${editing.date}-${editing.slot}-${editing.entry.id ?? "new"}`} editing={editing} recipes={recipes.data ?? []}
          onClose={(changed) => { setEditing(null); if (changed) plan.reload(); }} />
      )}
    </>
  );
}
