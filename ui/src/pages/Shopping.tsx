import { useState } from "react";
import { ActionIcon, Badge, Button, Card, Checkbox, Group, Progress, SimpleGrid, Stack, Tabs, Text, TextInput } from "@mantine/core";
import { IconArrowRight, IconPlus, IconRefresh, IconTrash, IconX } from "@tabler/icons-react";
import { call } from "../api";
import type { PantryItem, ShoppingItem } from "../types";
import { Empty, PageHeader, attempt, query, toast, useData } from "../ui";
import { addDays, today, weekStart } from "../util";

const ORDER = ["Produce", "Meat & Fish", "Dairy & Eggs", "Bakery", "Pantry", "Frozen", "Other"];
const EMOJI: Record<string, string> = { Produce: "🥦", "Meat & Fish": "🥩", "Dairy & Eggs": "🥚", Bakery: "🥖", Pantry: "🥫", Frozen: "🧊", Other: "🛒" };

/** Food the household already has. The shopping list leaves these items out. */
function Pantry({ pantry }: { pantry: ReturnType<typeof useData<PantryItem[]>> }) {
  const [name, setName] = useState("");
  const [qty, setQty] = useState("");
  const items = pantry.data ?? [];
  const add = async () => {
    if (!name.trim()) return;
    await attempt(() => call("pantry.save", { item: { name: name.trim(), qty: qty.trim() } }));
    setName(""); setQty("");
    pantry.reload();
  };
  const groups = ORDER.map((c) => ({ c, list: items.filter((i) => (ORDER.includes(i.category) ? i.category : "Other") === c) })).filter((g) => g.list.length);
  return (
    <>
      <Card mb="lg">
        <Group wrap="nowrap">
          <TextInput style={{ flex: 1 }} size="md" placeholder="Add food you have at home…" value={name} onChange={(e) => setName(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <TextInput w={120} size="md" placeholder="How much" value={qty} onChange={(e) => setQty(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <ActionIcon size={42} onClick={add} aria-label="Add to the pantry"><IconPlus /></ActionIcon>
        </Group>
        <Text size="xs" c="dimmed" mt={8}>When you build the shopping list from the meal plan, the app leaves out the food in your pantry.</Text>
      </Card>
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
                  <Group key={i.id} wrap="nowrap" py={5}>
                    <Text style={{ flex: 1 }}>{i.name}</Text>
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
    </>
  );
}

export default function Shopping() {
  const { data, reload, setData } = useData<ShoppingItem[]>("shopping.list");
  const pantry = useData<PantryItem[]>("pantry.list");
  const [tab, setTab] = useState<string | null>(query("tab") || "list");
  const [name, setName] = useState("");
  const [qty, setQty] = useState("");
  const items = data ?? [];
  const done = items.filter((i) => i.checked).length;

  const add = async () => {
    if (!name.trim()) return;
    await attempt(() => call("shopping.save", { item: { name: name.trim(), qty: qty.trim() } }));
    setName("");
    setQty("");
    reload();
  };
  const toggle = async (i: ShoppingItem) => {
    setData(items.map((x) => (x.id === i.id ? { ...x, checked: !x.checked } : x)));
    await call("shopping.save", { item: { ...i, checked: !i.checked } });
  };
  const regen = async () => {
    const s = weekStart(today());
    const r = await attempt(() => call<ShoppingItem[]>("shopping.generate", { start: s, end: addDays(s, 6) }), "Rebuilt from this week's meal plan");
    if (r) setData(r);
  };

  const groups = ORDER.map((c) => ({ c, list: items.filter((i) => (ORDER.includes(i.category) ? i.category : "Other") === c) })).filter((g) => g.list.length);

  return (
    <>
      <PageHeader
        title="Shopping list"
        sub={items.length ? `${done} of ${items.length} in the trolley` : "Built from your meal plan"}
        right={
          <Group>
            <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={regen}>From this week's plan</Button>
            {done > 0 && (
              <Button variant="light" color="teal" leftSection={<IconArrowRight size={16} />}
                onClick={async () => {
                  const r = await attempt(() => call<{ moved: number }>("pantry.fromShopping"));
                  if (r) { toast(`Moved ${r.moved} item${r.moved === 1 ? "" : "s"} to the pantry`); reload(); pantry.reload(); }
                }}>Move ticked to pantry</Button>
            )}
            {done > 0 && <Button variant="light" color="red" leftSection={<IconTrash size={16} />} onClick={async () => { await call("shopping.clearChecked"); reload(); }}>Clear ticked</Button>}
          </Group>
        }
      />
      <Tabs value={tab} onChange={setTab} variant="pills" radius="xl" mb="lg">
        <Tabs.List>
          <Tabs.Tab value="list">Shopping list</Tabs.Tab>
          <Tabs.Tab value="pantry">Pantry{pantry.data?.length ? ` (${pantry.data.length})` : ""}</Tabs.Tab>
        </Tabs.List>
      </Tabs>
      {tab === "pantry" ? <Pantry pantry={pantry} /> : <>
      {items.length > 0 && <Progress value={(done / items.length) * 100} color="teal" radius="xl" size="lg" mb="lg" />}
      <Card mb="lg">
        <Group wrap="nowrap">
          <TextInput style={{ flex: 1 }} size="md" placeholder="Add an item…" value={name} onChange={(e) => setName(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <TextInput w={120} size="md" placeholder="Qty" value={qty} onChange={(e) => setQty(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <ActionIcon size={42} onClick={add} aria-label="Add"><IconPlus /></ActionIcon>
        </Group>
      </Card>
      {items.length === 0 ? (
        <Card><Empty emoji="🛒" title="Your list is empty">Plan some meals, then tap “From this week's plan”.</Empty></Card>
      ) : (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="lg">
          {groups.map((g) => (
            <Card key={g.c}>
              <Group justify="space-between" mb="xs">
                <Text fw={800}>{EMOJI[g.c]} {g.c}</Text>
                <Badge color="gray">{g.list.filter((i) => !i.checked).length}</Badge>
              </Group>
              <Stack gap={2}>
                {g.list.map((i) => (
                  <Group key={i.id} wrap="nowrap" py={6} style={{ opacity: i.checked ? 0.45 : 1 }}>
                    <Checkbox size="md" radius="md" color="teal" checked={i.checked} onChange={() => toggle(i)} />
                    <Text style={{ flex: 1, textDecoration: i.checked ? "line-through" : undefined }} onClick={() => toggle(i)}>
                      {i.name}
                    </Text>
                    {i.qty && <Text size="sm" fw={650} c="dimmed" className="nowrap">{i.qty}</Text>}
                    <ActionIcon variant="subtle" color="gray" size="sm" onClick={async () => { await call("shopping.delete", { id: i.id }); reload(); }} aria-label="Remove"><IconX size={14} /></ActionIcon>
                  </Group>
                ))}
              </Stack>
            </Card>
          ))}
        </SimpleGrid>
      )}
      </>}
    </>
  );
}
