// The home energy profile, and the meter readings and bills for electricity, gas and water.
import { useMemo, useState } from "react";
import { BarChart } from "@mantine/charts";
import { ActionIcon, Anchor, Button, Card, Group, NumberInput, SegmentedControl, Select, SimpleGrid, Stack, Switch, Table, Text, TextInput } from "@mantine/core";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { call } from "../api";
import type { EnergySettings, Utility, UtilityEntry } from "../types";
import { Empty, PageHeader, attempt, useApp, useData } from "../ui";
import { fullDate, parseDate, today } from "../util";
import { DateInput } from "./DateInput";
import { REGIONS, TYPICAL_HEAT_KWH, wholeMoney } from "./homeUtil";

const UTILITIES: { value: Utility; label: string; emoji: string }[] = [
  { value: "electricity", label: "Electricity", emoji: "⚡" }, { value: "gas", label: "Gas", emoji: "🔥" }, { value: "water", label: "Water", emoji: "🚰" },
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
  const unit = (u: Utility) => (u === "electricity" ? "kWh" : u === "gas" ? (settings.energy.gasUnit === "m3" ? "m³" : settings.energy.gasUnit) : "m³");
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
          <Text size="xs" c="dimmed" mt={8}>Enter a reading, an amount used or a cost. With two readings, the app works out the amount used.</Text>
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
    </>
  );
}
