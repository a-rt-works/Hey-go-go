// Service providers: the plumber, the installer, the shop. Plus the quote request, which the person sends themselves.
import { useState } from "react";
import { ActionIcon, Box, Button, Card, Checkbox, CopyButton, Group, Modal, Select, SimpleGrid, Stack, Text, TextInput, Textarea } from "@mantine/core";
import { IconCopy, IconMail, IconPencil, IconPhone, IconPlus, IconTrash, IconWorld } from "@tabler/icons-react";
import { call } from "../api";
import { OfferLine } from "./Offers";
import type { Appliance, MaintenanceTask, Offer, Provider } from "../types";
import { Empty, ask, attempt, useApp, useData } from "../ui";
import { TRADES, ageYears, applianceInfo, tradeEmoji } from "./homeUtil";

export const blankProvider: Provider = { id: "", name: "", trade: "Other", phone: "", email: "", website: "", notes: "" };

export function ProviderEditor({ provider, onClose }: { provider: Provider; onClose: (saved: Provider | null, changed: boolean) => void }) {
  const [x, setX] = useState(provider);
  const save = async () => {
    const saved = await attempt(() => call<Provider>("providers.save", { provider: x }), "Saved");
    if (saved) onClose(saved, true);
  };
  const del = async () => {
    if (!(await ask(`Delete ${provider.name}?`, "Appliances and tasks keep their other details.", "Delete"))) return;
    if (await attempt(() => call("providers.delete", { id: provider.id }), "Deleted")) onClose(null, true);
  };
  return (
    <Modal opened onClose={() => onClose(null, false)} zIndex={350} title={<Text fw={800} fz="lg">{provider.id ? "Edit provider" : "Add a provider"}</Text>}>
      <Stack>
        <TextInput label="Name" placeholder="City Plumbing" value={x.name} onChange={(e) => setX({ ...x, name: e.currentTarget.value })} data-autofocus />
        <Select label="What they do" data={TRADES.map((t) => ({ value: t, label: `${tradeEmoji(t)} ${t}` }))} value={x.trade} onChange={(v) => v && setX({ ...x, trade: v })} />
        <SimpleGrid cols={2}>
          <TextInput label="Phone" type="tel" value={x.phone} onChange={(e) => setX({ ...x, phone: e.currentTarget.value })} />
          <TextInput label="Email" type="email" value={x.email} onChange={(e) => setX({ ...x, email: e.currentTarget.value })} />
        </SimpleGrid>
        <TextInput label="Website" placeholder="https://" value={x.website} onChange={(e) => setX({ ...x, website: e.currentTarget.value })} />
        <Textarea label="Notes" placeholder="Account number, opening hours, the person to ask for…" autosize minRows={2} value={x.notes} onChange={(e) => setX({ ...x, notes: e.currentTarget.value })} />
        <Group justify="space-between">
          {provider.id ? <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={del}>Delete</Button> : <span />}
          <Group>
            <Button variant="default" onClick={() => onClose(null, false)}>Cancel</Button>
            <Button disabled={!x.name.trim()} onClick={save}>Save</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

const href = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`);

/** Phone, email and website buttons for one provider. */
export function ContactButtons({ p, size = "compact-sm" }: { p: Provider; size?: string }) {
  return (
    <Group gap={6}>
      {p.phone && <Button size={size} variant="light" component="a" href={`tel:${p.phone.replace(/[^\d+]/g, "")}`} leftSection={<IconPhone size={14} />}>{p.phone}</Button>}
      {p.email && <Button size={size} variant="default" component="a" href={`mailto:${p.email}`} leftSection={<IconMail size={14} />}>Email</Button>}
      {p.website && <Button size={size} variant="default" component="a" href={href(p.website)} target="_blank" rel="noreferrer" leftSection={<IconWorld size={14} />}>Website</Button>}
    </Group>
  );
}

/**
 * Write a request for a quote. The person chooses each detail to include and sends the text themselves.
 * The app sends nothing.
 */
export function QuoteDialog({ appliance, replacement, providers, installers, onClose }: { appliance: Appliance; replacement?: string; providers: Provider[]; installers?: Offer[]; onClose: () => void }) {
  const { settings } = useApp();
  const [to, setTo] = useState<string | null>(appliance.providerId);
  const [kind, setKind] = useState(replacement ? "replace" : "repair");
  const [extra, setExtra] = useState("");
  const age = ageYears(appliance);
  const facts = [
    { key: "type", label: "Type", value: appliance.category },
    { key: "brand", label: "Brand and model", value: [appliance.brand, appliance.model].filter(Boolean).join(" ") },
    { key: "age", label: "Age", value: age != null ? `about ${Math.round(age)} years` : "" },
    { key: "fuel", label: "Runs on", value: appliance.fuel === "none" ? "" : appliance.fuel },
    { key: "place", label: "Where it is", value: appliance.location },
    { key: "serial", label: "Serial number", value: appliance.serial },
  ].filter((f) => f.value);
  // The serial number stays out unless the person ticks it.
  const [include, setInclude] = useState<string[]>(facts.filter((f) => f.key !== "serial").map((f) => f.key));
  const provider = providers.find((p) => p.id === to);

  const ask1 = kind === "replace"
    ? `I would like a quote to replace my ${appliance.category.toLowerCase()}${replacement ? ` with ${replacement}` : ""}.`
    : kind === "service" ? `I would like a quote to service my ${appliance.category.toLowerCase()}.` : `I would like a quote to repair my ${appliance.category.toLowerCase()}.`;
  const lines = [
    `Hello${provider ? ` ${provider.name}` : ""},`, "", ask1, "",
    ...(include.length ? ["Details:", ...facts.filter((f) => include.includes(f.key)).map((f) => `- ${f.label}: ${f.value}`), ""] : []),
    ...(extra.trim() ? [extra.trim(), ""] : []),
    "Please tell me the price, what the price includes, and when you could do the work.", "", "Thank you",
    ...(settings.householdName ? [settings.householdName] : []),
  ];
  const text = lines.join("\n");
  const subject = `Quote request: ${appliance.category}`;

  return (
    <Modal opened onClose={onClose} size="lg" zIndex={350} title={<Text fw={800} fz="lg">Ask for a quote</Text>}>
      <Stack>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <Select label="Work" value={kind} onChange={(v) => v && setKind(v)} data={[{ value: "replace", label: "Replace it" }, { value: "repair", label: "Repair it" }, { value: "service", label: "Service it" }]} />
          <Select label="To" clearable placeholder="Nobody yet" value={to} onChange={setTo} data={providers.map((p) => ({ value: p.id, label: `${tradeEmoji(p.trade)} ${p.name}` }))} />
        </SimpleGrid>
        <Box>
          <Text size="sm" fw={600} mb={6}>Details to include</Text>
          <Checkbox.Group value={include} onChange={setInclude}>
            <Group gap="md">{facts.map((f) => <Checkbox key={f.key} value={f.key} label={f.label} />)}</Group>
          </Checkbox.Group>
        </Box>
        <Textarea label="Anything to add" placeholder="The problem, the access, the days that suit you…" autosize minRows={2} value={extra} onChange={(e) => setExtra(e.currentTarget.value)} />
        <Card withBorder p="sm" style={{ whiteSpace: "pre-wrap", fontSize: 14 }}>{text}</Card>
        <Text size="xs" c="dimmed">The app sends nothing. You send this text yourself, so you decide who sees it.</Text>
        {(installers?.length ?? 0) > 0 && (
          <Box>
            <Text size="sm" fw={600} mb={6}>Installers to ask</Text>
            <Stack gap={4}>{installers!.map((o) => <OfferLine key={o.id} offer={o} />)}</Stack>
            <Text size="xs" c="dimmed" mt={4}>These installers paid to appear here. The app tells them nothing about you.</Text>
          </Box>
        )}
        <Group justify="flex-end">
          <CopyButton value={text}>
            {({ copied, copy }) => <Button variant="default" leftSection={<IconCopy size={16} />} onClick={copy}>{copied ? "Copied" : "Copy the text"}</Button>}
          </CopyButton>
          <Button component="a" leftSection={<IconMail size={16} />} href={`mailto:${provider?.email ?? ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`}>Open in email</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

export function ProvidersPanel({ tasks, appliances }: { tasks: MaintenanceTask[]; appliances: Appliance[] }) {
  const { data, reload } = useData<Provider[]>("providers.list");
  const [editing, setEditing] = useState<Provider | null>(null);
  const list = data ?? [];
  return (
    <>
      <Group justify="space-between" mb="md">
        <Text c="dimmed" size="sm">The people and shops you call for your home. Link a provider to a task or an appliance.</Text>
        <Button variant="light" leftSection={<IconPlus size={16} />} onClick={() => setEditing(blankProvider)}>Add provider</Button>
      </Group>
      {data && list.length === 0 ? (
        <Card><Empty emoji="👷" title="No providers yet">Add your plumber, your electrician or the shop that sold your appliances.</Empty></Card>
      ) : (
        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
          {list.map((p) => {
            const uses = [...appliances.filter((a) => a.providerId === p.id).map((a) => `${applianceInfo(a.category).emoji} ${a.name}`), ...tasks.filter((t) => t.providerId === p.id).map((t) => t.name)];
            return (
              <Card key={p.id}>
                <Group wrap="nowrap" align="flex-start" gap="sm">
                  <Text fz={30} lh={1}>{tradeEmoji(p.trade)}</Text>
                  <Box style={{ flex: 1, minWidth: 0 }}>
                    <Text fw={750} truncate>{p.name}</Text>
                    <Text size="sm" c="dimmed">{p.trade}</Text>
                  </Box>
                  <ActionIcon variant="subtle" color="gray" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}><IconPencil size={17} /></ActionIcon>
                </Group>
                {p.notes && <Text size="sm" mt="xs" style={{ whiteSpace: "pre-wrap" }}>{p.notes}</Text>}
                {uses.length > 0 && <Text size="xs" c="dimmed" mt="xs" lineClamp={2}>For: {uses.join(", ")}</Text>}
                <Box mt="sm"><ContactButtons p={p} /></Box>
              </Card>
            );
          })}
        </SimpleGrid>
      )}
      {editing && <ProviderEditor key={editing.id || "new"} provider={editing} onClose={(_, changed) => { setEditing(null); if (changed) reload(); }} />}
    </>
  );
}
