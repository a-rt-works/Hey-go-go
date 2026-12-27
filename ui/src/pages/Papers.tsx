// Household papers: insurance policies, inspection reports, paint colours and other things worth keeping.
import { useEffect, useState } from "react";
import { ActionIcon, Badge, Box, Button, Card, Chip, FileButton, Group, Loader, Modal, Select, SimpleGrid, Stack, Text, TextInput, Textarea } from "@mantine/core";
import { IconDownload, IconPaperclip, IconPlus, IconSearch, IconTrash, IconX } from "@tabler/icons-react";
import { call } from "../api";
import type { Paper } from "../types";
import { Empty, PageHeader, ask, attempt, useData } from "../ui";
import { DateInput } from "./DateInput";
import { PAPER_CATEGORIES, base64ToBlob, endsInfo, fileSize, paperEmoji, readFile } from "./homeUtil";

const blank: Paper = { id: "", category: "Insurance", name: "", notes: "", expiresOn: null, fileName: "", mime: "", size: 0, data: "" };

function FileViewer({ paper, onClose }: { paper: Paper; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let made: string | null = null;
    attempt(() => call<Paper>("papers.get", { id: paper.id })).then((p) => {
      if (!p?.data) return onClose();
      made = URL.createObjectURL(base64ToBlob(p.data, p.mime));
      setUrl(made);
    });
    return () => { if (made) URL.revokeObjectURL(made); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paper.id]);
  return (
    <Modal opened onClose={onClose} size="xl" zIndex={400} title={<Text fw={800}>{paperEmoji(paper.category)} {paper.name}</Text>}>
      {!url ? <Group justify="center" py="xl"><Loader color="orange" type="dots" /></Group> : (
        <Stack>
          {paper.mime.startsWith("image/")
            ? <img src={url} alt={paper.name} style={{ maxWidth: "100%", maxHeight: "70vh", objectFit: "contain", borderRadius: 12 }} />
            : paper.mime === "application/pdf"
              ? <iframe src={url} title={paper.name} style={{ width: "100%", height: "70vh", border: 0, borderRadius: 12 }} />
              : <Text c="dimmed">The app cannot show this kind of file. Save a copy to open it.</Text>}
          <Group justify="flex-end"><Button component="a" href={url} download={paper.fileName} variant="default" leftSection={<IconDownload size={16} />}>Save a copy</Button></Group>
        </Stack>
      )}
    </Modal>
  );
}

function PaperEditor({ paper, onClose }: { paper: Paper; onClose: (changed: boolean) => void }) {
  const [x, setX] = useState(paper);
  const [removeFile, setRemoveFile] = useState(false);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState(false);
  const pick = async (f: File | null) => {
    if (!f) return;
    setBusy(true);
    const picked = await attempt(() => readFile(f));
    if (picked) { setX((o) => ({ ...o, fileName: picked.name, mime: picked.mime, size: picked.size, data: picked.data, name: o.name || picked.name.replace(/\.[^.]+$/, "") })); setRemoveFile(false); }
    setBusy(false);
  };
  const save = async () => {
    setBusy(true);
    if (await attempt(() => call("papers.save", { paper: x, removeFile }), "Saved")) onClose(true);
    setBusy(false);
  };
  const del = async () => {
    if (!(await ask(`Delete “${paper.name}”?`, "The file is removed from the app.", "Delete"))) return;
    if (await attempt(() => call("papers.delete", { id: paper.id }), "Deleted")) onClose(true);
  };
  const hasFile = !!x.fileName && !removeFile;
  return (
    <Modal opened onClose={() => onClose(false)} size="lg" title={<Text fw={800} fz="lg">{paper.id ? "Edit paper" : "Add a paper"}</Text>}>
      <Stack>
        <TextInput label="Name" placeholder="Home insurance policy" value={x.name} onChange={(e) => setX({ ...x, name: e.currentTarget.value })} data-autofocus />
        <SimpleGrid cols={2}>
          <Select label="Kind" allowDeselect={false} data={Object.entries(PAPER_CATEGORIES).map(([c, e]) => ({ value: c, label: `${e} ${c}` }))} value={x.category} onChange={(v) => v && setX({ ...x, category: v })} />
          <DateInput label="Ends on (optional)" value={x.expiresOn ?? ""} onChange={(v) => setX({ ...x, expiresOn: v || null })} />
        </SimpleGrid>
        <Textarea label="Notes" placeholder="Policy number, phone number, paint colour code…" autosize minRows={3} value={x.notes} onChange={(e) => setX({ ...x, notes: e.currentTarget.value })} />
        <Box>
          <Text size="sm" fw={600} mb={6}>File (optional)</Text>
          {hasFile ? (
            <Group gap="sm" wrap="nowrap">
              <IconPaperclip size={16} />
              <Text size="sm" fw={650} truncate style={{ flex: 1 }}>{x.fileName}</Text>
              <Text size="xs" c="dimmed" className="nowrap">{fileSize(x.size)}</Text>
              {paper.id && !x.data && <Button size="compact-xs" variant="subtle" onClick={() => setViewing(true)}>Open</Button>}
              <ActionIcon variant="subtle" color="gray" aria-label="Remove file" onClick={() => { setRemoveFile(true); setX({ ...x, data: "" }); }}><IconX size={15} /></ActionIcon>
            </Group>
          ) : (
            <FileButton accept="image/*,application/pdf" onChange={pick}>
              {(props) => <Button size="xs" variant="light" loading={busy} leftSection={<IconPlus size={14} />} {...props}>Add photo or PDF</Button>}
            </FileButton>
          )}
        </Box>
        <Text size="xs" c="dimmed">With an end date, the app reminds you 30 days before.</Text>
        <Group justify="space-between">
          {paper.id ? <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={del}>Delete</Button> : <span />}
          <Group>
            <Button variant="default" onClick={() => onClose(false)}>Cancel</Button>
            <Button disabled={!x.name.trim()} loading={busy} onClick={save}>Save</Button>
          </Group>
        </Group>
      </Stack>
      {viewing && <FileViewer paper={paper} onClose={() => setViewing(false)} />}
    </Modal>
  );
}

export default function Papers() {
  const { data, reload } = useData<Paper[]>("papers.list");
  const [editing, setEditing] = useState<Paper | null>(null);
  const [viewing, setViewing] = useState<Paper | null>(null);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const all = data ?? [];
  const used = Object.keys(PAPER_CATEGORIES).filter((c) => all.some((p) => p.category === c));
  const text = q.trim().toLowerCase();
  const shown = all.filter((p) => category === "all" || p.category === category).filter((p) => !text || [p.name, p.notes, p.category].some((v) => v.toLowerCase().includes(text)));
  const ending = all.filter((p) => endsInfo(p.expiresOn)?.color === "orange").length;

  return (
    <>
      <PageHeader title="Household papers"
        sub={all.length ? `${all.length} paper${all.length === 1 ? "" : "s"}${ending ? ` · ${ending} end${ending === 1 ? "s" : ""} soon` : ""}` : "Insurance, inspections, paint colours and more"}
        right={<Button leftSection={<IconPlus size={16} />} onClick={() => setEditing(blank)}>Add paper</Button>} />
      {all.length > 0 && (
        <Group mb="lg" gap="sm">
          <TextInput style={{ flex: 1, minWidth: 200 }} leftSection={<IconSearch size={16} />} placeholder="Search names and notes" value={q} onChange={(e) => setQ(e.currentTarget.value)} />
          <Chip.Group value={category} onChange={(v) => setCategory(v as string)}>
            <Group gap={6}>
              <Chip value="all">All</Chip>
              {used.map((c) => <Chip key={c} value={c}>{paperEmoji(c)} {c}</Chip>)}
            </Group>
          </Chip.Group>
        </Group>
      )}
      {data && all.length === 0 ? (
        <Card><Empty emoji="🗂️" title="No papers yet">Keep the insurance policy, the inspection report and the paint colours here. Add a photo or a PDF, or only a note.</Empty></Card>
      ) : shown.length === 0 && data ? (
        <Card><Empty emoji="🔎" title="Nothing matches" /></Card>
      ) : (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="lg">
          {shown.map((p) => {
            const ends = endsInfo(p.expiresOn);
            return (
              <Card key={p.id} className="hgg-hover" onClick={() => setEditing(p)}>
                <Group wrap="nowrap" align="flex-start" gap="sm">
                  <Text fz={32} lh={1}>{paperEmoji(p.category)}</Text>
                  <Box style={{ flex: 1, minWidth: 0 }}>
                    <Text fw={750} truncate>{p.name}</Text>
                    <Text size="sm" c="dimmed" lineClamp={2} style={{ whiteSpace: "pre-wrap" }}>{p.notes || p.category}</Text>
                  </Box>
                </Group>
                <Group gap={6} mt="sm">
                  {ends && <Badge color={ends.color}>{ends.label}</Badge>}
                  {p.fileName && (
                    <Badge color="blue" leftSection={<IconPaperclip size={12} />} style={{ cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); setViewing(p); }}>Open file</Badge>
                  )}
                </Group>
              </Card>
            );
          })}
        </SimpleGrid>
      )}
      {editing && <PaperEditor key={editing.id || "new"} paper={editing} onClose={(c) => { setEditing(null); if (c) reload(); }} />}
      {viewing && <FileViewer paper={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}
