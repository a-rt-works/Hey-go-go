// Food the household already has: use-by dates, a barcode reader and dinner ideas from Claude.
import { useState } from "react";
import { ActionIcon, Alert, Badge, Box, Button, Card, Group, Modal, SimpleGrid, Stack, Text, TextInput } from "@mantine/core";
import { IconBarcode, IconPlus, IconSparkles, IconX } from "@tabler/icons-react";
import { call } from "../api";
import type { CookIdea, PantryItem } from "../types";
import { Empty, attempt, navigate, toast, useApp, useData } from "../ui";
import { whenInfo } from "./homeUtil";
import { Scanner } from "./Scanner";

const ORDER = ["Produce", "Meat & Fish", "Dairy & Eggs", "Bakery", "Pantry", "Frozen", "Other"];
const EMOJI: Record<string, string> = { Produce: "🥦", "Meat & Fish": "🥩", "Dairy & Eggs": "🥚", Bakery: "🥖", Pantry: "🥫", Frozen: "🧊", Other: "🛒" };

function useByBadge(date: string | null | undefined) {
  const w = whenInfo(date ?? null, 3);
  if (!w) return null;
  const label = w.days < 0 ? "Past its date" : w.days <= 3 ? `Use ${w.label.toLowerCase()}` : w.label;
  return <Badge color={w.days < 0 ? "red" : w.color} variant="light" style={{ flexShrink: 0 }}>{label}</Badge>;
}

function Ideas({ onClose }: { onClose: () => void }) {
  const { data, error } = useData<{ ideas: CookIdea[] }>("pantry.suggest");
  return (
    <Modal opened onClose={onClose} size="lg" title={<Text fw={800} fz="lg">✨ Dinner from your pantry</Text>}>
      {error ? <Alert color="orange" variant="light">{error}</Alert> : !data ? <Text c="dimmed">Claude is reading your pantry…</Text> : (
        <Stack>
          {data.ideas.map((idea, i) => (
            <Card key={i} withBorder shadow="none" padding="sm">
              <Group justify="space-between" wrap="nowrap" align="flex-start">
                <Text fw={750}>{idea.title}</Text>
                {idea.recipeId && <Button size="compact-sm" variant="light" onClick={() => navigate(`/recipes/${idea.recipeId}`)}>Open the recipe</Button>}
              </Group>
              <Text size="sm" mt={4}>{idea.description}</Text>
              <Text size="xs" c="dimmed" mt={6}>Uses: {idea.uses.join(", ") || "—"}</Text>
              {idea.missing.length > 0 && (
                <Group gap="xs" mt={6}>
                  <Text size="xs" c="dimmed">Missing: {idea.missing.join(", ")}</Text>
                  <Button size="compact-xs" variant="subtle" onClick={async () => { for (const name of idea.missing) await call("shopping.save", { item: { name } }); toast("Added to the shopping list"); }}>Add to the shopping list</Button>
                </Group>
              )}
            </Card>
          ))}
          <Text size="xs" c="dimmed">The app sent Claude the names of your pantry food and your recipe titles. It sent nothing else.</Text>
        </Stack>
      )}
    </Modal>
  );
}

export function Pantry({ pantry }: { pantry: ReturnType<typeof useData<PantryItem[]>> }) {
  const { settings } = useApp();
  const [name, setName] = useState("");
  const [qty, setQty] = useState("");
  const [useBy, setUseBy] = useState("");
  const [scanning, setScanning] = useState(false);
  const [ideas, setIdeas] = useState(false);
  const [editing, setEditing] = useState<PantryItem | null>(null);
  const items = pantry.data ?? [];
  const add = async () => {
    if (!name.trim()) return;
    await attempt(() => call("pantry.save", { item: { name: name.trim(), qty: qty.trim(), useBy: useBy || null } }));
    setName(""); setQty(""); setUseBy("");
    pantry.reload();
  };
  const scanned = async (code: string) => {
    setScanning(false);
    const found = await attempt(() => call<{ name: string; qty: string }>("pantry.lookupBarcode", { code }));
    if (found) { setName(found.name); setQty(found.qty); toast("Found. Check the name, then add it."); }
  };
  const soon = items.filter((i) => (whenInfo(i.useBy ?? null)?.days ?? 99) <= 3).sort((a, b) => a.useBy!.localeCompare(b.useBy!));
  const groups = ORDER.map((c) => ({ c, list: items.filter((i) => (ORDER.includes(i.category) ? i.category : "Other") === c) })).filter((g) => g.list.length);
  return (
    <>
      <Card mb="lg">
        <Group wrap="wrap" align="flex-end" gap="sm">
          <TextInput style={{ flex: 1, minWidth: 200 }} size="md" placeholder="Add food you have at home…" value={name} onChange={(e) => setName(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <TextInput w={120} size="md" placeholder="How much" value={qty} onChange={(e) => setQty(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <TextInput type="date" w={160} size="md" value={useBy} onChange={(e) => setUseBy(e.currentTarget.value)} aria-label="Use by" title="Use by (optional)" />
          <ActionIcon size={42} variant="default" onClick={() => setScanning(true)} aria-label="Read a barcode" title="Read a barcode"><IconBarcode /></ActionIcon>
          <ActionIcon size={42} onClick={add} aria-label="Add to the pantry"><IconPlus /></ActionIcon>
        </Group>
        <Group justify="space-between" mt={8} gap="xs">
          <Text size="xs" c="dimmed" style={{ flex: 1, minWidth: 220 }}>The shopping list leaves out the food in your pantry. Add a use-by date to get a warning two days before.</Text>
          {items.length > 0 && (
            <Button size="compact-sm" variant="light" leftSection={<IconSparkles size={14} />}
              onClick={() => (settings.hasAi ? setIdeas(true) : toast("Set up Claude in Settings to get ideas.", true))}>What can we cook?</Button>
          )}
        </Group>
      </Card>
      {soon.length > 0 && (
        <Card mb="lg" style={{ borderColor: "var(--mantine-color-orange-5)" }}>
          <Text fw={800} mb="xs">⏳ Use soon</Text>
          <Stack gap={2}>
            {soon.map((i) => <Group key={i.id} justify="space-between" wrap="nowrap" py={3}><Text>{i.name}</Text>{useByBadge(i.useBy)}</Group>)}
          </Stack>
        </Card>
      )}
      {pantry.data && items.length === 0 ? (
        <Card><Empty emoji="🥫" title="Your pantry is empty">Add the food you always have, such as rice, oil and salt. Or tick items on the shopping list and move them here.</Empty></Card>
      ) : (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="lg">
          {groups.map((g) => (
            <Card key={g.c}>
              <Group justify="space-between" mb="xs">
                <Text fw={800}>{EMOJI[g.c]} {g.c}</Text>
                <Badge color="gray">{g.list.length}</Badge>
              </Group>
              <Stack gap={2}>
                {g.list.map((i) => (
                  <Group key={i.id} wrap="nowrap" py={5} gap="xs">
                    <Text style={{ flex: 1, cursor: "pointer" }} onClick={() => setEditing(i)} title="Change the date or the amount">{i.name}</Text>
                    {useByBadge(i.useBy)}
                    {i.qty && <Text size="sm" fw={650} c="dimmed" className="nowrap">{i.qty}</Text>}
                    <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Used up: ${i.name}`} title="Used up"
                      onClick={async () => { await call("pantry.delete", { id: i.id }); pantry.reload(); }}><IconX size={14} /></ActionIcon>
                  </Group>
                ))}
              </Stack>
            </Card>
          ))}
        </SimpleGrid>
      )}
      {scanning && <Scanner title="Read a barcode" formats={["ean_13", "ean_8", "upc_a", "upc_e"]} typedLabel="Or type the number under the barcode" typedPlaceholder="3017620422003" onResult={scanned} onClose={() => setScanning(false)} />}
      {ideas && <Ideas onClose={() => setIdeas(false)} />}
      {editing && (
        <Modal opened onClose={() => setEditing(null)} title={<Text fw={800} fz="lg">{editing.name}</Text>}>
          <Stack>
            <TextInput label="How much" value={editing.qty} onChange={(e) => setEditing({ ...editing, qty: e.currentTarget.value })} />
            <TextInput type="date" label="Use by" value={editing.useBy ?? ""} onChange={(e) => setEditing({ ...editing, useBy: e.currentTarget.value || null })} />
            <Box><Text size="xs" c="dimmed">The barcode reader asks Open Food Facts, a public product list, for the name. It sends the barcode number and nothing else.</Text></Box>
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setEditing(null)}>Cancel</Button>
              <Button onClick={async () => { if (await attempt(() => call("pantry.save", { item: editing }), "Saved")) { setEditing(null); pantry.reload(); } }}>Save</Button>
            </Group>
          </Stack>
        </Modal>
      )}
    </>
  );
}
