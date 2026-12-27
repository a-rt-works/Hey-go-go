// The home energy profile, and the meter readings and bills for electricity, gas and water.
import { useMemo, useState } from "react";
import { BarChart } from "@mantine/charts";
import { ActionIcon, Anchor, Button, Card, FileButton, Group, Modal, NumberInput, SegmentedControl, Select, SimpleGrid, Stack, Switch, Table, Text, TextInput } from "@mantine/core";
import { IconPlus, IconTrash, IconUpload } from "@tabler/icons-react";
import { call } from "../api";
import type { EnergySettings, Utility, UtilityEntry } from "../types";
import { Empty, PageHeader, attempt, toast, useApp, useData } from "../ui";
import { fullDate, parseDate, today } from "../util";
import { DateInput } from "./DateInput";
import { REGIONS, TYPICAL_HEAT_KWH, parseUsageCsv, wholeMoney } from "./homeUtil";

const UTILITIES: { value: Utility; label: string; emoji: string }[] = [
  { value: "electricity", label: "Electricity", emoji: "⚡" }, { value: "gas", label: "Gas", emoji: "🔥" }, { value: "water", label: "Water", emoji: "🚰" },
  { value: "solar", label: "Solar made", emoji: "☀️" },
];

/** Each entry with the amount used: the entered amount, or the difference from the reading before. */
function withUsage(entries: UtilityEntry[]): (UtilityEntry & { used: number | null })[] {
  const last: Record<string, number | null> = {};
  return entries.map((e) => {
    const before = last[e.utility];
    const used = e.usage ?? (e.reading != null && before != null && e.reading >= before ? e.reading - before : null);
    if (e.reading != null) last[e.utility] = e.reading;
    return { ...e, used };
  });
}

function ProfileCard() {
  const { settings, refresh } = useApp();
  const [e, setE] = useState<EnergySettings>(settings.energy);
  const [currency, setCurrency] = useState(settings.currency);
  const dirty = JSON.stringify(e) !== JSON.stringify(settings.energy) || currency !== settings.currency;
  const save = async () => {
    if (await attempt(() => call("settings.save", { settings: { ...settings, energy: e, currency: currency.trim() || "$" } }), "Saved")) refresh();
  };
  const price = (label: string, value: number, set: (n: number) => void, description?: string) => (
    <NumberInput label={label} description={description} min={0} step={0.01} decimalScale={4} prefix={currency} value={value || ""} onChange={(v) => set(Number(v) || 0)} />
  );
  return (
    <Card>
      <Text fw={800}>🏡 Your home</Text>
      <Text size="sm" c="dimmed" mb="md">
        The app uses these numbers for the replacement plan and the seasonal checklist. They stay on your devices.
      </Text>
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
        <Select label="Country" placeholder="Choose" searchable data={REGIONS} value={e.region || null}
          onChange={(v) => setE({ ...e, region: v ?? "", southern: REGIONS.find((r) => r.value === v)?.southern ?? e.southern })} />
        <TextInput label="Money sign" maxLength={4} value={currency} onChange={(ev) => setCurrency(ev.currentTarget.value)} />
        <Switch mt={28} label="South of the equator" description="Seasons are the other way round." checked={e.southern} onChange={(ev) => setE({ ...e, southern: ev.currentTarget.checked })} />
        {price("Electricity price for 1 kWh", e.electricityPrice, (n) => setE({ ...e, electricityPrice: n }))}
        <Group grow align="flex-end" gap="xs">
          {price("Gas price for 1 unit", e.gasPrice, (n) => setE({ ...e, gasPrice: n }))}
          <Select label="Gas unit" data={[{ value: "kWh", label: "kWh" }, { value: "therm", label: "therm" }, { value: "m3", label: "m³" }]} value={e.gasUnit} allowDeselect={false}
            onChange={(v) => v && setE({ ...e, gasUnit: v as EnergySettings["gasUnit"] })} />
        </Group>
        {price("Heating oil price for 1 litre", e.oilPrice, (n) => setE({ ...e, oilPrice: n }))}
        <NumberInput label="Heat your home needs in a year, in kWh" description={`Leave it empty for a typical home: ${TYPICAL_HEAT_KWH.toLocaleString()} kWh.`} min={0} step={500}
          value={e.heatingKwh || ""} onChange={(v) => setE({ ...e, heatingKwh: Number(v) || 0 })} />
      </SimpleGrid>
      <Group justify="space-between" mt="md">
        <Text size="sm" c="dimmed">Your prices are on your energy bill. <Anchor size="sm" href="#/appliances?tab=plan">See the replacement plan</Anchor></Text>
        <Button disabled={!dirty} onClick={save}>Save</Button>
      </Group>
    </Card>
  );
}

export default function Energy() {
  const { settings } = useApp();
  const { data, reload } = useData<UtilityEntry[]>("utilities.list");
  const [measure, setMeasure] = useState<"used" | "cost">("used");
  const [x, setX] = useState<{ utility: Utility; date: string; reading: number | string; usage: number | string; cost: number | string }>({ utility: "electricity", date: today(), reading: "", usage: "", cost: "" });

  const rows = useMemo(() => withUsage(data ?? []), [data]);
  const [importing, setImporting] = useState<{ rows: { date: string; usage: number }[]; skipped: number; column: string; utility: Utility } | null>(null);
  const pickCsv = async (f: File | null) => {
    if (!f) return;
    const parsed = parseUsageCsv(await f.text());
    if (parsed.rows.length === 0) return toast("The app found no dates and numbers in this file. It needs a CSV file with a date column and a usage column.", true);
    setImporting({ ...parsed, utility: /solar|pv|generat|production/i.test(`${f.name} ${parsed.column}`) ? "solar" : /gas/i.test(f.name) ? "gas" : /water/i.test(f.name) ? "water" : "electricity" });
  };
  const runImport = async () => {
    if (!importing) return;
    const have = new Set((data ?? []).filter((r) => r.utility === importing.utility).map((r) => r.date));
    const fresh = importing.rows.filter((r) => !have.has(r.date));
    const done = await attempt(async () => {
      for (const r of fresh) await call("utilities.save", { entry: { utility: importing.utility, date: r.date, reading: null, usage: r.usage, cost: null, notes: "Imported from a file" } });
      return fresh.length;
    });
    if (done !== undefined) { toast(`Added ${done} month${done === 1 ? "" : "s"}${fresh.length < importing.rows.length ? `. ${importing.rows.length - fresh.length} were already there.` : ""}`); setImporting(null); reload(); }
  };
  // Solar production next to the electricity bought, month by month.
  const solar = useMemo(() => {
    const sum = (u: Utility) => {
      const m = new Map<string, number>();
      for (const r of withUsage(data ?? [])) if (r.utility === u && r.used != null) m.set(r.date.slice(0, 7), (m.get(r.date.slice(0, 7)) ?? 0) + r.used);
      return m;
    };
    const made = sum("solar"), bought = sum("electricity");
    const months = [...made.keys()].filter((k) => bought.has(k)).sort().slice(-18);
    return {
      points: months.map((k) => ({ month: parseDate(`${k}-01`).toLocaleDateString(undefined, { month: "short", year: "2-digit" }), value: Math.round((made.get(k)! / Math.max(1, made.get(k)! + bought.get(k)!)) * 100) })),
      made: months.reduce((n, k) => n + made.get(k)!, 0), bought: months.reduce((n, k) => n + bought.get(k)!, 0),
    };
  }, [data]);
  const unit = (u: Utility) => (u === "electricity" || u === "solar" ? "kWh" : u === "gas" ? (settings.energy.gasUnit === "m3" ? "m³" : settings.energy.gasUnit) : "m³");
  const num = (v: number | string) => (v === "" ? null : Number(v));
  const add = async () => {
    const entry = { utility: x.utility, date: x.date, reading: num(x.reading), usage: num(x.usage), cost: num(x.cost), notes: "" };
    if (await attempt(() => call("utilities.save", { entry }), "Added")) { setX({ ...x, reading: "", usage: "", cost: "" }); reload(); }
  };
  const del = async (id: string) => { if (await attempt(() => call("utilities.delete", { id }))) reload(); };

  const month = (d: string) => parseDate(d).toLocaleDateString(undefined, { month: "short", year: "2-digit" });
  const charts = UTILITIES.map((u) => {
    const mine = rows.filter((r) => r.utility === u.value);
    const points = mine.filter((r) => (measure === "used" ? r.used != null : r.cost != null)).slice(-18)
      .map((r) => ({ month: month(r.date), value: Math.round(((measure === "used" ? r.used : r.cost) ?? 0) * 100) / 100 }));
    const year = today().slice(0, 4);
    const spent = mine.filter((r) => r.date.startsWith(year)).reduce((n, r) => n + (r.cost ?? 0), 0);
    return { ...u, count: mine.length, points, spent };
  }).filter((c) => c.count > 0);

  return (
    <>
      <PageHeader title="Energy & utilities" sub="Your prices, your meter readings and your bills" />
      <Stack gap="lg">
        <ProfileCard />
        <Card>
          <Text fw={800} mb="sm">Add a meter reading or a bill</Text>
          <Group align="flex-end" gap="sm">
            <Select w={150} label="Utility" allowDeselect={false} data={UTILITIES.map((u) => ({ value: u.value, label: `${u.emoji} ${u.label}` }))} value={x.utility} onChange={(v) => v && setX({ ...x, utility: v as Utility })} />
            <DateInput label="Date" value={x.date} onChange={(v) => setX({ ...x, date: v })} />
            <NumberInput w={130} label="Meter reading" min={0} value={x.reading} onChange={(v) => setX({ ...x, reading: v })} />
            <NumberInput w={130} label={`Used, in ${unit(x.utility)}`} min={0} value={x.usage} onChange={(v) => setX({ ...x, usage: v })} />
            <NumberInput w={120} label="Cost" min={0} decimalScale={2} prefix={settings.currency} value={x.cost} onChange={(v) => setX({ ...x, cost: v })} />
            <Button leftSection={<IconPlus size={16} />} disabled={x.reading === "" && x.usage === "" && x.cost === ""} onClick={add}>Add</Button>
          </Group>
          <Group justify="space-between" mt={8} gap="xs">
            <Text size="xs" c="dimmed" style={{ flex: 1, minWidth: 220 }}>Enter a reading, an amount used or a cost. With two readings, the app works out the amount used. For solar, enter what the panels made.</Text>
            <FileButton accept=".csv,text/csv,text/plain" onChange={pickCsv}>
              {(props) => <Button size="compact-sm" variant="light" leftSection={<IconUpload size={14} />} {...props}>Import a file from your energy company</Button>}
            </FileButton>
          </Group>
        </Card>

        {data && rows.length === 0 ? (
          <Card><Empty emoji="📈" title="No readings yet">Add a reading each month. The app shows how your use changes.</Empty></Card>
        ) : (
          <>
            <Group justify="space-between">
              <Text fw={800} fz="lg">By month</Text>
              <SegmentedControl value={measure} onChange={(v) => setMeasure(v as "used" | "cost")} data={[{ value: "used", label: "Amount used" }, { value: "cost", label: "Cost" }]} />
            </Group>
            <SimpleGrid cols={{ base: 1, md: Math.min(charts.length, 3) }} spacing="lg">
              {charts.map((c) => (
                <Card key={c.value}>
                  <Group justify="space-between" mb="md">
                    <Text fw={800}>{c.emoji} {c.label}{measure === "used" ? ` · ${unit(c.value)}` : ""}</Text>
                    {c.spent > 0 && <Text size="sm" c="dimmed">{wholeMoney(c.spent, settings.currency)} this year</Text>}
                  </Group>
                  {c.points.length === 0 ? (
                    <Text size="sm" c="dimmed" py="xl" ta="center">{measure === "used" ? "Add a second reading to see the amount used." : "No costs entered yet."}</Text>
                  ) : (
                    <BarChart h={200} data={c.points} dataKey="month" series={[{ name: "value", label: measure === "used" ? `Used (${unit(c.value)})` : "Cost", color: "orange.6" }]}
                      tickLine="none" gridAxis="x" withTooltip barChartProps={{ barCategoryGap: "22%" }} barProps={{ radius: [4, 4, 0, 0], maxBarSize: 36 }}
                      valueFormatter={(v) => (measure === "cost" ? `${settings.currency}${v.toLocaleString()}` : v.toLocaleString())} />
                  )}
                </Card>
              ))}
            </SimpleGrid>
            {solar.points.length > 0 && (
              <Card>
                <Group justify="space-between" mb={4}>
                  <Text fw={800}>☀️ Solar share of your electricity · %</Text>
                  <Text size="sm" c="dimmed">{Math.round(solar.made).toLocaleString()} kWh made · {Math.round(solar.bought).toLocaleString()} kWh bought</Text>
                </Group>
                <Text size="sm" c="dimmed" mb="md">For each month: what the panels made, as a share of that amount plus the electricity you bought.</Text>
                <BarChart h={200} data={solar.points} dataKey="month" series={[{ name: "value", label: "Solar share", color: "orange.6" }]} yAxisProps={{ domain: [0, 100] }}
                  tickLine="none" gridAxis="x" withTooltip barChartProps={{ barCategoryGap: "22%" }} barProps={{ radius: [4, 4, 0, 0], maxBarSize: 36 }} valueFormatter={(v) => `${v}%`} />
                <Text size="xs" c="dimmed" mt={8}>This is a rough picture. The app does not know how much solar power you sent back to the grid.</Text>
              </Card>
            )}
            <Card>
              <Text fw={800} mb="xs">All entries</Text>
              <Table.ScrollContainer minWidth={520}>
                <Table verticalSpacing={4} fz="sm">
                  <Table.Thead>
                    <Table.Tr><Table.Th>Date</Table.Th><Table.Th>Utility</Table.Th><Table.Th ta="right">Reading</Table.Th><Table.Th ta="right">Used</Table.Th><Table.Th ta="right">Cost</Table.Th><Table.Th /></Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {[...rows].reverse().map((r) => {
                      const u = UTILITIES.find((o) => o.value === r.utility)!;
                      return (
                        <Table.Tr key={r.id}>
                          <Table.Td className="nowrap">{fullDate(r.date)}</Table.Td>
                          <Table.Td>{u.emoji} {u.label}</Table.Td>
                          <Table.Td ta="right">{r.reading?.toLocaleString() ?? "—"}</Table.Td>
                          <Table.Td ta="right">{r.used != null ? `${(Math.round(r.used * 100) / 100).toLocaleString()} ${unit(r.utility)}` : "—"}</Table.Td>
                          <Table.Td ta="right">{r.cost != null ? `${settings.currency}${r.cost.toFixed(2)}` : "—"}</Table.Td>
                          <Table.Td ta="right"><ActionIcon variant="subtle" color="gray" size="sm" onClick={() => del(r.id)} aria-label="Delete entry"><IconTrash size={14} /></ActionIcon></Table.Td>
                        </Table.Tr>
                      );
                    })}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            </Card>
          </>
        )}
      </Stack>
      {importing && (
        <Modal opened onClose={() => setImporting(null)} title={<Text fw={800} fz="lg">Import from a file</Text>}>
          <Stack>
            <Text size="sm">The app read the column “{importing.column}” and added the rows up by month. It found {importing.rows.length} month{importing.rows.length === 1 ? "" : "s"}{importing.skipped ? ` and skipped ${importing.skipped} rows it could not read` : ""}.</Text>
            <Select label="These numbers are" allowDeselect={false} value={importing.utility} onChange={(v) => v && setImporting({ ...importing, utility: v as Utility })}
              data={UTILITIES.map((u) => ({ value: u.value, label: `${u.emoji} ${u.label}, in ${unit(u.value)}` }))} />
            <Table verticalSpacing={3} fz="sm">
              <Table.Tbody>
                {importing.rows.slice(-6).map((r) => <Table.Tr key={r.date}><Table.Td>{month(r.date)}</Table.Td><Table.Td ta="right">{r.usage.toLocaleString()} {unit(importing.utility)}</Table.Td></Table.Tr>)}
              </Table.Tbody>
            </Table>
            {importing.rows.length > 6 && <Text size="xs" c="dimmed">The table shows the last 6 months.</Text>}
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setImporting(null)}>Cancel</Button>
              <Button onClick={runImport}>Add {importing.rows.length} month{importing.rows.length === 1 ? "" : "s"}</Button>
            </Group>
          </Stack>
        </Modal>
      )}
    </>
  );
}
