import { useMemo, useState } from "react";
import {
  ActionIcon, Badge, Box, Button, Card, Group, Menu, Modal, SegmentedControl, Select, SimpleGrid, Stack, Switch, Tabs, Text, TextInput,
} from "@mantine/core";
import {
  IconBarbell, IconCalendarPlus, IconCheck, IconChevronLeft, IconChevronRight, IconClock, IconDots, IconPlayerPlayFilled, IconPlus,
  IconSearch, IconSparkles, IconTrash, IconX,
} from "@tabler/icons-react";
import { call } from "../api";
import type { Exercise, ScheduleEntry, Workout } from "../types";
import { Empty, MemberSwitcher, PageHeader, attempt, navigate, useApp, useData } from "../ui";
import { addDays, dayName, parseDate, today, weekStart } from "../util";
import { DateInput } from "./DateInput";
import { FOCUS_COLOR, focusLabel, sportIcon } from "./workoutUtil";

function GenerateModal({ opened, onClose }: { opened: boolean; onClose: (changed: boolean) => void }) {
  const { member } = useApp();
  const [weeks, setWeeks] = useState("4");
  const [days, setDays] = useState("3");
  const [level, setLevel] = useState("beginner");
  const [sport, setSport] = useState("kettlebell");
  const [restDays, setRestDays] = useState(false);
  const [start, setStart] = useState(today());
  const [busy, setBusy] = useState(false);
  const kid = member?.kind === "child";
  const go = async () => {
    setBusy(true);
    const r = await attempt(() => call<ScheduleEntry[]>("schedule.generate", { memberId: member!.id, startDate: start, weeks: Number(weeks), daysPerWeek: Number(days), level, sport, restDays, replace: true }));
    setBusy(false);
    if (r) onClose(true);
  };
  return (
    <Modal opened={opened} onClose={() => onClose(false)} title={<Text fw={800} fz="lg">Build {member?.name}'s plan</Text>}>
      <Stack>
        <SegmentedControl fullWidth value={sport} onChange={(v) => { setSport(v); setRestDays(v !== "kettlebell"); }}
          data={[{ value: "kettlebell", label: "🔔 Kettlebells" }, { value: "cycling", label: "🚴 Cycling" }, { value: "mixed", label: "Both" }]} />
        <Text size="sm" c="dimmed">
          {sport === "cycling"
            ? kid
              ? "Easy family bike rides at the kids' pace."
              : "Intervals, steady rides and a weekly long ride. It runs in 4-week waves: base, build, push, then recover."
            : sport === "mixed"
              ? "Kettlebell and cycling days take turns through the week, with the long ride last."
              : kid
                ? "A fun rotation of bodyweight games and circuits, with light-bell options for teens."
                : "A kettlebell rotation of strength, swing conditioning and mobility. It runs in 4-week waves: find your weights, build, push, then deload."}
        </Text>
        <DateInput label="Start" value={start} onChange={setStart} />
        <Box>
          <Text size="sm" fw={600} mb={6}>Days per week</Text>
          <SegmentedControl fullWidth value={days} onChange={setDays} data={["2", "3", "4", "5"]} />
        </Box>
        <Box>
          <Text size="sm" fw={600} mb={6}>Length</Text>
          <SegmentedControl fullWidth value={weeks} onChange={setWeeks} data={[{ value: "1", label: "1 wk" }, { value: "2", label: "2 wks" }, { value: "4", label: "4 wks" }, { value: "8", label: "8 wks" }]} />
        </Box>
        {!kid && (
          <Box>
            <Text size="sm" fw={600} mb={6}>Experience</Text>
            <SegmentedControl fullWidth value={level} onChange={setLevel} data={[{ value: "beginner", label: "Just starting" }, { value: "intermediate", label: "Comfortable" }]} />
          </Box>
        )}
        <Switch label="Add rest days on the other days" checked={restDays} onChange={(e) => setRestDays(e.currentTarget.checked)} />
        <Text size="xs" c="dimmed">Planned workouts in this range are replaced. Completed ones stay.</Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={() => onClose(false)}>Cancel</Button>
          <Button loading={busy} leftSection={<IconSparkles size={16} />} onClick={go}>Build plan</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

export function ScheduleModal({ workouts, opened, onClose, workoutId, date: initialDate }: { workouts: Workout[]; opened: boolean; onClose: (changed: boolean) => void; workoutId?: string; date?: string }) {
  const { member, members } = useApp();
  const [date, setDate] = useState(initialDate ?? today());
  const [wid, setWid] = useState<string | null>(workoutId ?? null);
  const [who, setWho] = useState<string[]>(member ? [member.id] : []);
  const save = async () => {
    const ok = await attempt(async () => { for (const m of who) await call("schedule.save", { entry: { memberId: m, date, workoutId: wid } }); return true; }, "Scheduled");
    if (ok) onClose(true);
  };
  return (
    <Modal opened={opened} onClose={() => onClose(false)} title={<Text fw={800} fz="lg">Schedule a workout</Text>}>
      <Stack>
        <Select label="Workout" searchable value={wid} onChange={setWid} data={workouts.map((w) => ({ value: w.id, label: w.name }))} />
        <DateInput label="Day" value={date} onChange={setDate} />
        <Box>
          <Text size="sm" fw={600} mb={6}>For</Text>
          <Group gap={6}>
            {members.map((m) => {
              const on = who.includes(m.id);
              return <Button key={m.id} size="compact-md" radius="xl" variant={on ? "light" : "default"} onClick={() => setWho(on ? who.filter((x) => x !== m.id) : [...who, m.id])}>{m.avatar} {m.name}</Button>;
            })}
          </Group>
        </Box>
        <Group justify="flex-end">
          <Button variant="default" onClick={() => onClose(false)}>Cancel</Button>
          <Button disabled={!wid || who.length === 0} onClick={save}>Schedule</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function Schedule({ workouts }: { workouts: Workout[] }) {
  const { member } = useApp();
  const [start, setStart] = useState(weekStart(today()));
  const end = addDays(start, 13);
  const sched = useData<ScheduleEntry[]>("schedule.list", { start, end, memberId: member?.id }, [member?.id]);
  const [gen, setGen] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const days = Array.from({ length: 14 }, (_, i) => addDays(start, i));
  const wmap = new Map(workouts.map((w) => [w.id, w]));

  const setStatus = async (e: ScheduleEntry, status: ScheduleEntry["status"]) => {
    await call("schedule.save", { entry: { ...e, status } });
    sched.reload();
  };

  return (
    <>
      <Group justify="space-between" mb="md" wrap="wrap">
        <Group gap="xs">
          <ActionIcon size="lg" variant="default" onClick={() => setStart(addDays(start, -7))} aria-label="Earlier"><IconChevronLeft size={18} /></ActionIcon>
          <Button variant="default" onClick={() => setStart(weekStart(today()))}>Now</Button>
          <ActionIcon size="lg" variant="default" onClick={() => setStart(addDays(start, 7))} aria-label="Later"><IconChevronRight size={18} /></ActionIcon>
        </Group>
        <Group gap="xs">
          <Button variant="default" leftSection={<IconCalendarPlus size={16} />} onClick={() => setAdding(today())}>Add workout</Button>
          <Button leftSection={<IconSparkles size={16} />} onClick={() => setGen(true)}>Build a plan</Button>
        </Group>
      </Group>
      {sched.data && sched.data.length === 0 && (
        <Card mb="md"><Empty emoji="🗓️" title={`No training planned for ${member?.name}`}>Build a plan and Hey Go Go schedules a balanced kettlebell rotation for you.</Empty></Card>
      )}
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
        {days.map((d) => {
          const list = (sched.data ?? []).filter((s) => s.date === d);
          const isToday = d === today();
          const past = d < today();
          return (
            <Card key={d} padding="sm" style={isToday ? { borderColor: "var(--mantine-color-orange-6)" } : past ? { opacity: 0.75 } : undefined}>
              <Group wrap="nowrap" align="flex-start">
                <Stack gap={0} align="center" w={50} py={4} style={{ borderRadius: 12, background: isToday ? "var(--mantine-color-orange-light)" : "var(--mantine-color-default-hover)", flex: "none" }}>
                  <Text fz={11} fw={800} tt="uppercase" c={isToday ? "orange" : "dimmed"}>{dayName(d)}</Text>
                  <Text fz={20} fw={850} lh={1.2}>{parseDate(d).getDate()}</Text>
                </Stack>
                <Stack gap={6} style={{ flex: 1, minWidth: 0 }}>
                  {list.length === 0 && (
                    <Group justify="space-between" h={44}>
                      <Text c="dimmed" size="sm">Rest & recover</Text>
                      <ActionIcon variant="subtle" color="gray" onClick={() => setAdding(d)} aria-label="Add"><IconPlus size={16} /></ActionIcon>
                    </Group>
                  )}
                  {list.map((e) => {
                    const w = wmap.get(e.workoutId);
                    return (
                      <Group key={e.id} wrap="nowrap" gap="sm">
                        <Box style={{ flex: 1, minWidth: 0, cursor: "pointer" }} onClick={() => navigate(`/workouts/${e.workoutId}`)}>
                          <Group gap={6} wrap="nowrap">
                            <Box w={9} h={9} style={{ borderRadius: 9, flex: "none", background: `var(--mantine-color-${FOCUS_COLOR[w?.focus ?? "mixed"]}-6)` }} />
                            <Text fw={700} truncate>{e.workoutName}</Text>
                          </Group>
                          {e.notes && <Text size="xs" c="dimmed" lineClamp={1}>{e.notes}</Text>}
                        </Box>
                        {e.status === "done" ? (
                          <Badge color="teal" leftSection={<IconCheck size={12} />}>Done</Badge>
                        ) : e.status === "skipped" ? (
                          <Badge color="gray">Skipped</Badge>
                        ) : (
                          <ActionIcon size="lg" radius="xl" onClick={() => navigate(`/run/${e.workoutId}?schedule=${e.id}`)} aria-label="Start"><IconPlayerPlayFilled size={16} /></ActionIcon>
                        )}
                        <Menu position="bottom-end">
                          <Menu.Target><ActionIcon variant="subtle" color="gray"><IconDots size={16} /></ActionIcon></Menu.Target>
                          <Menu.Dropdown>
                            {e.status !== "done" && <Menu.Item leftSection={<IconCheck size={15} />} onClick={() => setStatus(e, "done")}>Mark done</Menu.Item>}
                            {e.status === "planned" ? (
                              <Menu.Item leftSection={<IconX size={15} />} onClick={() => setStatus(e, "skipped")}>Skip</Menu.Item>
                            ) : (
                              <Menu.Item onClick={() => setStatus(e, "planned")}>Back to planned</Menu.Item>
                            )}
                            <Menu.Item color="red" leftSection={<IconTrash size={15} />} onClick={async () => { await call("schedule.delete", { id: e.id }); sched.reload(); }}>Remove</Menu.Item>
                          </Menu.Dropdown>
                        </Menu>
                      </Group>
                    );
                  })}
                </Stack>
              </Group>
            </Card>
          );
        })}
      </SimpleGrid>
      <GenerateModal opened={gen} onClose={(c) => { setGen(false); if (c) sched.reload(); }} />
      {adding && <ScheduleModal workouts={workouts} opened date={adding} onClose={(c) => { setAdding(null); if (c) sched.reload(); }} />}
    </>
  );
}

export function WorkoutCard({ w }: { w: Workout }) {
  const color = FOCUS_COLOR[w.focus] ?? "orange";
  return (
    <Card className="hgg-hover" onClick={() => navigate(`/workouts/${w.id}`)} style={{ borderTop: `4px solid var(--mantine-color-${color}-6)` }}>
      <Stack gap="xs">
        <Group gap={6}>
          <Badge color={color}>{focusLabel(w.focus)}</Badge>
          <Badge color="gray" leftSection={<IconClock size={12} />}>{w.estMinutes} min</Badge>
          {w.kidFriendly && <Badge color="teal">Family</Badge>}
        </Group>
        <Text fw={800} fz="lg" lh={1.2}>{sportIcon(w.sport)} {w.name}</Text>
        <Text size="sm" c="dimmed" lineClamp={2}>{w.description}</Text>
        <Text size="xs" c="dimmed" fw={600}>{w.level} · {w.blocks.length} block{w.blocks.length === 1 ? "" : "s"}</Text>
      </Stack>
    </Card>
  );
}

function Library({ workouts }: { workouts: Workout[] }) {
  const [sport, setSport] = useState("all");
  const [focus, setFocus] = useState("all");
  const focuses = sport === "cycling"
    ? ["all", "hiit", "endurance", "threshold", "recovery", "rest", "family"]
    : sport === "kettlebell" ? ["all", "strength", "conditioning", "mobility", "family"] : sport === "pilates" ? ["all"] : ["all", "family"];
  const list = workouts.filter((w) =>
    (sport === "all" || (w.sport ?? "kettlebell") === sport) &&
    (focus === "all" || (focus === "family" ? w.kidFriendly : w.focus === focus)));
  return (
    <>
      <Group justify="space-between" mb="md">
        <Group gap="sm">
          <SegmentedControl value={sport} onChange={(v) => { setSport(v); setFocus("all"); }}
            data={[{ value: "all", label: "All" }, { value: "kettlebell", label: "🔔 Kettlebell" }, { value: "cycling", label: "🚴 Cycling" }, { value: "pilates", label: "🧘 Pilates" }]} />
          {focuses.length > 1 && <SegmentedControl value={focuses.includes(focus) ? focus : "all"} onChange={setFocus}
            data={focuses.map((f) => ({ value: f, label: f === "all" ? "Any focus" : f === "family" ? "Family" : focusLabel(f).replace(/^./, (c) => c.toUpperCase()) }))} />}
        </Group>
        <Button variant="default" leftSection={<IconPlus size={16} />} onClick={() => navigate("/workouts/new")}>Create workout</Button>
      </Group>
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="lg">
        {list.map((w) => <WorkoutCard key={w.id} w={w} />)}
      </SimpleGrid>
    </>
  );
}

function Exercises() {
  const { data } = useData<Exercise[]>("exercises.list");
  const [q, setQ] = useState("");
  const [kb, setKb] = useState("all");
  const list = useMemo(() => (data ?? []).filter((e) => (kb === "all" || e.equipment === kb) && (e.name.toLowerCase().includes(q.toLowerCase()) || e.primary.includes(q.toLowerCase()))), [data, q, kb]);
  return (
    <>
      <Group mb="md">
        <TextInput style={{ flex: 1 }} leftSection={<IconSearch size={17} />} placeholder="Search exercises or muscles" value={q} onChange={(e) => setQ(e.currentTarget.value)} />
        <SegmentedControl value={kb} onChange={setKb}
          data={[{ value: "all", label: "All" }, { value: "kettlebell", label: "🔔 Kettlebell" }, { value: "bodyweight", label: "🤸 Bodyweight" }, { value: "bike", label: "🚴 Bike" }, { value: "mat", label: "🧘 Pilates" }]} />
      </Group>
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
        {list.map((e) => (
          <Card key={e.id} padding="md">
            <Group justify="space-between" wrap="nowrap" mb={6}>
              <Text fw={750}>{e.equipment === "kettlebell" ? "🔔" : e.equipment === "bike" ? "🚴" : e.equipment === "mat" ? "🧘" : e.equipment === "none" ? "😴" : "🤸"} {e.name}</Text>
              {e.kidFriendly && <Badge color="teal" size="sm">Kids</Badge>}
            </Group>
            <Group gap={4} mb={6}>
              <Badge size="sm" color="orange">{e.primary}</Badge>
              <Badge size="sm" color="gray">{e.difficulty}</Badge>
            </Group>
            <Text size="sm" c="dimmed" lineClamp={4}>{e.description}</Text>
            {e.notes && <Text size="xs" mt={6} c="orange.8">💡 {e.notes}</Text>}
          </Card>
        ))}
      </SimpleGrid>
    </>
  );
}

export default function Train() {
  const workouts = useData<Workout[]>("workouts.list");
  return (
    <>
      <PageHeader title="Training" sub="Kettlebell plans for the grown-ups, games for the kids" right={<MemberSwitcher />} />
      <Tabs defaultValue="schedule" variant="pills" radius="xl">
        <Tabs.List mb="lg">
          <Tabs.Tab value="schedule" leftSection={<IconCalendarPlus size={16} />}>Schedule</Tabs.Tab>
          <Tabs.Tab value="library" leftSection={<IconBarbell size={16} />}>Workouts</Tabs.Tab>
          <Tabs.Tab value="exercises">Exercises</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="schedule"><Schedule workouts={workouts.data ?? []} /></Tabs.Panel>
        <Tabs.Panel value="library"><Library workouts={workouts.data ?? []} /></Tabs.Panel>
        <Tabs.Panel value="exercises"><Exercises /></Tabs.Panel>
      </Tabs>
    </>
  );
}
