import { useEffect, useState } from "react";
import { BarChart } from "@mantine/charts";
import {
  ActionIcon, Alert, Anchor, Badge, Box, Button, Card, Chip, FileButton, Group, Loader, Modal, NumberInput, Select, SimpleGrid, Stack, Table, Tabs, Text, TextInput,
  Textarea,
} from "@mantine/core";
import { IconAlertTriangle, IconBolt, IconDownload, IconExternalLink, IconMessage2, IconPaperclip, IconPlus, IconPrinter, IconSearch, IconSparkles, IconTool, IconTrash } from "@tabler/icons-react";
import { call } from "../api";
import { OfferLine, useOffers } from "./Offers";
import type { Appliance, DocKind, Fuel, HomeDocument, MaintenanceTask, Provider, Recall, ReceiptFields } from "../types";
import { Empty, PageHeader, ask, attempt, navigate, query, toast, useApp, useData } from "../ui";
import { parseDate, fmtDate, fullDate, today } from "../util";
import { ContactButtons, ProviderEditor, QuoteDialog, blankProvider } from "./Providers";
import {
  APPLIANCE_CATEGORIES, APPLIANCE_TASKS, DOC_KINDS, FUELS, REBATES, REGIONS, ageYears, applianceInfo, base64ToBlob, burnsFuel, docKind, dueInfo, everyLabel, fileSize,
  readFile, replaceYear, replacementNote, runningCost, taskEmoji, tradeEmoji, warrantyInfo, wholeMoney, type PickedFile, type TaskTemplate,
} from "./homeUtil";

const blank: Appliance = {
  id: "", name: "", category: "Other", brand: "", model: "", serial: "", location: "", fuel: "electric",
  purchaseDate: null, price: null, vendor: "", warrantyUntil: null, notes: "", documents: [], providerId: null, replaceCost: null,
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

function ApplianceEditor({ appliance, tasks, providers, onProviders, onClose }: {
  appliance: Appliance; tasks: MaintenanceTask[]; providers: Provider[]; onProviders: () => void; onClose: (changed: boolean) => void;
}) {
  const { settings } = useApp();
  const [x, setX] = useState(appliance);
  const [reading, setReading] = useState(false);
  const [recalls, setRecalls] = useState<Recall[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [quote, setQuote] = useState(false);
  const [newProvider, setNewProvider] = useState(false);
  const [addedTasks, setAddedTasks] = useState<string[]>([]);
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
  const cost = runningCost(x, settings.energy);
  const offers = useOffers();
  const provider = providers.find((p) => p.id === x.providerId);
  const hasClaude = !!settings.hasAi;
  const ideas = (APPLIANCE_TASKS[x.category] ?? []).filter((tpl) => !addedTasks.includes(tpl.name) && !linked.some((t) => t.name.toLowerCase() === tpl.name.toLowerCase()));

  /** Claude reads a photo or PDF of a receipt and fills the fields that are still empty. */
  const readReceipt = async (file: File | null) => {
    if (!file) return;
    setReading(true);
    const picked = await attempt(() => readFile(file));
    const f = picked && (await attempt(() => call<ReceiptFields>("appliances.readReceipt", { mime: picked.mime, data: picked.data })));
    if (picked && f) {
      setX((o) => ({
        ...o,
        name: o.name || f.name, brand: o.brand || f.brand, model: o.model || f.model, serial: o.serial || f.serial, vendor: o.vendor || f.vendor,
        purchaseDate: o.purchaseDate ?? f.purchaseDate, price: o.price ?? f.price, warrantyUntil: o.warrantyUntil ?? f.warrantyUntil,
      }));
      // Keep the receipt with the appliance too.
      if (isNew) setQueued((q) => [...q, { ...picked, kind: "receipt" }]);
      else {
        const saved = await attempt(() => call<HomeDocument>("documents.save", { document: { ...picked, kind: "receipt", applianceId: appliance.id } }));
        if (saved) { setDocs((d) => [...d, saved]); setChanged(true); }
      }
      toast("Claude filled the empty fields. Check them before you save.");
    }
    setReading(false);
  };
  const checkRecalls = async () => {
    setChecking(true);
    const r = await attempt(() => call<Recall[]>("appliances.checkRecalls", { id: appliance.id }));
    if (r) setRecalls(r);
    setChecking(false);
  };
  const addTask = async (tpl: TaskTemplate) => {
    const task = { id: "", notes: "", lastDone: null, memberId: null, providerId: x.providerId, ...tpl, name: `${tpl.name}: ${appliance.name}`, applianceId: appliance.id, nextDue: today() };
    if (await attempt(() => call("maintenance.save", { task }), `Added “${tpl.name}”`)) { setAddedTasks((a) => [...a, tpl.name]); setChanged(true); }
  };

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
        <Card withBorder p="sm">
          <Group justify="space-between" wrap="nowrap" gap="sm">
            <Box style={{ minWidth: 0 }}>
              <Text fw={700} size="sm"><IconSparkles size={15} style={{ verticalAlign: -2 }} /> Read a receipt with Claude</Text>
              <Text size="xs" c="dimmed">
                {hasClaude ? "Choose a photo or a PDF. The file goes to Claude, and Claude fills the empty fields." : "Set up Claude in Settings to use this."}
              </Text>
            </Box>
            <FileButton accept="image/*,application/pdf" onChange={readReceipt} disabled={!hasClaude}>
              {(props) => <Button size="xs" variant="light" loading={reading} disabled={!hasClaude} {...props}>Choose receipt</Button>}
            </FileButton>
          </Group>
        </Card>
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
          <Box>
            <Select label="Who to call" clearable searchable placeholder="Nobody" value={x.providerId}
              onChange={(v) => (v === "new" ? setNewProvider(true) : setX({ ...x, providerId: v }))}
              data={[...providers.map((p) => ({ value: p.id, label: `${tradeEmoji(p.trade)} ${p.name}` })), { value: "new", label: "＋ Add a provider…" }]} />
            {provider && <Box mt={6}><ContactButtons p={provider} size="compact-xs" /></Box>}
          </Box>
          <NumberInput label="Cost to replace it" description="Your own guess. The replacement plan uses it." min={0} prefix={settings.currency} value={x.replaceCost ?? ""}
            onChange={(v) => setX({ ...x, replaceCost: v === "" ? null : Number(v) })} />
        </SimpleGrid>

        {note && (
          <Alert variant="light" color={note.urgent ? "orange" : "teal"} icon={<IconBolt size={18} />} title="Replacement plan">
            {note.text}
            {cost && (
              <Text size="sm" mt={6}>
                Rough running cost: {wholeMoney(cost.now, settings.currency)} a year now, {wholeMoney(cost.electric, settings.currency)} a year for the electric choice.
                {cost.saving > 0 ? ` That saves about ${wholeMoney(cost.saving, settings.currency)} a year.` : " At your prices, the electric choice costs more to run."}
              </Text>
            )}
            {burnsFuel(x) && !cost && applianceInfo(x.category).electric && <Text size="sm" mt={6}>Enter your energy prices on the Energy page to compare running costs.</Text>}
            {!isNew && <Button mt="sm" size="xs" variant="white" leftSection={<IconMessage2 size={14} />} onClick={() => setQuote(true)}>Ask for a quote</Button>}
          </Alert>
        )}
        {!note && !isNew && <Group><Button size="xs" variant="default" leftSection={<IconMessage2 size={14} />} onClick={() => setQuote(true)}>Ask for a quote</Button></Group>}

        {!isNew && (
          <Box>
            <Group justify="space-between" mb={6}>
              <Text fw={700}><IconAlertTriangle size={16} style={{ verticalAlign: -3 }} /> Safety recalls</Text>
              <Button size="xs" variant="light" loading={checking} disabled={!appliance.brand.trim()} onClick={checkRecalls}>Check for recalls</Button>
            </Group>
            {recalls == null ? (
              <Text size="sm" c="dimmed">
                {appliance.brand.trim()
                  ? "The check sends the brand name to the US Consumer Product Safety Commission. It sends nothing else. The list covers products sold in the United States."
                  : "Save a brand name first. The check needs it."}
              </Text>
            ) : recalls.length === 0 ? (
              <Text size="sm" c="teal" fw={650}>No recall found for this brand and type. Checked {fullDate(today())}.</Text>
            ) : (
              <Stack gap={6}>
                {recalls.map((r) => (
                  <Card key={r.url} withBorder p="xs">
                    <Group gap={6} mb={2}>
                      <Badge color={r.modelMatch ? "red" : "yellow"}>{r.modelMatch ? "Names your model" : "Same brand and type"}</Badge>
                      <Text size="xs" c="dimmed">{r.date && fullDate(r.date)}</Text>
                    </Group>
                    <Anchor href={r.url} target="_blank" rel="noreferrer" size="sm" fw={650}>{r.title} <IconExternalLink size={12} /></Anchor>
                    {r.hazard && <Text size="xs" c="dimmed" lineClamp={2}>{r.hazard}</Text>}
                  </Card>
                ))}
                <Text size="xs" c="dimmed">Open a recall to check the model numbers it covers.</Text>
              </Stack>
            )}
          </Box>
        )}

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
            {ideas.length > 0 && (
              <Group gap={6} mb={8}>
                {ideas.map((tpl) => (
                  <Button key={tpl.name} size="compact-xs" variant="default" radius="xl" leftSection={<IconPlus size={12} />} onClick={() => addTask(tpl)}>
                    {taskEmoji(tpl.category)} {tpl.name} · {everyLabel(tpl.everyN, tpl.everyUnit).toLowerCase()}
                  </Button>
                ))}
              </Group>
            )}
            {linked.length === 0 ? <Text size="sm" c="dimmed">{addedTasks.length ? `${addedTasks.length} task${addedTasks.length === 1 ? "" : "s"} added.` : "No maintenance tasks for this appliance."}</Text> : (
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
      {quote && <QuoteDialog installers={offers?.byAppliance[x.id]?.installers} appliance={x} replacement={burnsFuel(x) ? applianceInfo(x.category).electric : undefined} providers={providers} onClose={() => setQuote(false)} />}
      {newProvider && (
        <ProviderEditor provider={blankProvider} onClose={(saved) => { setNewProvider(false); if (saved) { onProviders(); setX((o) => ({ ...o, providerId: saved.id })); } }} />
      )}
    </Modal>
  );
}

type Filter = "all" | "warranty" | "fuel";

/** When each appliance is likely to need a replacement, what that costs, and what help exists. */
function ReplacementPlan({ all, onOpen }: { all: Appliance[]; onOpen: (a: Appliance) => void }) {
  const { settings } = useApp();
  const e = settings.energy;
  const planned = all.map((a) => ({ a, year: replaceYear(a), cost: a.replaceCost ?? a.price ?? 0 })).filter((p) => p.year != null) as { a: Appliance; year: number; cost: number }[];
  const thisYear = Number(today().slice(0, 4));
  const years = [...new Set(planned.map((p) => p.year))].sort();
  // Every year from the first to the last, so the gaps between years show.
  const lastYear = Math.min(Math.max(...years, thisYear), thisYear + 15);
  const chart = years.length === 0 ? [] : Array.from({ length: lastYear - years[0] + 1 }, (_, i) => years[0] + i)
    .map((y) => ({ year: String(y), Cost: planned.filter((p) => p.year === y).reduce((n, p) => n + p.cost, 0) }));
  const unknown = all.filter((a) => replaceYear(a) == null && applianceInfo(a.category).life);
  const fuel = all.filter(burnsFuel);
  const saving = fuel.reduce((n, a) => n + Math.max(0, runningCost(a, e)?.saving ?? 0), 0);
  const rebates = REBATES[e.region] ?? [];
  const region = REGIONS.find((r) => r.value === e.region);
  const offers = useOffers();
  const anyOffer = Object.values(offers?.byAppliance ?? {}).some((o) => o.products.length > 0);

  return (
    <Stack gap="lg">
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
        <Card>
          <Text fw={800}>Replacement budget</Text>
          <Text size="sm" c="dimmed" mb="md">Likely cost for each year. The app uses your replacement cost, or the price you paid.</Text>
          {chart.length === 0 ? <Text size="sm" c="dimmed">Enter purchase dates to see a budget.</Text> : (
            <BarChart h={220} data={chart} dataKey="year" series={[{ name: "Cost", color: "orange.6" }]} tickLine="none" gridAxis="x" withTooltip barChartProps={{ barCategoryGap: "22%" }}
              valueFormatter={(v) => wholeMoney(v, settings.currency)} barProps={{ radius: [4, 4, 0, 0], maxBarSize: 40 }} />
          )}
        </Card>
        <Card>
          <Text fw={800}>⚡ From gas and oil to electric</Text>
          {fuel.length === 0 ? <Text size="sm" c="dimmed" mt="xs">No appliance here burns gas or oil.</Text> : (
            <>
              <Text size="sm" c="dimmed" mb="sm">{fuel.length} appliance{fuel.length === 1 ? " burns" : "s burn"} gas or oil.</Text>
              <Stack gap={6}>
                {fuel.map((a) => {
                  const c = runningCost(a, e);
                  return (
                    <Group key={a.id} justify="space-between" wrap="nowrap" style={{ cursor: "pointer" }} onClick={() => onOpen(a)}>
                      <Text size="sm" truncate>{applianceInfo(a.category).emoji} {a.name}</Text>
                      <Text size="sm" c="dimmed" className="nowrap">
                        {c ? (c.saving > 0 ? `saves about ${wholeMoney(c.saving, settings.currency)} a year` : "costs more to run") : applianceInfo(a.category).electric ? "no estimate" : ""}
                      </Text>
                    </Group>
                  );
                })}
              </Stack>
              {saving > 0 && <Text fw={750} mt="sm">All together: about {wholeMoney(saving, settings.currency)} a year less to run.</Text>}
              <Text size="xs" c="dimmed" mt={6}>
                {e.electricityPrice > 0 ? "These are rough estimates from typical use and your prices." : "Enter your energy prices to see estimates."}{" "}
                <Anchor size="xs" href="#/energy">Open the Energy page</Anchor>
              </Text>
            </>
          )}
        </Card>
      </SimpleGrid>

      {years.map((y) => (
        <Card key={y}>
          <Group justify="space-between" mb={4}>
            <Text fw={800}>{y <= thisYear ? `${y} · plan now` : y}</Text>
            <Text fw={750}>{wholeMoney(planned.filter((p) => p.year === y).reduce((n, p) => n + p.cost, 0), settings.currency)}</Text>
          </Group>
          <Stack gap={0}>
            {planned.filter((p) => p.year === y).map(({ a, cost }) => (
              <Box key={a.id}>
              <Group py={6} wrap="nowrap" gap="sm" style={{ cursor: "pointer" }} onClick={() => onOpen(a)}>
                <Text fz={22} lh={1}>{applianceInfo(a.category).emoji}</Text>
                <Box style={{ flex: 1, minWidth: 0 }}>
                  <Text fw={650} truncate>{a.name}</Text>
                  <Text size="xs" c="dimmed" truncate>
                    {ageYears(a)} years old{burnsFuel(a) && applianceInfo(a.category).electric ? ` · consider ${applianceInfo(a.category).electric}` : ""}
                  </Text>
                </Box>
                {burnsFuel(a) && <Badge color="yellow">🔥 {a.fuel === "gas" ? "Gas" : "Oil"}</Badge>}
                <Text size="sm" fw={650} className="nowrap">{cost > 0 ? wholeMoney(cost, settings.currency) : "no cost yet"}</Text>
              </Group>
              {(offers?.byAppliance[a.id]?.products.length ?? 0) > 0 && (
                <Stack gap={4} ml={34} mb={8}>{offers!.byAppliance[a.id].products.map((o) => <OfferLine key={o.id} offer={o} />)}</Stack>
              )}
              </Box>
            ))}
          </Stack>
        </Card>
      ))}
      {unknown.length > 0 && <Text size="sm" c="dimmed">No purchase date yet: {unknown.map((a) => a.name).join(", ")}.</Text>}
      {anyOffer && (
        <Text size="xs" c="dimmed">
          Lines marked “Ad” are paid suggestions from vendors. Your device chose them from one public list. Nobody learns what you own.{" "}
          <Anchor size="xs" href="#/settings">Turn them off in Settings</Anchor>
        </Text>
      )}

      <Card>
        <Text fw={800}>💶 Grants and rebates{region && region.value !== "other" ? ` · ${region.label}` : ""}</Text>
        {!e.region ? (
          <Text size="sm" c="dimmed" mt="xs">Choose your country on the <Anchor size="sm" href="#/energy">Energy page</Anchor> to see programmes.</Text>
        ) : rebates.length === 0 ? (
          <Text size="sm" c="dimmed" mt="xs">The app has no list for your country yet. Ask your government energy office and your electricity company about heat pump grants.</Text>
        ) : (
          <Stack gap="sm" mt="sm">
            {rebates.map((r) => (
              <Box key={r.url}>
                <Anchor href={r.url} target="_blank" rel="noreferrer" fw={700}>{r.name} <IconExternalLink size={13} /></Anchor>
                <Text size="sm" c="dimmed">{r.by} · {r.covers}</Text>
              </Box>
            ))}
            <Text size="xs" c="dimmed">The app shows official pages and no amounts, because the rules change. Check each page before you buy.</Text>
          </Stack>
        )}
      </Card>
    </Stack>
  );
}

/** A list of everything, with serial numbers and values, to print for the insurance company. */
function InventoryReport({ all }: { all: Appliance[] }) {
  const { settings } = useApp();
  const rooms = [...new Set(all.map((a) => a.location.trim() || "No room"))].sort();
  const total = all.reduce((n, a) => n + (a.price ?? 0), 0);
  const noPrice = all.filter((a) => a.price == null).length;
  return (
    <Stack gap="lg" className="print-area">
      <Group justify="space-between" align="flex-end">
        <Box>
          <Text fw={800} fz="xl">Home inventory{settings.householdName ? ` · ${settings.householdName}` : ""}</Text>
          <Text size="sm" c="dimmed">{fullDate(today())} · {all.length} items · total paid {wholeMoney(total, settings.currency)}{noPrice > 0 && ` · ${noPrice} with no price`}</Text>
        </Box>
        <Button className="no-print" variant="light" leftSection={<IconPrinter size={16} />} onClick={() => window.print()}>Print or save as PDF</Button>
      </Group>
      {rooms.map((room) => {
        const items = all.filter((a) => (a.location.trim() || "No room") === room);
        return (
          <Card key={room}>
            <Group justify="space-between" mb="xs">
              <Text fw={800}>{room}</Text>
              <Text fw={650} size="sm">{wholeMoney(items.reduce((n, a) => n + (a.price ?? 0), 0), settings.currency)}</Text>
            </Group>
            <Table.ScrollContainer minWidth={560}>
              <Table verticalSpacing={4} fz="sm">
                <Table.Thead>
                  <Table.Tr><Table.Th>Item</Table.Th><Table.Th>Brand and model</Table.Th><Table.Th>Serial number</Table.Th><Table.Th>Bought</Table.Th><Table.Th ta="right">Price</Table.Th><Table.Th ta="right">Files</Table.Th></Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {items.map((a) => (
                    <Table.Tr key={a.id}>
                      <Table.Td>{a.name}</Table.Td>
                      <Table.Td>{[a.brand, a.model].filter(Boolean).join(" ") || "—"}</Table.Td>
                      <Table.Td>{a.serial || "—"}</Table.Td>
                      <Table.Td className="nowrap">{a.purchaseDate ? fullDate(a.purchaseDate) : "—"}</Table.Td>
                      <Table.Td ta="right">{a.price != null ? wholeMoney(a.price, settings.currency) : "—"}</Table.Td>
                      <Table.Td ta="right">{a.documents.length || "—"}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </Card>
        );
      })}
    </Stack>
  );
}

export default function Appliances() {
  const { data, reload } = useData<Appliance[]>("appliances.list");
  const tasks = useData<MaintenanceTask[]>("maintenance.list");
  const providers = useData<Provider[]>("providers.list");
  const [tab, setTab] = useState<string | null>(query("tab") || "catalog");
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
        <Tabs value={tab} onChange={setTab} variant="pills" radius="xl" mb="lg" className="no-print">
          <Tabs.List>
            <Tabs.Tab value="catalog">Catalog</Tabs.Tab>
            <Tabs.Tab value="plan">Replacement plan</Tabs.Tab>
            <Tabs.Tab value="inventory">Inventory report</Tabs.Tab>
          </Tabs.List>
        </Tabs>
      )}
      {tab === "plan" && all.length > 0 && <ReplacementPlan all={all} onOpen={setEditing} />}
      {tab === "inventory" && all.length > 0 && <InventoryReport all={all} />}
      {(tab === "catalog" || all.length === 0) && <>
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
      </>}
      {editing && (
        <ApplianceEditor key={editing.id || "new"} appliance={editing} tasks={tasks.data ?? []} providers={providers.data ?? []} onProviders={providers.reload}
          onClose={(c) => { setEditing(null); if (c) { reload(); tasks.reload(); } }} />
      )}
    </>
  );
}
