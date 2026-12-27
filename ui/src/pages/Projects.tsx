// Home projects, with cost and photos, and the bin days.
import { useEffect, useState } from "react";
import { ActionIcon, Badge, Box, Button, Card, FileButton, Group, Modal, NumberInput, Select, SimpleGrid, Stack, Text, TextInput, Textarea } from "@mantine/core";
import { IconPhoto, IconPlus, IconTrash, IconX } from "@tabler/icons-react";
import { call } from "../api";
import type { Bin, Paper, Project, Provider, Settings } from "../types";
import { Empty, ask, attempt, toast, useApp, useData } from "../ui";
import { addDays, fullDate, longDate, today } from "../util";
import { base64ToBlob, money, readFile, tradeEmoji, wholeMoney } from "./homeUtil";

const STATUS: { value: Project["status"]; label: string; color: string }[] = [
  { value: "planned", label: "Planned", color: "gray" }, { value: "doing", label: "In progress", color: "orange" }, { value: "done", label: "Done", color: "teal" },
];
const blank: Project = { id: "", name: "", status: "planned", room: "", started: null, finished: null, cost: null, providerId: null, notes: "" };

/** One photo of a project. The picture loads when the card shows. */
function Photo({ paper, onRemove }: { paper: Paper; onRemove?: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let made: string | null = null;
    call<Paper>("papers.get", { id: paper.id }).then((p) => {
      if (!p.data) return;
      made = URL.createObjectURL(base64ToBlob(p.data, p.mime));
      setUrl(made);
    }).catch(() => {});
    return () => { if (made) URL.revokeObjectURL(made); };
  }, [paper.id]);
  return (
    <Box pos="relative" style={{ aspectRatio: "4 / 3", borderRadius: 10, overflow: "hidden", background: "var(--mantine-color-default-border)" }}>
      {url && <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={paper.name} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} /></a>}
      {onRemove && <ActionIcon pos="absolute" top={4} right={4} size="sm" color="dark" variant="filled" aria-label={`Remove photo ${paper.name}`} onClick={onRemove}><IconX size={12} /></ActionIcon>}
    </Box>
  );
}

function ProjectEditor({ project, photos, providers, onClose }: { project: Project; photos: Paper[]; providers: Provider[]; onClose: (changed: boolean) => void }) {
  const { settings } = useApp();
  const [x, setX] = useState(project);
  const [pics, setPics] = useState(photos);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (await attempt(() => call("projects.save", { project: x }), "Saved")) onClose(true);
  };
  const del = async () => {
    if (!(await ask(`Delete “${project.name}”?`, "The photos stay in Papers.", "Delete"))) return;
    if (await attempt(() => call("projects.delete", { id: project.id }), "Deleted")) onClose(true);
  };
  const addPhotos = async (files: File[]) => {
    setBusy(true);
    for (const f of files) {
      const picked = await attempt(() => readFile(f, 1600));
      if (!picked) continue;
      const saved = await attempt(() => call<Paper>("papers.save", { paper: { name: `${x.name}: ${picked.name.replace(/\.[^.]+$/, "")}`, category: "Home project", notes: "", expiresOn: null, projectId: project.id, fileName: picked.name, mime: picked.mime, size: picked.size, data: picked.data } }));
      if (saved) { setPics((p) => [...p, saved]); setChanged(true); }
    }
    setBusy(false);
  };
  const removePhoto = async (p: Paper) => {
    if (!(await ask("Remove this photo?", undefined, "Remove"))) return;
    await attempt(() => call("papers.delete", { id: p.id }));
    setPics(pics.filter((o) => o.id !== p.id));
    setChanged(true);
  };
  return (
    <Modal opened onClose={() => onClose(changed)} size="lg" title={<Text fw={800} fz="lg">{project.id ? "Edit project" : "Add a home project"}</Text>}>
      <Stack>
        <TextInput label="Name" placeholder="New bathroom" value={x.name} onChange={(e) => setX({ ...x, name: e.currentTarget.value })} data-autofocus />
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <Select label="Status" allowDeselect={false} value={x.status} data={STATUS.map((s) => ({ value: s.value, label: s.label }))}
            onChange={(v) => v && setX({ ...x, status: v as Project["status"], finished: v === "done" && !x.finished ? today() : x.finished })} />
          <TextInput label="Room or place" placeholder="Upstairs bathroom" value={x.room} onChange={(e) => setX({ ...x, room: e.currentTarget.value })} />
          <TextInput type="date" label="Started" value={x.started ?? ""} onChange={(e) => setX({ ...x, started: e.currentTarget.value || null })} />
          <TextInput type="date" label="Finished" value={x.finished ?? ""} onChange={(e) => setX({ ...x, finished: e.currentTarget.value || null })} />
          <NumberInput label={x.status === "done" ? "Cost" : "Cost or budget"} prefix={settings.currency} min={0} thousandSeparator value={x.cost ?? ""} onChange={(v) => setX({ ...x, cost: v === "" ? null : Number(v) })} />
          <Select label="Who does the work" clearable placeholder="We do" value={x.providerId} onChange={(v) => setX({ ...x, providerId: v })}
            data={providers.map((p) => ({ value: p.id, label: `${tradeEmoji(p.trade)} ${p.name}` }))} />
        </SimpleGrid>
        <Textarea label="Notes" placeholder="Paint colours, tile names, what is behind the wall…" autosize minRows={3} value={x.notes} onChange={(e) => setX({ ...x, notes: e.currentTarget.value })} />
        {project.id ? (
          <Box>
            <Group justify="space-between" mb={6}>
              <Text fw={700} size="sm">Photos</Text>
              <FileButton accept="image/*" multiple onChange={addPhotos}>
                {(props) => <Button size="xs" variant="light" loading={busy} leftSection={<IconPhoto size={14} />} {...props}>Add photos</Button>}
              </FileButton>
            </Group>
            {pics.length === 0
              ? <Text size="sm" c="dimmed">Take a photo before the work and after it. A photo of open walls helps you find pipes later.</Text>
              : <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="xs">{pics.map((p) => <Photo key={p.id} paper={p} onRemove={() => removePhoto(p)} />)}</SimpleGrid>}
          </Box>
        ) : <Text size="xs" c="dimmed">Save the project first. Then you can add photos.</Text>}
        <Group justify="space-between">
          {project.id ? <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={del}>Delete</Button> : <span />}
          <Group>
            <Button variant="default" onClick={() => onClose(changed)}>{changed ? "Close" : "Cancel"}</Button>
            <Button disabled={!x.name.trim()} onClick={save}>Save</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

export function ProjectsPanel({ providers }: { providers: Provider[] }) {
  const { settings } = useApp();
  const { data, reload } = useData<Project[]>("projects.list");
  const papers = useData<Paper[]>("papers.list");
  const [editing, setEditing] = useState<Project | null>(null);
  const all = data ?? [];
  const photosOf = (id: string) => (papers.data ?? []).filter((p) => p.projectId === id && p.mime.startsWith("image/"));
  const spent = all.filter((p) => p.status === "done").reduce((n, p) => n + (p.cost ?? 0), 0);
  const planned = all.filter((p) => p.status !== "done").reduce((n, p) => n + (p.cost ?? 0), 0);
  return (
    <>
      <Group justify="space-between" mb="lg">
        <Text c="dimmed" size="sm">{all.length ? `${wholeMoney(spent, settings.currency)} spent on finished projects · ${wholeMoney(planned, settings.currency)} planned` : "Renovations and repairs, with cost and photos"}</Text>
        <Button leftSection={<IconPlus size={16} />} onClick={() => setEditing(blank)}>Add project</Button>
      </Group>
      {data && all.length === 0 ? (
        <Card><Empty emoji="🔨" title="No projects yet">Record each renovation: what it cost, who did the work and how it looked. A buyer or an insurer may ask for this one day.</Empty></Card>
      ) : (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="lg">
          {all.map((p) => {
            const st = STATUS.find((s) => s.value === p.status) ?? STATUS[0];
            const pics = photosOf(p.id);
            const who = providers.find((o) => o.id === p.providerId);
            return (
              <Card key={p.id} className="hgg-hover" onClick={() => setEditing(p)}>
                {pics[0] && <Box mb="sm" style={{ pointerEvents: "none" }}><Photo paper={pics[0]} /></Box>}
                <Group justify="space-between" wrap="nowrap" align="flex-start">
                  <Box style={{ minWidth: 0 }}>
                    <Text fw={750} truncate>{p.name}</Text>
                    <Text size="sm" c="dimmed" truncate>{[p.room, p.finished ? fullDate(p.finished) : p.started ? `since ${fullDate(p.started)}` : "", who?.name].filter(Boolean).join(" · ") || "No details yet"}</Text>
                  </Box>
                  <Badge color={st.color} style={{ flexShrink: 0 }}>{st.label}</Badge>
                </Group>
                <Group justify="space-between" mt="sm">
                  <Text fw={750}>{p.cost != null ? money(p.cost, settings.currency) : ""}</Text>
                  {pics.length > 0 && <Text size="xs" c="dimmed">{pics.length} photo{pics.length === 1 ? "" : "s"}</Text>}
                </Group>
              </Card>
            );
          })}
        </SimpleGrid>
      )}
      {editing && (
        <ProjectEditor key={editing.id || "new"} project={editing} photos={photosOf(editing.id)} providers={providers}
          onClose={(c) => { setEditing(null); if (c) { reload(); papers.reload(); } }} />
      )}
    </>
  );
}

// ---------------- bin days ----------------

/** The next day a bin is collected, from today. */
export function nextCollection(b: Bin): string | null {
  if (!b.next) return null;
  const step = 7 * Math.max(1, b.everyWeeks);
  let d = b.next;
  const now = today();
  while (d < now) d = addDays(d, step);
  while (addDays(d, -step) >= now) d = addDays(d, -step);
  return d;
}

export function BinsPanel() {
  const { settings, refresh } = useApp();
  const [bins, setBins] = useState<Bin[]>(settings.notifications.bins ?? []);
  const [time, setTime] = useState(settings.notifications.binsTime || "19:00");
  const [dirty, setDirty] = useState(false);
  const change = (i: number, p: Partial<Bin>) => { setBins(bins.map((b, j) => (j === i ? { ...b, ...p } : b))); setDirty(true); };
  const save = async () => {
    const clean = bins.filter((b) => b.name.trim() && b.next);
    const next: Settings = { ...settings, notifications: { ...settings.notifications, bins: clean, binsTime: time } };
    if (await attempt(() => call("settings.save", { settings: next }), "Saved")) { setBins(clean); setDirty(false); refresh(); }
  };
  const add = (name: string) => { setBins([...bins, { name, next: today(), everyWeeks: 1 }]); setDirty(true); };
  return (
    <Card maw={720}>
      <Text fw={800} mb={4}>🗑️ Bin days</Text>
      <Text size="sm" c="dimmed" mb="md">Enter one collection day for each bin. The app works out the next days. It reminds you the evening before.</Text>
      <Stack gap="xs">
        {bins.map((b, i) => {
          const next = nextCollection(b);
          return (
            <Group key={i} align="flex-end" gap="xs">
              <TextInput style={{ flex: 1, minWidth: 140 }} label={i === 0 ? "Bin" : undefined} placeholder="Recycling" value={b.name} onChange={(e) => change(i, { name: e.currentTarget.value })} />
              <TextInput type="date" w={160} label={i === 0 ? "A collection day" : undefined} value={b.next} onChange={(e) => change(i, { next: e.currentTarget.value })} />
              <Select w={160} label={i === 0 ? "How often" : undefined} allowDeselect={false} value={String(b.everyWeeks)} onChange={(v) => v && change(i, { everyWeeks: Number(v) })}
                data={[{ value: "1", label: "Every week" }, { value: "2", label: "Every 2 weeks" }, { value: "3", label: "Every 3 weeks" }, { value: "4", label: "Every 4 weeks" }]} />
              <ActionIcon variant="subtle" color="gray" size="lg" aria-label={`Remove ${b.name || "this bin"}`} onClick={() => { setBins(bins.filter((_, j) => j !== i)); setDirty(true); }}><IconX size={16} /></ActionIcon>
              {next && !dirty && <Text size="xs" c="dimmed" w="100%">Next: {longDate(next)}</Text>}
            </Group>
          );
        })}
      </Stack>
      <Group gap="xs" mt="md">
        {["Rubbish", "Recycling", "Garden waste", "Glass"].filter((n) => !bins.some((b) => b.name === n)).map((n) => (
          <Button key={n} size="compact-sm" variant="light" leftSection={<IconPlus size={12} />} onClick={() => add(n)}>{n}</Button>
        ))}
        <Button size="compact-sm" variant="subtle" onClick={() => add("")}>Other bin</Button>
      </Group>
      <Group justify="space-between" align="flex-end" mt="lg">
        <TextInput type="time" w={140} label="Remind the evening before, at" value={time} onChange={(e) => { setTime(e.currentTarget.value); setDirty(true); }} />
        <Button disabled={!dirty} onClick={() => { if (bins.some((b) => b.name.trim() && !b.next)) return toast("Give each bin a collection day", true); save(); }}>Save</Button>
      </Group>
    </Card>
  );
}
