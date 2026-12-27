import { useEffect, useState } from "react";
import {
  ActionIcon, Alert, Badge, Box, Button, Card, Chip, FileButton, Group, Loader, Modal, NumberInput, Select, SimpleGrid, Stack, Text, TextInput, Textarea,
} from "@mantine/core";
import { IconBolt, IconDownload, IconPaperclip, IconPlus, IconSearch, IconTool, IconTrash } from "@tabler/icons-react";
import { call } from "../api";
import type { Appliance, DocKind, Fuel, HomeDocument, MaintenanceTask } from "../types";
import { Empty, PageHeader, ask, attempt, navigate, toast, useData } from "../ui";
import { parseDate, fmtDate } from "../util";
import {
  APPLIANCE_CATEGORIES, DOC_KINDS, FUELS, ageYears, applianceInfo, base64ToBlob, burnsFuel, docKind, dueInfo, fileSize, readFile, replacementNote,
  warrantyInfo, type PickedFile,
} from "./homeUtil";

const blank: Appliance = {
  id: "", name: "", category: "Other", brand: "", model: "", serial: "", location: "", fuel: "electric",
  purchaseDate: null, price: null, vendor: "", warrantyUntil: null, notes: "", documents: [],
};

const addYears = (date: string, years: number) => {
  const d = parseDate(date);
  d.setFullYear(d.getFullYear() + years);
  return fmtDate(d);
};

/** Show a stored photo or PDF, with a button to save a copy. */
function DocViewer({ doc, onClose }: { doc: HomeDocument; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let made: string | null = null;
    attempt(() => call<HomeDocument>("documents.get", { id: doc.id })).then((d) => {
      if (!d) return onClose();
      made = URL.createObjectURL(base64ToBlob(d.data, d.mime));
      setUrl(made);
    });
    return () => { if (made) URL.revokeObjectURL(made); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);
  const image = doc.mime.startsWith("image/");
  return (
    <Modal opened onClose={onClose} size="xl" zIndex={400} title={<Text fw={800}>{docKind(doc.kind).emoji} {doc.name}</Text>}>
      {!url ? <Group justify="center" py="xl"><Loader color="orange" type="dots" /></Group> : (
        <Stack>
          {image
            ? <img src={url} alt={doc.name} style={{ maxWidth: "100%", maxHeight: "70vh", objectFit: "contain", borderRadius: 12 }} />
            : doc.mime === "application/pdf"
              ? <iframe src={url} title={doc.name} style={{ width: "100%", height: "70vh", border: 0, borderRadius: 12 }} />
              : <Text c="dimmed">The app cannot show this kind of file. Save a copy to open it.</Text>}
          <Group justify="flex-end">
            <Button component="a" href={url} download={doc.name} variant="default" leftSection={<IconDownload size={16} />}>Save a copy</Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}

function ApplianceEditor({ appliance, tasks, onClose }: { appliance: Appliance; tasks: MaintenanceTask[]; onClose: (changed: boolean) => void }) {
  const [x, setX] = useState(appliance);
  const [docs, setDocs] = useState<HomeDocument[]>(appliance.documents);
  // Files chosen before a new appliance is saved for the first time.
  const [queued, setQueued] = useState<(PickedFile & { kind: DocKind })[]>([]);
  const [kind, setKind] = useState<DocKind>("receipt");
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<HomeDocument | null>(null);
  const [changed, setChanged] = useState(false);
  const isNew = !appliance.id;
  const linked = tasks.filter((t) => t.applianceId === appliance.id && appliance.id);
  const note = replacementNote(x);

  const addFiles = async (files: File[]) => {
    setBusy(true);
    for (const f of files) {
      const picked = await attempt(() => readFile(f));
      if (!picked) continue;
      if (isNew) {
        setQueued((q) => [...q, { ...picked, kind }]);
      } else {
        const saved = await attempt(() => call<HomeDocument>("documents.save", { document: { ...picked, kind, applianceId: appliance.id } }));
        if (saved) { setDocs((d) => [...d, saved]); setChanged(true); }
      }
    }
    setBusy(false);
  };
  const removeDoc = async (d: HomeDocument) => {
    if (!(await ask(`Delete “${d.name}”?`, "The file is removed from the app.", "Delete"))) return;
    if (await attempt(() => call("documents.delete", { id: d.id }))) { setDocs(docs.filter((o) => o.id !== d.id)); setChanged(true); }
  };
  const save = async () => {
    setBusy(true);
    const saved = await attempt(() => call<Appliance>("appliances.save", { appliance: x }));
    if (saved) {
      for (const q of queued) await attempt(() => call("documents.save", { document: { ...q, applianceId: saved.id } }));
      toast("Saved");
      onClose(true);
    }
    setBusy(false);
  };
  const del = async () => {
    if (!(await ask(`Delete ${appliance.name}?`, "Its receipts, warranties and manuals are deleted too.", "Delete"))) return;
    if (await attempt(() => call("appliances.delete", { id: appliance.id }), "Deleted")) onClose(true);
  };

  return (
    <Modal opened onClose={() => onClose(changed)} size="xl" title={<Text fw={800} fz="lg">{isNew ? "Add an appliance" : appliance.name}</Text>}>
      <Stack>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput label="Name" placeholder="Kitchen dishwasher" value={x.name} onChange={(e) => setX({ ...x, name: e.currentTarget.value })} data-autofocus={isNew || undefined} />
          <Select label="Type" searchable data={Object.entries(APPLIANCE_CATEGORIES).map(([c, i]) => ({ value: c, label: `${i.emoji} ${c}` }))} value={x.category} onChange={(v) => v && setX({ ...x, category: v })} />
          <TextInput label="Brand" value={x.brand} onChange={(e) => setX({ ...x, brand: e.currentTarget.value })} />
          <TextInput label="Model number" value={x.model} onChange={(e) => setX({ ...x, model: e.currentTarget.value })} />
          <TextInput label="Serial number" value={x.serial} onChange={(e) => setX({ ...x, serial: e.currentTarget.value })} />
          <TextInput label="Room or place" placeholder="Kitchen" value={x.location} onChange={(e) => setX({ ...x, location: e.currentTarget.value })} />
          <Select label="Runs on" data={FUELS} value={x.fuel} onChange={(v) => v && setX({ ...x, fuel: v as Fuel })} />
          <TextInput label="Bought from" placeholder="Shop or installer" value={x.vendor} onChange={(e) => setX({ ...x, vendor: e.currentTarget.value })} />
          <TextInput type="date" label="Bought on" value={x.purchaseDate ?? ""} onChange={(e) => setX({ ...x, purchaseDate: e.currentTarget.value || null })} />
          <NumberInput label="Price" min={0} decimalScale={2} value={x.price ?? ""} onChange={(v) => setX({ ...x, price: v === "" ? null : Number(v) })} />
          <Box>
            <TextInput type="date" label="Warranty ends" value={x.warrantyUntil ?? ""} onChange={(e) => setX({ ...x, warrantyUntil: e.currentTarget.value || null })} />
            <Group gap={6} mt={6}>
              <Text size="xs" c="dimmed">{x.purchaseDate ? "From the purchase date:" : "Enter the purchase date for quick choices."}</Text>
              {x.purchaseDate && [1, 2, 3, 5, 10].map((y) => (
                <Button key={y} size="compact-xs" variant="default" radius="xl" onClick={() => setX({ ...x, warrantyUntil: addYears(x.purchaseDate!, y) })}>{y} yr</Button>
              ))}
            </Group>
          </Box>
          <Textarea label="Notes" placeholder="Filter size, installer phone number…" autosize minRows={2} value={x.notes} onChange={(e) => setX({ ...x, notes: e.currentTarget.value })} />
        </SimpleGrid>

        {note && <Alert variant="light" color={note.urgent ? "orange" : "teal"} icon={<IconBolt size={18} />} title="Replacement plan">{note.text}</Alert>}

        <Box>
          <Group justify="space-between" align="flex-end" mb={6}>
            <Text fw={700}><IconPaperclip size={16} style={{ verticalAlign: -3 }} /> Receipts, warranties and manuals</Text>
            <Group gap="xs">
              <Select w={130} size="xs" aria-label="Kind of file" data={DOC_KINDS.map((d) => ({ value: d.value, label: `${d.emoji} ${d.label}` }))} value={kind} onChange={(v) => v && setKind(v as DocKind)} />
              <FileButton multiple accept="image/*,application/pdf" onChange={addFiles}>
                {(props) => <Button size="xs" variant="light" loading={busy} leftSection={<IconPlus size={14} />} {...props}>Add photo or PDF</Button>}
              </FileButton>
            </Group>
          </Group>
          {docs.length + queued.length === 0 ? (
            <Text size="sm" c="dimmed">No files yet. On a phone, you can take a photo of the receipt.</Text>
          ) : (
            <Stack gap={2}>
              {docs.map((d) => (
                <Group key={d.id} wrap="nowrap" gap="sm" py={4}>
                  <Badge color="gray" className="nowrap">{docKind(d.kind).emoji} {docKind(d.kind).label}</Badge>
                  <Text size="sm" fw={650} truncate style={{ flex: 1, cursor: "pointer" }} onClick={() => setViewing(d)}>{d.name}</Text>
                  <Text size="xs" c="dimmed" className="nowrap">{fileSize(d.size)}</Text>
                  <Button size="compact-xs" variant="subtle" onClick={() => setViewing(d)}>Open</Button>
                  <ActionIcon variant="subtle" color="gray" onClick={() => removeDoc(d)} aria-label="Delete file"><IconTrash size={15} /></ActionIcon>
                </Group>
              ))}
              {queued.map((q, i) => (
                <Group key={i} wrap="nowrap" gap="sm" py={4}>
                  <Badge color="gray" className="nowrap">{docKind(q.kind).emoji} {docKind(q.kind).label}</Badge>
                  <Text size="sm" fw={650} truncate style={{ flex: 1 }}>{q.name}</Text>
                  <Text size="xs" c="dimmed" className="nowrap">{fileSize(q.size)} · saved with the appliance</Text>
                  <ActionIcon variant="subtle" color="gray" onClick={() => setQueued(queued.filter((_, n) => n !== i))} aria-label="Remove file"><IconTrash size={15} /></ActionIcon>
                </Group>
              ))}
            </Stack>
          )}
        </Box>

        {!isNew && (
          <Box>
            <Group justify="space-between" mb={6}>
              <Text fw={700}><IconTool size={16} style={{ verticalAlign: -3 }} /> Maintenance</Text>
              <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => navigate(`/home?appliance=${appliance.id}`)}>Add a task</Button>
            </Group>
            {linked.length === 0 ? <Text size="sm" c="dimmed">No maintenance tasks for this appliance.</Text> : (
              <Stack gap={4}>
                {linked.map((t) => (
                  <Group key={t.id} justify="space-between" wrap="nowrap">
                    <Text size="sm" truncate>{t.name}</Text>
                    <Badge size="sm" color={dueInfo(t).color} className="nowrap">{dueInfo(t).label}</Badge>
                  </Group>
                ))}
              </Stack>
            )}
          </Box>
        )}

        <Group justify="space-between" mt="xs">
          {!isNew ? <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={del}>Delete</Button> : <span />}
          <Group>
            <Button variant="default" onClick={() => onClose(changed)}>Cancel</Button>
            <Button disabled={!x.name.trim()} loading={busy} onClick={save}>Save</Button>
          </Group>
        </Group>
      </Stack>
      {viewing && <DocViewer doc={viewing} onClose={() => setViewing(null)} />}
    </Modal>
  );
}

type Filter = "all" | "warranty" | "fuel";

export default function Appliances() {
  const { data, reload } = useData<Appliance[]>("appliances.list");
  const tasks = useData<MaintenanceTask[]>("maintenance.list");
  const [editing, setEditing] = useState<Appliance | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const all = data ?? [];
  const covered = all.filter((a) => warrantyInfo(a)?.active).length;
  const fuel = all.filter(burnsFuel).length;
  const text = q.trim().toLowerCase();
  const shown = all
    .filter((a) => filter === "all" || (filter === "warranty" ? warrantyInfo(a)?.active : burnsFuel(a)))
    .filter((a) => !text || [a.name, a.brand, a.model, a.serial, a.location, a.category, a.vendor].some((v) => v.toLowerCase().includes(text)));

  return (
    <>
      <PageHeader
        title="Appliances & warranties"
        sub={all.length ? `${all.length} appliance${all.length === 1 ? "" : "s"} · ${covered} under warranty` : "Keep every receipt, warranty and manual in one place"}
        right={<Button leftSection={<IconPlus size={16} />} onClick={() => setEditing(blank)}>Add appliance</Button>}
      />
      {all.length > 0 && (
        <Group mb="lg" gap="sm">
          <TextInput style={{ flex: 1, minWidth: 200 }} leftSection={<IconSearch size={16} />} placeholder="Search name, brand, model or room" value={q} onChange={(e) => setQ(e.currentTarget.value)} />
          <Chip.Group value={filter} onChange={(v) => setFilter(v as Filter)}>
            <Group gap={6}>
              <Chip value="all">All</Chip>
              <Chip value="warranty">Under warranty ({covered})</Chip>
              {fuel > 0 && <Chip value="fuel">Gas or oil ({fuel})</Chip>}
            </Group>
          </Chip.Group>
        </Group>
      )}
      {data && all.length === 0 ? (
        <Card>
          <Empty emoji="🧾" title="No appliances yet">
            Add an appliance, then attach a photo of its receipt and warranty. The app reminds you 30 days before a warranty ends.
          </Empty>
        </Card>
      ) : shown.length === 0 && data ? (
        <Card><Empty emoji="🔎" title="Nothing matches" /></Card>
      ) : (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="lg">
          {shown.map((a) => {
            const w = warrantyInfo(a);
            const age = ageYears(a);
            const note = replacementNote(a);
            return (
              <Card key={a.id} className="hgg-hover" onClick={() => setEditing(a)}>
                <Group wrap="nowrap" align="flex-start" gap="sm">
                  <Text fz={34} lh={1}>{applianceInfo(a.category).emoji}</Text>
                  <Box style={{ flex: 1, minWidth: 0 }}>
                    <Text fw={750} truncate>{a.name}</Text>
                    <Text size="sm" c="dimmed" truncate>{[a.brand, a.model].filter(Boolean).join(" ") || a.category}</Text>
                    <Text size="xs" c="dimmed" truncate>
                      {[a.location, age != null && `${age} years old`].filter(Boolean).join(" · ")}
                    </Text>
                  </Box>
                </Group>
                <Group gap={6} mt="sm">
                  {w ? <Badge color={w.color}>{w.label}</Badge> : <Badge color="gray" variant="outline">No warranty date</Badge>}
                  {burnsFuel(a) && <Badge color={note?.urgent ? "orange" : "yellow"}>🔥 {a.fuel === "gas" ? "Gas" : "Oil"}</Badge>}
                  {a.documents.length > 0 && <Badge color="blue" leftSection={<IconPaperclip size={12} />}>{a.documents.length}</Badge>}
                </Group>
              </Card>
            );
          })}
        </SimpleGrid>
      )}
      {editing && (
        <ApplianceEditor key={editing.id || "new"} appliance={editing} tasks={tasks.data ?? []}
          onClose={(c) => { setEditing(null); if (c) reload(); }} />
      )}
    </>
  );
}
