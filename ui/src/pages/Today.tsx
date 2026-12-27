import { Badge, Box, Button, Card, Group, Progress, RingProgress, SimpleGrid, Stack, Text, ThemeIcon, Title } from "@mantine/core";
import { IconCalendarPlus, IconCheck, IconFlame, IconPlayerPlayFilled, IconPlus, IconSparkles } from "@tabler/icons-react";
import { call } from "../api";
import type { Appliance, CalendarEvent, Chore, ChoreBoard, FoodEntry, MaintenanceTask, MealPlanEntry, PointEntry, ScheduleEntry, Summary, Targets } from "../types";
import { Avatar, Empty, MemberSwitcher, PageHeader, adultUnlocked, attempt, navigate, useApp, useData } from "../ui";
import { SLOT_EMOJI, SLOT_LABEL, addDays, daysBetween, longDate, relDay, round, today } from "../util";
import { ChoreLine, completeChore } from "./Chores";
import { TaskRow, quickDone } from "./Maintenance";
import { choresFor, dueInfo, warrantyInfo } from "./homeUtil";

const SOON: Record<string, string> = { bill: "💳", event: "📌", todo: "✅", car: "🚗", pet: "🐾", bin: "🗑️" };

/** Bills, dates, to-dos and bin days in the next seven days. */
function ComingUp() {
  const { data } = useData<CalendarEvent[]>("calendar.list", { start: today(), end: addDays(today(), 7) });
  const list = (data ?? []).filter((e) => e.kind in SOON);
  if (list.length === 0) return null;
  return (
    <Card>
      <Text fw={750} mb="sm">🗓️ Coming up</Text>
      <Stack gap={2}>
        {list.slice(0, 8).map((e, i) => (
          <Group key={i} wrap="nowrap" py={4} gap="sm" style={{ cursor: "pointer" }} onClick={() => navigate(e.link)}>
            <Text fz={20} lh={1} w={26} ta="center">{SOON[e.kind]}</Text>
            <Text style={{ flex: 1, minWidth: 0 }} truncate>{e.title}</Text>
            <Text size="sm" c={e.date === today() ? "orange" : "dimmed"} fw={e.date === today() ? 700 : 400} className="nowrap">{relDay(e.date)}</Text>
          </Group>
        ))}
      </Stack>
    </Card>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export const MACROS = [
  { k: "protein" as const, label: "Protein", color: "red.6" },
  { k: "carbs" as const, label: "Carbs", color: "yellow.6" },
  { k: "fat" as const, label: "Fat", color: "blue.6" },
];

export function NutritionSummary({ food, targets, size = 130 }: { food: FoodEntry[]; targets: Targets; size?: number }) {
  const sum = (k: "calories" | "protein" | "carbs" | "fat") => food.reduce((a, f) => a + f[k], 0);
  const cals = sum("calories");
  const pct = targets.calories ? Math.min(100, (cals / targets.calories) * 100) : 0;
  return (
    <Group gap="xl" wrap="wrap">
      <RingProgress
        size={size}
        thickness={12}
        roundCaps
        sections={[{ value: pct, color: cals > targets.calories * 1.05 ? "red" : "orange" }]}
        label={
          <Stack gap={0} align="center">
            <Text fw={850} fz={24} lh={1.1}>{round(cals)}</Text>
            <Text size="xs" c="dimmed">of {round(targets.calories)} kcal</Text>
          </Stack>
        }
      />
      <Stack gap="sm" style={{ flex: 1, minWidth: 180 }}>
        {MACROS.map((r) => {
          const v = sum(r.k);
          return (
            <Box key={r.k}>
              <Group justify="space-between" mb={4}>
                <Text size="sm" fw={700}>{r.label}</Text>
                <Text size="sm" c="dimmed">{round(v)} / {round(targets[r.k])} g</Text>
              </Group>
              <Progress value={targets[r.k] ? Math.min(100, (v / targets[r.k]) * 100) : 0} color={r.color} radius="xl" size="md" />
            </Box>
          );
        })}
      </Stack>
    </Group>
  );
}

const glass = { background: "rgba(255,255,255,.18)", color: "white" };

export default function Today() {
  const { member, members, settings } = useApp();
  const t = today();
  const sched = useData<ScheduleEntry[]>("schedule.list", { start: t, end: t });
  const plan = useData<MealPlanEntry[]>("plan.list", { start: t, end: t });
  const food = useData<FoodEntry[]>("food.list", { memberId: member?.id, start: t }, [member?.id]);
  const stats = useData<Summary>("stats.summary", { memberId: member?.id }, [member?.id]);

  const board = useData<ChoreBoard>("chores.board");
  const tasks = useData<MaintenanceTask[]>("maintenance.list");
  const appliances = useData<Appliance[]>("appliances.list");

  if (!member) return null;
  const adult = member.kind === "adult" && adultUnlocked(settings.hasPin);
  const b = board.data;
  const onBoard = b?.members.find((m) => m.memberId === member.id);
  const showChores = !!b && b.chores.some((c) => c.active) && b.members.length > 0;
  // Late tasks and tasks due this week, and warranties that end within 60 days.
  const dueTasks = (tasks.data ?? []).filter((x) => x.nextDue && daysBetween(t, x.nextDue) <= 7).slice(0, 4);
  const endingSoon = (appliances.data ?? []).filter((a) => a.warrantyUntil && daysBetween(t, a.warrantyUntil) >= 0 && daysBetween(t, a.warrantyUntil) <= 60);
  const tickChore = async (chore: Chore, memberId: string) => { if (await completeChore(chore, memberId, adult)) board.reload(); };
  const undoChore = async (p: PointEntry) => { await attempt(() => call("points.delete", { id: p.id })); board.reload(); };

  const mine = (sched.data ?? []).filter((s) => s.memberId === member.id);
  const next = mine.find((s) => s.status === "planned");
  const done = mine.filter((s) => s.status === "done");
  const myMeals = (plan.data ?? []).filter((p) => p.memberIds.length === 0 || p.memberIds.includes(member.id));

  const logPlanned = () =>
    attempt(async () => {
      const r = await call<{ logged: number }>("food.logPlanned", { memberId: member.id, date: t });
      food.reload();
      return r;
    }, "Logged today's planned meals");

  return (
    <>
      <PageHeader
        eyebrow={longDate(t)}
        title={`${greeting()}, ${member.name} ${member.avatar}`}
        sub={settings.householdName}
        right={<MemberSwitcher />}
      />

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
        <div className={next || done.length ? "hgg-hero" : "hgg-hero rest"}>
          <Stack gap="sm" pos="relative" style={{ zIndex: 1 }}>
            {next ? (
              <>
                <Badge size="lg" leftSection={<IconFlame size={14} />} style={glass}>Today's training</Badge>
                <Title order={2} fz={28} c="white">{next.workoutName}</Title>
                {next.notes && <Text c="rgba(255,255,255,.88)">{next.notes}</Text>}
                <Group mt="sm">
                  <Button size="lg" radius="xl" color="white" c="orange.8" leftSection={<IconPlayerPlayFilled size={20} />}
                    onClick={() => navigate(`/run/${next.workoutId}?schedule=${next.id}`)}>
                    Start workout
                  </Button>
                  <Button variant="subtle" color="white" c="white" radius="xl" onClick={() => navigate(`/workouts/${next.workoutId}`)}>Preview</Button>
                </Group>
              </>
            ) : done.length ? (
              <>
                <Badge size="lg" leftSection={<IconCheck size={14} />} style={glass}>Done for today</Badge>
                <Title order={2} fz={28} c="white">Nice work! 💪</Title>
                <Text c="rgba(255,255,255,.88)">{done.map((d) => d.workoutName).join(", ")} complete. Refuel with protein and sleep well.</Text>
              </>
            ) : (
              <>
                <Badge size="lg" style={glass}>Rest day</Badge>
                <Title order={2} fz={28} c="white">No workout planned</Title>
                <Text c="rgba(255,255,255,.88)">Recover, or grab a quick session. Ten minutes of swings counts.</Text>
                <Group mt="sm">
                  <Button size="md" radius="xl" color="white" c="teal.8" leftSection={<IconPlayerPlayFilled size={18} />} onClick={() => navigate("/run/wk-swing-emom")}>
                    Quick swings
                  </Button>
                  <Button variant="subtle" color="white" c="white" radius="xl" leftSection={<IconCalendarPlus size={18} />} onClick={() => navigate("/train")}>
                    Plan training
                  </Button>
                </Group>
              </>
            )}
          </Stack>
        </div>

        <Card>
          <Group justify="space-between" mb="md">
            <Text fw={750}>🍎 Nutrition today</Text>
            <Button size="compact-sm" variant="subtle" component="a" href="#/food">Food log</Button>
          </Group>
          <NutritionSummary food={food.data ?? []} targets={member.targets} />
          {myMeals.some((m) => m.recipeId) && (
            <Button mt="md" variant="light" leftSection={<IconSparkles size={16} />} onClick={logPlanned}>Log today's planned meals</Button>
          )}
        </Card>
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="lg" mt="lg">
        <Card>
          <Group justify="space-between" mb="sm">
            <Text fw={750}>🍽️ On the menu</Text>
            <Button size="compact-sm" variant="subtle" component="a" href="#/plan">Plan</Button>
          </Group>
          {myMeals.length === 0 ? (
            <Empty emoji="🥗" title="Nothing planned yet">
              <Button size="xs" leftSection={<IconPlus size={14} />} onClick={() => navigate("/plan")}>Plan meals</Button>
            </Empty>
          ) : (
            <Stack gap={4}>
              {myMeals.map((m) => (
                <a key={m.id} href={m.recipeId ? `#/recipes/${m.recipeId}` : "#/plan"}><Group wrap="nowrap" py={6}>
                  <ThemeIcon variant="light" size={40} radius="md" fz={20}>{SLOT_EMOJI[m.slot]}</ThemeIcon>
                  <Box style={{ minWidth: 0 }}>
                    <Text size="xs" fw={700} c="dimmed" tt="uppercase">{SLOT_LABEL[m.slot]}</Text>
                    <Text fw={650} truncate>{m.recipeTitle ?? m.title}</Text>
                  </Box>
                </Group></a>
              ))}
            </Stack>
          )}
        </Card>

        <Card>
          <Text fw={750} mb="md">🔥 Your momentum</Text>
          <SimpleGrid cols={2} spacing="lg">
            {[
              [stats.data?.streakWeeks ?? 0, "week streak"],
              [stats.data?.workouts7d ?? 0, "workouts · 7 days"],
              [stats.data?.swings30d ?? 0, "swings · 30 days"],
              [stats.data?.minutes30d ?? 0, "minutes · 30 days"],
            ].map(([v, k]) => (
              <Box key={k}>
                <Text fz={28} fw={850} lh={1.1} style={{ letterSpacing: "-0.03em" }}>{v}</Text>
                <Text size="xs" c="dimmed" fw={650}>{k}</Text>
              </Box>
            ))}
          </SimpleGrid>
        </Card>

        {showChores && b && (
          <Card>
            <Group justify="space-between" mb="sm">
              <Text fw={750}>⭐ Chores{onBoard && member.kind === "child" ? ` · ${onBoard.balance} points` : ""}</Text>
              <Button size="compact-sm" variant="subtle" component="a" href="#/chores">{adult && b.pending.length > 0 ? `${b.pending.length} to approve` : "Open"}</Button>
            </Group>
            {onBoard && member.kind === "child" ? (
              <Stack gap={0}>
                {choresFor(b, member.id).map((s) => <ChoreLine key={s.chore.id} s={s} onTick={() => tickChore(s.chore, member.id)} onUndo={undoChore} />)}
              </Stack>
            ) : (
              <Stack gap={6}>
                {b.members.map((mp) => {
                  const m = members.find((x) => x.id === mp.memberId);
                  if (!m) return null;
                  const list = choresFor(b, m.id).filter((s) => s.chore.frequency !== "anytime");
                  return (
                    <Group key={m.id} wrap="nowrap" py={4}>
                      <Avatar m={m} />
                      <Box style={{ flex: 1, minWidth: 0 }}>
                        <Text fw={650}>{m.name}</Text>
                        <Text size="sm" c="dimmed">{list.filter((s) => s.done).length} of {list.length} chores done</Text>
                      </Box>
                      <Text fw={800} c="orange">⭐ {mp.balance}</Text>
                    </Group>
                  );
                })}
              </Stack>
            )}
          </Card>
        )}

        {(dueTasks.length > 0 || endingSoon.length > 0) && (
          <Card>
            <Group justify="space-between" mb="xs">
              <Text fw={750}>🏠 Home</Text>
              <Button size="compact-sm" variant="subtle" component="a" href="#/home">Maintenance</Button>
            </Group>
            <Stack gap={0}>
              {dueTasks.map((x) => (
                <TaskRow key={x.id} t={x} onDone={async () => { if (await quickDone(x, member.id)) tasks.reload(); }} />
              ))}
              {endingSoon.map((a) => (
                <a key={a.id} href="#/appliances">
                  <Group wrap="nowrap" gap="sm" py={8}>
                    <Text fz={24} lh={1} w={30} ta="center">🧾</Text>
                    <Box style={{ flex: 1, minWidth: 0 }}>
                      <Text fw={650} truncate>{a.name}</Text>
                      <Badge size="sm" color="orange">{warrantyInfo(a)?.label}</Badge>
                    </Box>
                  </Group>
                </a>
              ))}
            </Stack>
            {(tasks.data ?? []).filter((x) => dueInfo(x).group === "late").length > dueTasks.length && <Text size="xs" c="dimmed" mt={4}>More tasks are late. Open Maintenance to see them.</Text>}
          </Card>
        )}

        <Card>
          <Text fw={750} mb="sm">👨‍👩‍👧‍👦 Family today</Text>
          <Stack gap={6}>
            {members.map((m) => {
              const s = (sched.data ?? []).filter((x) => x.memberId === m.id);
              const planned = s.find((x) => x.status === "planned");
              const status = s.length === 0 ? "Rest day" : planned ? planned.workoutName : "Done ✓";
              return (
                <Group key={m.id} wrap="nowrap" py={4}>
                  <Avatar m={m} />
                  <Box style={{ flex: 1, minWidth: 0 }}>
                    <Text fw={650}>{m.name}</Text>
                    <Text size="sm" c="dimmed" truncate>{status}</Text>
                  </Box>
                  {planned && (
                    <Button size="compact-sm" variant="light" leftSection={<IconPlayerPlayFilled size={12} />}
                      onClick={() => navigate(`/run/${planned.workoutId}?schedule=${planned.id}&member=${m.id}`)}>
                      Go
                    </Button>
                  )}
                </Group>
              );
            })}
          </Stack>
        </Card>
        <ComingUp />
      </SimpleGrid>
    </>
  );
}
