// The family's shared list, its dates, and two sheets to print: one for an emergency and one for the sitter.
import { useEffect, useState } from "react";
import { ActionIcon, Badge, Box, Button, Card, Checkbox, Group, Modal, Select, SimpleGrid, Stack, Switch, Tabs, Text, TextInput, Textarea } from "@mantine/core";
import { IconPlus, IconPrinter, IconTrash, IconX } from "@tabler/icons-react";
import { call } from "../api";
import type { FamilyEvent, Member, Todo } from "../types";
import { Avatar, Empty, PageHeader, ask, attempt, navigate, query, useApp, useData } from "../ui";
import { fullDate, today } from "../util";
import { DateInput } from "./DateInput";
import { EVENT_KINDS, whenInfo } from "./homeUtil";

const memberOptions = (members: Member[]) => members.map((m) => ({ value: m.id, label: `${m.avatar} ${m.name}` }));

// ---------------- to-dos ----------------

function Todos() {
  const { members, memberById } = useApp();
  const { data, reload, setData } = useData<Todo[]>("todos.list");
  const [text, setText] = useState("");
  const [who, setWho] = useState<string | null>(null);
  const [due, setDue] = useState("");
  const todos = data ?? [];
  const open = todos.filter((t) => !t.done);
  const done = todos.filter((t) => t.done);
  const add = async () => {
    if (!text.trim()) return;
    await attempt(() => call("todos.save", { todo: { text: text.trim(), memberId: who, due: due || null } }));
    setText(""); setDue("");
    reload();
  };
  const toggle = async (t: Todo) => {
    setData(todos.map((x) => (x.id === t.id ? { ...x, done: !t.done } : x)));
    await attempt(() => call("todos.save", { todo: { id: t.id, done: !t.done } }));
    reload();
  };
  const line = (t: Todo) => {
    const w = t.done ? null : whenInfo(t.due, 2);
    return (
      <Group key={t.id} wrap="nowrap" py={7} className="hgg-row">
        <Checkbox checked={t.done} onChange={() => toggle(t)} aria-label={t.text} size="md" radius="xl" />
        <Text style={{ flex: 1, textDecoration: t.done ? "line-through" : undefined, opacity: t.done ? 0.55 : 1 }}>{t.text}</Text>
        {w && <Badge color={w.color} variant="light">{w.label}</Badge>}
        {t.memberId && <Avatar m={memberById(t.memberId)} size="sm" />}
        <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Delete: ${t.text}`} onClick={async () => { await call("todos.delete", { id: t.id }); reload(); }}><IconX size={14} /></ActionIcon>
      </Group>
    );
  };
  return (
    <Stack gap="lg">
      <Card>
        <Group align="flex-end" gap="sm">
          <TextInput style={{ flex: 1, minWidth: 200 }} size="md" placeholder="Add something to do…" value={text} onChange={(e) => setText(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <Select w={150} size="md" clearable placeholder="Anyone" value={who} onChange={setWho} data={memberOptions(members)} aria-label="Who does it" />
          <TextInput type="date" w={160} size="md" value={due} onChange={(e) => setDue(e.currentTarget.value)} aria-label="Due date" />
          <ActionIcon size={42} onClick={add} aria-label="Add to the list"><IconPlus /></ActionIcon>
        </Group>
      </Card>
      {data && todos.length === 0 ? (
        <Card><Empty emoji="✅" title="Nothing to do">Everyone in the family sees this list. Add a name when one person should do it. Add a date to get a reminder that day.</Empty></Card>
      ) : (
        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
          <Card>
            <Text fw={800} mb="xs">To do <Text span c="dimmed" fw={500}>· {open.length}</Text></Text>
            <Stack gap={0}>{open.map(line)}{open.length === 0 && <Text c="dimmed" size="sm">All done. 🎉</Text>}</Stack>
          </Card>
          {done.length > 0 && (
            <Card>
              <Group justify="space-between" mb="xs">
                <Text fw={800}>Done <Text span c="dimmed" fw={500}>· {done.length}</Text></Text>
                <Button size="compact-xs" variant="subtle" color="gray" onClick={async () => { await call("todos.clearDone"); reload(); }}>Clear</Button>
              </Group>
              <Stack gap={0}>{done.slice(0, 30).map(line)}</Stack>
            </Card>
          )}
        </SimpleGrid>
      )}
    </Stack>
  );
}

// ---------------- events ----------------

const blankEvent: FamilyEvent = { id: "", title: "", date: today(), time: "", kind: "other", yearly: false, memberId: null, notes: "" };

function EventEditor({ event, onClose }: { event: FamilyEvent; onClose: (changed: boolean) => void }) {
  const { members } = useApp();
  const [x, setX] = useState(event);
  const save = async () => {
    if (await attempt(() => call("events.save", { event: x }), "Saved")) onClose(true);
  };
  const del = async () => {
    if (!(await ask(`Delete “${event.title}”?`, undefined, "Delete"))) return;
    if (await attempt(() => call("events.delete", { id: event.id }), "Deleted")) onClose(true);
  };
  return (
    <Modal opened onClose={() => onClose(false)} title={<Text fw={800} fz="lg">{event.id ? "Edit date" : "Add a date"}</Text>}>
      <Stack>
        <TextInput label="What" placeholder={x.kind === "birthday" ? "Grandma" : "School play"} value={x.title} onChange={(e) => setX({ ...x, title: e.currentTarget.value })} data-autofocus />
        <SimpleGrid cols={2}>
          <Select label="Kind" allowDeselect={false} value={x.kind} data={EVENT_KINDS.map((k) => ({ value: k.value, label: `${k.emoji} ${k.label}` }))}
            onChange={(v) => v && setX({ ...x, kind: v as FamilyEvent["kind"], yearly: v === "birthday" ? true : x.yearly })} />
          <Select label="For (optional)" clearable placeholder="Everyone" value={x.memberId} onChange={(v) => setX({ ...x, memberId: v })} data={memberOptions(members)} />
          <DateInput label={x.kind === "birthday" ? "Date of birth, or the next birthday" : "Date"} value={x.date} onChange={(v) => setX({ ...x, date: v })} />
          <TextInput type="time" label="Time (optional)" value={x.time} onChange={(e) => setX({ ...x, time: e.currentTarget.value })} />
        </SimpleGrid>
        <Switch checked={x.yearly} onChange={(e) => setX({ ...x, yearly: e.currentTarget.checked })} label="Every year on this date" />
        <Textarea label="Notes" autosize minRows={2} value={x.notes} onChange={(e) => setX({ ...x, notes: e.currentTarget.value })} />
        <Group justify="space-between">
          {event.id ? <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={del}>Delete</Button> : <span />}
          <Group>
            <Button variant="default" onClick={() => onClose(false)}>Cancel</Button>
            <Button disabled={!x.title.trim()} onClick={save}>Save</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

/** The next day an event falls on, from today. */
function nextDate(e: FamilyEvent): string {
  if (!e.yearly) return e.date;
  const now = today();
  const thisYear = `${now.slice(0, 4)}${e.date.slice(4)}`;
  const next = thisYear >= now ? thisYear : `${Number(now.slice(0, 4)) + 1}${e.date.slice(4)}`;
  return next < e.date ? e.date : next;
}

function Events() {
  const { memberById } = useApp();
  const { data, reload } = useData<FamilyEvent[]>("events.list");
  const [editing, setEditing] = useState<FamilyEvent | null>(null);
  const all = (data ?? []).map((e) => ({ e, next: nextDate(e) })).sort((a, b) => a.next.localeCompare(b.next));
  const coming = all.filter((x) => x.next >= today());
  const past = all.filter((x) => x.next < today()).reverse();
  const card = ({ e, next }: { e: FamilyEvent; next: string }) => {
    const kind = EVENT_KINDS.find((k) => k.value === e.kind) ?? EVENT_KINDS[3];
    const w = whenInfo(next, 14);
    const age = e.kind === "birthday" && e.yearly && Number(next.slice(0, 4)) > Number(e.date.slice(0, 4)) ? Number(next.slice(0, 4)) - Number(e.date.slice(0, 4)) : null;
    return (
      <Group key={e.id} wrap="nowrap" py={8} className="hgg-row" style={{ cursor: "pointer" }} onClick={() => setEditing(e)}>
        <Text fz={24} lh={1} w={30} ta="center">{kind.emoji}</Text>
        <Box style={{ flex: 1, minWidth: 0 }}>
          <Text fw={700} truncate>{e.title}{age ? <Text span c="dimmed" fw={500}> · turns {age}</Text> : null}</Text>
          <Text size="xs" c="dimmed" truncate>{fullDate(next)}{e.time ? ` · ${e.time}` : ""}{e.notes ? ` · ${e.notes}` : ""}</Text>
        </Box>
        {e.memberId && <Avatar m={memberById(e.memberId)} size="sm" />}
        {w && next >= today() && <Badge color={w.color} variant="light">{w.label}</Badge>}
      </Group>
    );
  };
  return (
    <Stack gap="lg">
      <Group justify="space-between">
        <Text c="dimmed" size="sm">Birthdays, school dates and appointments. They show on the family calendar.</Text>
        <Button leftSection={<IconPlus size={16} />} onClick={() => setEditing(blankEvent)}>Add a date</Button>
      </Group>
      {data && all.length === 0 ? (
        <Card><Empty emoji="🎂" title="No dates yet">Add each birthday once. The app repeats a birthday every year and reminds you on the day.</Empty></Card>
      ) : (
        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
          <Card><Text fw={800} mb="xs">Coming up</Text><Stack gap={0}>{coming.map(card)}{coming.length === 0 && <Text c="dimmed" size="sm">Nothing is planned.</Text>}</Stack></Card>
          {past.length > 0 && <Card><Text fw={800} mb="xs">Past</Text><Stack gap={0}>{past.slice(0, 12).map(card)}</Stack></Card>}
        </SimpleGrid>
      )}
      {editing && <EventEditor key={editing.id || "new"} event={editing} onClose={(c) => { setEditing(null); if (c) reload(); }} />}
    </Stack>
  );
}

// ---------------- sheets ----------------

interface Field { key: string; label: string; placeholder?: string; long?: boolean }
const EMERGENCY: { title: string; fields: Field[] }[] = [
  { title: "Shut-offs", fields: [
    { key: "waterValve", label: "💧 Main water valve", placeholder: "Under the kitchen sink, blue handle" },
    { key: "gasValve", label: "🔥 Gas valve", placeholder: "Outside, left of the front door" },
    { key: "fuseBox", label: "⚡ Fuse box", placeholder: "Hallway cupboard" },
    { key: "extinguisher", label: "🧯 Fire extinguisher and first aid kit", placeholder: "Kitchen, next to the fridge" },
  ] },
  { title: "Phone numbers", fields: [
    { key: "emergency", label: "🚨 Emergency number", placeholder: "112 or 911" },
    { key: "doctor", label: "🩺 Family doctor" },
    { key: "poison", label: "☠️ Poison help line" },
    { key: "plumber", label: "🔧 Plumber" },
    { key: "electrician", label: "💡 Electrician" },
    { key: "gasCompany", label: "🔥 Gas company, for a leak" },
    { key: "neighbour", label: "🏡 A neighbour with a key" },
    { key: "insurance", label: "🛡️ Home insurance, with the policy number" },
  ] },
  { title: "Good to know", fields: [
    { key: "address", label: "📍 Our address, to read out on the phone", long: true },
    { key: "meetingPoint", label: "🚪 Where we meet outside after a fire" },
    { key: "notes", label: "📝 Anything else", long: true },
  ] },
];
const SITTER: { title: string; fields: Field[] }[] = [
  { title: "Reach us", fields: [
    { key: "parents", label: "📱 Parents' phone numbers", long: true },
    { key: "where", label: "📍 Where we are tonight" },
    { key: "backup", label: "🧑‍🤝‍🧑 If you cannot reach us, call" },
    { key: "address", label: "🏠 This address, for an emergency call", long: true },
  ] },
  { title: "The children", fields: [
    { key: "allergies", label: "⚠️ Allergies and medicine", long: true },
    { key: "food", label: "🍽️ Dinner and snacks", long: true },
    { key: "bedtime", label: "🌙 Bedtimes and the bedtime routine", long: true },
    { key: "screens", label: "📺 Screen rules" },
    { key: "comfort", label: "🧸 What helps when someone is upset" },
  ] },
  { title: "The house", fields: [
    { key: "wifi", label: "📶 Wi-Fi name and password" },
    { key: "rules", label: "🚪 House rules", long: true, placeholder: "Do not open the door. The dog stays inside." },
    { key: "pets", label: "🐾 Pets" },
    { key: "notes", label: "📝 Anything else", long: true },
  ] },
];

function Sheet({ id, title, intro, sections }: { id: "emergency" | "sitter"; title: string; intro: string; sections: typeof EMERGENCY }) {
  const { settings } = useApp();
  const { data } = useData<{ data: Record<string, string> }>("sheets.get", { id }, [id]);
  const [x, setX] = useState<Record<string, string> | null>(null);
  const [dirty, setDirty] = useState(false);
  useEffect(() => { if (data && !dirty) setX(data.data); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [data]);
  const save = async () => {
    if (await attempt(() => call("sheets.save", { id, data: x }), "Saved")) setDirty(false);
  };
  if (!x) return null;
  const set = (key: string, v: string) => { setX({ ...x, [key]: v }); setDirty(true); };
  return (
    <Stack gap="lg">
      <Group justify="space-between" className="no-print">
        <Text c="dimmed" size="sm" style={{ flex: 1, minWidth: 220 }}>{intro}</Text>
        <Group gap="xs">
          <Button variant="default" leftSection={<IconPrinter size={16} />} onClick={() => window.print()}>Print</Button>
          <Button disabled={!dirty} onClick={save}>Save</Button>
        </Group>
      </Group>
      <Card className="print-sheet">
        <Text fw={800} fz="xl" mb="md">{title}{settings.householdName ? ` · ${settings.householdName}` : ""}</Text>
        <Stack gap="lg">
          {sections.map((s) => (
            <Box key={s.title}>
              <Text fw={800} tt="uppercase" size="xs" c="dimmed" mb={6} style={{ letterSpacing: 0.6 }}>{s.title}</Text>
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
                {s.fields.map((f) => f.long
                  ? <Textarea key={f.key} label={f.label} placeholder={f.placeholder} autosize minRows={2} value={x[f.key] ?? ""} onChange={(e) => set(f.key, e.currentTarget.value)} />
                  : <TextInput key={f.key} label={f.label} placeholder={f.placeholder} value={x[f.key] ?? ""} onChange={(e) => set(f.key, e.currentTarget.value)} />)}
              </SimpleGrid>
            </Box>
          ))}
        </Stack>
      </Card>
    </Stack>
  );
}

export default function Family() {
  const [tab, setTab] = useState<string>(query("tab") || "todos");
  const pick = (t: string | null) => { if (t) { setTab(t); navigate(`/family?tab=${t}`); } };
  return (
    <>
      <div className="no-print"><PageHeader title="Family" sub="A shared list, your dates, and two sheets to print" /></div>
      <Tabs value={tab} onChange={pick} keepMounted={false} variant="pills" radius="xl">
        <Tabs.List mb="lg" className="no-print">
          <Tabs.Tab value="todos">To-do list</Tabs.Tab>
          <Tabs.Tab value="events">Dates</Tabs.Tab>
          <Tabs.Tab value="emergency">Emergency sheet</Tabs.Tab>
          <Tabs.Tab value="sitter">Sitter sheet</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="todos"><Todos /></Tabs.Panel>
        <Tabs.Panel value="events"><Events /></Tabs.Panel>
        <Tabs.Panel value="emergency">
          <Sheet id="emergency" title="🚨 Emergency sheet" sections={EMERGENCY} intro="Write down where the shut-offs are and who to call. Print the sheet and hang it inside a cupboard door." />
        </Tabs.Panel>
        <Tabs.Panel value="sitter">
          <Sheet id="sitter" title="🧸 For the sitter" sections={SITTER} intro="Everything a sitter needs for one evening. Print the sheet and leave it on the kitchen table." />
        </Tabs.Panel>
      </Tabs>
    </>
  );
}
