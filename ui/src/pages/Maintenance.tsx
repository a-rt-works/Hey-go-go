import { useEffect, useState } from "react";
import { ActionIcon, Badge, Box, Button, Card, Group, Menu, Modal, NumberInput, Select, SimpleGrid, Stack, Text, TextInput, Textarea } from "@mantine/core";
import { IconCheck, IconDots, IconPencil, IconPlus, IconTrash, IconCalendarCheck } from "@tabler/icons-react";
import { call } from "../api";
import type { Appliance, EveryUnit, MaintenanceLog, MaintenanceTask } from "../types";
import { Avatar, Empty, PageHeader, ask, attempt, navigate, query, toast, useApp, useData } from "../ui";
import { fullDate, today } from "../util";
import { DateInput } from "./DateInput";
import { TASK_CATEGORIES, TASK_TEMPLATES, dueInfo, everyLabel, taskEmoji, type TaskTemplate } from "./homeUtil";

const blankTask = (applianceId: string | null = null): MaintenanceTask => ({
  id: "", name: "", category: "General", notes: "", everyN: 6, everyUnit: "months", nextDue: today(), lastDone: null, memberId: null, applianceId,
});

function TaskEditor({ task, appliances, onClose }: { task: MaintenanceTask; appliances: Appliance[]; onClose: (changed: boolean) => void }) {
  const { members, memberById } = useApp();
  const [x, setX] = useState(task);
  const [changed, setChanged] = useState(false);
  const history = useData<MaintenanceLog[]>("maintenance.history", { taskId: task.id || "none", limit: 20 });
  const repeats = x.everyN > 0;

  const save = async () => {
    if (await attempt(() => call("maintenance.save", { task: x }), "Saved")) onClose(true);
  };
  const del = async () => {
    if (!(await ask(`Delete “${task.name}”?`, "Its history is deleted too.", "Delete"))) return;
    if (await attempt(() => call("maintenance.delete", { id: task.id }), "Deleted")) onClose(true);
  };
  const undo = async (l: MaintenanceLog) => {
    if (!(await attempt(() => call("maintenance.undo", { logId: l.id }), "Removed from the history"))) return;
    setChanged(true);
    history.reload();
    // Undo can move the due date back, so read the task again.
    const list = await call<MaintenanceTask[]>("maintenance.list");
    const fresh = list.find((t) => t.id === task.id);
    if (fresh) setX({ ...x, nextDue: fresh.nextDue, lastDone: fresh.lastDone });
  };

  return (
    <Modal opened onClose={() => onClose(changed)} size="lg" title={<Text fw={800} fz="lg">{task.id ? "Edit task" : "Add a maintenance task"}</Text>}>
      <Stack>
        <TextInput label="Task" placeholder="Change the water filter" value={x.name} onChange={(e) => setX({ ...x, name: e.currentTarget.value })} data-autofocus />
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <Select label="Category" data={Object.entries(TASK_CATEGORIES).map(([c, e]) => ({ value: c, label: `${e} ${c}` }))} value={x.category} onChange={(v) => v && setX({ ...x, category: v })} />
          <Select label="Repeats" value={repeats ? "yes" : "no"} onChange={(v) => setX({ ...x, everyN: v === "yes" ? x.everyN || 6 : 0 })}
            data={[{ value: "yes", label: "Repeats" }, { value: "no", label: "One time" }]} />
          {repeats && (
            <Group grow align="flex-end">
              <NumberInput label="Every" min={1} max={999} value={x.everyN} onChange={(v) => setX({ ...x, everyN: Math.max(1, Number(v) || 1) })} />
              <Select value={x.everyUnit} onChange={(v) => v && setX({ ...x, everyUnit: v as EveryUnit })}
                data={[{ value: "days", label: "days" }, { value: "weeks", label: "weeks" }, { value: "months", label: "months" }, { value: "years", label: "years" }]} />
            </Group>
          )}
          <DateInput label="Next due" value={x.nextDue ?? ""} onChange={(v) => setX({ ...x, nextDue: v })} />
          <Select label="Who usually does it" clearable placeholder="Anyone" value={x.memberId} onChange={(v) => setX({ ...x, memberId: v })}
            data={members.map((m) => ({ value: m.id, label: `${m.avatar} ${m.name}` }))} />
          <Select label="For appliance" clearable searchable placeholder={appliances.length ? "None" : "No appliances yet"} value={x.applianceId} onChange={(v) => setX({ ...x, applianceId: v })}
            data={appliances.map((a) => ({ value: a.id, label: a.name }))} />
        </SimpleGrid>
        <Textarea label="Notes" placeholder="Filter size, where the parts are, who to call…" autosize minRows={2} value={x.notes} onChange={(e) => setX({ ...x, notes: e.currentTarget.value })} />

        {task.id && (history.data?.length ?? 0) > 0 && (
          <Box>
            <Text fw={700} mb={4}>History</Text>
            <Stack gap={2}>
              {history.data!.map((l) => (
                <Group key={l.id} wrap="nowrap" gap="sm" py={4}>
                  <Avatar m={memberById(l.memberId ?? "")} size="sm" />
                  <Box style={{ flex: 1, minWidth: 0 }}>
                    <Text size="sm" fw={650}>{fullDate(l.date)}{l.cost != null && ` · cost ${l.cost}`}</Text>
                    {l.notes && <Text size="xs" c="dimmed">{l.notes}</Text>}
                  </Box>
                  <ActionIcon variant="subtle" color="gray" onClick={() => undo(l)} aria-label="Remove from the history"><IconTrash size={15} /></ActionIcon>
                </Group>
              ))}
            </Stack>
          </Box>
        )}

        <Group justify="space-between" mt="xs">
          {task.id ? <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={del}>Delete</Button> : <span />}
          <Group>
            <Button variant="default" onClick={() => onClose(changed)}>Cancel</Button>
            <Button disabled={!x.name.trim()} onClick={save}>Save</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Record finished work with a date, a person, a cost and notes. */
function DoneDialog({ task, onClose }: { task: MaintenanceTask; onClose: (changed: boolean) => void }) {
  const { members, member } = useApp();
  const [date, setDate] = useState(today());
  const [who, setWho] = useState<string | null>(task.memberId ?? member?.id ?? null);
  const [cost, setCost] = useState<number | string>("");
  const [notes, setNotes] = useState("");
  const save = async () => {
    const args = { id: task.id, date, memberId: who, notes, cost: cost === "" ? null : Number(cost) };
    if (await attempt(() => call("maintenance.complete", args), "Marked as done")) onClose(true);
  };
  return (
    <Modal opened onClose={() => onClose(false)} title={<Text fw={800} fz="lg">{task.name}</Text>}>
      <Stack>
        <SimpleGrid cols={2}>
          <DateInput label="Done on" value={date} onChange={setDate} />
          <Select label="Done by" clearable value={who} onChange={setWho} data={members.map((m) => ({ value: m.id, label: `${m.avatar} ${m.name}` }))} />
        </SimpleGrid>
        <NumberInput label="Cost (optional)" min={0} decimalScale={2} value={cost} onChange={setCost} />
        <Textarea label="Notes (optional)" autosize minRows={2} value={notes} onChange={(e) => setNotes(e.currentTarget.value)} />
        <Group justify="flex-end">
          <Button variant="default" onClick={() => onClose(false)}>Cancel</Button>
          <Button leftSection={<IconCheck size={16} />} onClick={save}>Mark as done</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

export function TaskRow({ t, onDone, onEdit, onDetails }: { t: MaintenanceTask; onDone: () => void; onEdit?: () => void; onDetails?: () => void }) {
  const { memberById } = useApp();
  const due = dueInfo(t);
  return (
    <Group wrap="nowrap" gap="sm" py={8}>
      <Text fz={24} lh={1} w={30} ta="center">{taskEmoji(t.category)}</Text>
      <Box style={{ flex: 1, minWidth: 0, cursor: onEdit ? "pointer" : undefined }} onClick={onEdit}>
        <Text fw={650} lineClamp={2}>{t.name}</Text>
        <Group gap={6} mt={2}>
          <Badge size="sm" color={due.color}>{due.label}</Badge>
          <Text size="xs" c="dimmed">{everyLabel(t.everyN, t.everyUnit)}{t.applianceName && ` · ${t.applianceName}`}</Text>
        </Group>
      </Box>
      <Avatar m={memberById(t.memberId ?? "")} size="sm" />
      {t.nextDue && <Button size="compact-sm" variant="light" color="teal" leftSection={<IconCheck size={14} />} onClick={onDone}>Done</Button>}
      {onDetails && (
        <Menu position="bottom-end" withinPortal>
          <Menu.Target><ActionIcon variant="subtle" color="gray" aria-label="More"><IconDots size={18} /></ActionIcon></Menu.Target>
          <Menu.Dropdown>
            {t.nextDue && <Menu.Item leftSection={<IconCalendarCheck size={16} />} onClick={onDetails}>Done, with date and cost…</Menu.Item>}
            <Menu.Item leftSection={<IconPencil size={16} />} onClick={onEdit}>Edit</Menu.Item>
          </Menu.Dropdown>
        </Menu>
      )}
    </Group>
  );
}

/** Mark a task as done today, by the person who is using the app. */
export async function quickDone(t: MaintenanceTask, memberId: string | undefined): Promise<boolean> {
  const r = await attempt(() => call<MaintenanceTask>("maintenance.complete", { id: t.id, memberId: memberId ?? null }));
  if (!r) return false;
  toast(r.nextDue ? `Done. Next: ${fullDate(r.nextDue)}` : "Done");
  return true;
}

export default function Maintenance() {
  const { member } = useApp();
  const tasks = useData<MaintenanceTask[]>("maintenance.list");
  const appliances = useData<Appliance[]>("appliances.list");
  const history = useData<MaintenanceLog[]>("maintenance.history", { limit: 8 });
  const [editing, setEditing] = useState<MaintenanceTask | null>(null);
  const [finishing, setFinishing] = useState<MaintenanceTask | null>(null);

  // "#/home?appliance=<id>" opens a new task for that appliance.
  useEffect(() => {
    const a = query("appliance");
    if (a) {
      setEditing(blankTask(a));
      navigate("/home");
    }
  }, []);

  const list = tasks.data ?? [];
  const reload = () => { tasks.reload(); history.reload(); };
  const done = async (t: MaintenanceTask) => { if (await quickDone(t, member?.id)) reload(); };
  const addTemplate = async (tpl: TaskTemplate) => {
    if (await attempt(() => call("maintenance.save", { task: { ...blankTask(), ...tpl, nextDue: null } }), `Added “${tpl.name}”`)) reload();
  };

  const groups = [
    { key: "late", title: "Late", color: "red" },
    { key: "soon", title: "Due in the next 30 days", color: "orange" },
    { key: "later", title: "Later", color: "gray" },
    { key: "done", title: "Finished one-time tasks", color: "gray" },
  ].map((g) => ({ ...g, items: list.filter((t) => dueInfo(t).group === g.key) })).filter((g) => g.items.length);
  const late = list.filter((t) => dueInfo(t).group === "late").length;
  const unused = TASK_TEMPLATES.filter((tpl) => !list.some((t) => t.name.toLowerCase() === tpl.name.toLowerCase()));

  const suggestions = unused.length > 0 && (
    <Card>
      <Text fw={800}>💡 Common tasks</Text>
      <Text size="sm" c="dimmed" mb="sm">Tap a task to add it. You can change how often it repeats.</Text>
      <Group gap={8}>
        {unused.map((tpl) => (
          <Button key={tpl.name} size="xs" variant="default" radius="xl" leftSection={<IconPlus size={13} />} onClick={() => addTemplate(tpl)}>
            {taskEmoji(tpl.category)} {tpl.name} · {everyLabel(tpl.everyN, tpl.everyUnit).toLowerCase()}
          </Button>
        ))}
      </Group>
    </Card>
  );

  return (
    <>
      <PageHeader
        title="Home maintenance"
        sub={list.length === 0 ? "Reminders for the jobs that keep your home working" : late ? `${late} task${late === 1 ? " is" : "s are"} late` : "Nothing is late"}
        right={<Button leftSection={<IconPlus size={16} />} onClick={() => setEditing(blankTask())}>Add task</Button>}
      />
      <Stack gap="lg">
        {tasks.data && list.length === 0 && (
          <Card><Empty emoji="🧰" title="No maintenance tasks yet">Add your own task, or pick from the common tasks below.</Empty></Card>
        )}
        {groups.map((g) => (
          <Card key={g.key}>
            <Group justify="space-between" mb={4}>
              <Text fw={800}>{g.title}</Text>
              <Badge color={g.color}>{g.items.length}</Badge>
            </Group>
            <Stack gap={0}>
              {g.items.map((t) => (
                <TaskRow key={t.id} t={t} onDone={() => done(t)} onEdit={() => setEditing(t)} onDetails={() => setFinishing(t)} />
              ))}
            </Stack>
          </Card>
        ))}
        {suggestions}
        {(history.data?.length ?? 0) > 0 && (
          <Card>
            <Text fw={800} mb="xs">🗒️ Recently done</Text>
            <Stack gap={4}>
              {history.data!.map((l) => (
                <Group key={l.id} justify="space-between" wrap="nowrap">
                  <Text size="sm" truncate>{l.taskName}</Text>
                  <Text size="sm" c="dimmed" className="nowrap">{fullDate(l.date)}{l.cost != null && ` · ${l.cost}`}</Text>
                </Group>
              ))}
            </Stack>
          </Card>
        )}
      </Stack>
      {editing && <TaskEditor key={editing.id || "new"} task={editing} appliances={appliances.data ?? []} onClose={(c) => { setEditing(null); if (c) reload(); }} />}
      {finishing && <DoneDialog task={finishing} onClose={(c) => { setFinishing(null); if (c) reload(); }} />}
    </>
  );
}
