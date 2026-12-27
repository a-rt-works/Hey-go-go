// Cars and pets: the dates that are easy to forget.
import { useState } from "react";
import { ActionIcon, Badge, Box, Button, Card, Group, Modal, NumberInput, Select, SimpleGrid, Stack, Tabs, Text, TextInput, Textarea } from "@mantine/core";
import { IconPlus, IconTrash, IconX } from "@tabler/icons-react";
import { call } from "../api";
import type { Pet, PetEvent, Provider, Vehicle } from "../types";
import { Empty, PageHeader, ask, attempt, navigate, query, useData } from "../ui";
import { fullDate, today } from "../util";
import { CAR_EMOJI, PET_EMOJI, PET_EVENT_KINDS, tradeEmoji, whenInfo } from "./homeUtil";

function EmojiPick({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <Group gap={4}>
      {options.map((e) => (
        <ActionIcon key={e} size="lg" variant={value === e ? "filled" : "default"} onClick={() => onChange(e)} aria-label={e} aria-pressed={value === e}><Text fz={18}>{e}</Text></ActionIcon>
      ))}
    </Group>
  );
}

/** A date field that can also be empty. */
function OptionalDate({ label, value, onChange }: { label: string; value: string | null; onChange: (v: string | null) => void }) {
  return <TextInput type="date" label={label} value={value ?? ""} onChange={(e) => onChange(e.currentTarget.value || null)} />;
}

// ---------------- cars ----------------

const CAR_DATES: { key: "insuranceUntil" | "inspectionUntil" | "serviceDue" | "tyresDue"; label: string; short: string }[] = [
  { key: "insuranceUntil", label: "Insurance ends", short: "Insurance" },
  { key: "inspectionUntil", label: "Inspection due", short: "Inspection" },
  { key: "serviceDue", label: "Next service", short: "Service" },
  { key: "tyresDue", label: "Tyre change", short: "Tyres" },
];
const blankCar: Vehicle = { id: "", name: "", emoji: "🚗", make: "", model: "", year: null, plate: "", odometer: null, insuranceUntil: null, inspectionUntil: null, serviceDue: null, tyresDue: null, notes: "" };

function CarEditor({ car, onClose }: { car: Vehicle; onClose: (changed: boolean) => void }) {
  const [x, setX] = useState(car);
  const save = async () => {
    if (await attempt(() => call("vehicles.save", { vehicle: x }), "Saved")) onClose(true);
  };
  const del = async () => {
    if (!(await ask(`Delete “${car.name}”?`, undefined, "Delete"))) return;
    if (await attempt(() => call("vehicles.delete", { id: car.id }), "Deleted")) onClose(true);
  };
  return (
    <Modal opened onClose={() => onClose(false)} size="lg" title={<Text fw={800} fz="lg">{car.id ? "Edit vehicle" : "Add a vehicle"}</Text>}>
      <Stack>
        <EmojiPick value={x.emoji} options={CAR_EMOJI} onChange={(emoji) => setX({ ...x, emoji })} />
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput label="Name" placeholder="Family car" value={x.name} onChange={(e) => setX({ ...x, name: e.currentTarget.value })} data-autofocus />
          <TextInput label="Number plate" value={x.plate} onChange={(e) => setX({ ...x, plate: e.currentTarget.value })} />
          <TextInput label="Make" placeholder="Toyota" value={x.make} onChange={(e) => setX({ ...x, make: e.currentTarget.value })} />
          <TextInput label="Model" placeholder="Corolla" value={x.model} onChange={(e) => setX({ ...x, model: e.currentTarget.value })} />
          <NumberInput label="Year" min={1950} max={2100} value={x.year ?? ""} onChange={(v) => setX({ ...x, year: v === "" ? null : Number(v) })} />
          <NumberInput label="Odometer" thousandSeparator min={0} value={x.odometer ?? ""} onChange={(v) => setX({ ...x, odometer: v === "" ? null : Number(v) })} />
          {CAR_DATES.map((d) => <OptionalDate key={d.key} label={d.label} value={x[d.key]} onChange={(v) => setX({ ...x, [d.key]: v })} />)}
        </SimpleGrid>
        <Textarea label="Notes" placeholder="Tyre size, oil type, the garage you use…" autosize minRows={2} value={x.notes} onChange={(e) => setX({ ...x, notes: e.currentTarget.value })} />
        <Text size="xs" c="dimmed">The app reminds you 14 days before each date, and on the day.</Text>
        <Group justify="space-between">
          {car.id ? <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={del}>Delete</Button> : <span />}
          <Group>
            <Button variant="default" onClick={() => onClose(false)}>Cancel</Button>
            <Button disabled={!x.name.trim()} onClick={save}>Save</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

function CarsPanel() {
  const { data, reload } = useData<Vehicle[]>("vehicles.list");
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const cars = data ?? [];
  return (
    <>
      <Group justify="flex-end" mb="lg"><Button leftSection={<IconPlus size={16} />} onClick={() => setEditing(blankCar)}>Add vehicle</Button></Group>
      {data && cars.length === 0 ? (
        <Card><Empty emoji="🚗" title="No vehicles yet">Add a car, a motorbike or a bike. The app reminds you about the insurance, the inspection, the service and the tyres.</Empty></Card>
      ) : (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="lg">
          {cars.map((c) => (
            <Card key={c.id} className="hgg-hover" onClick={() => setEditing(c)}>
              <Group wrap="nowrap" gap="sm" mb="sm">
                <Text fz={36} lh={1}>{c.emoji}</Text>
                <Box style={{ flex: 1, minWidth: 0 }}>
                  <Text fw={750} truncate>{c.name}</Text>
                  <Text size="sm" c="dimmed" truncate>{[c.make, c.model, c.year, c.plate].filter(Boolean).join(" · ") || "No details yet"}</Text>
                </Box>
              </Group>
              <Stack gap={4}>
                {CAR_DATES.filter((d) => c[d.key]).map((d) => {
                  const w = whenInfo(c[d.key], 30)!;
                  return <Group key={d.key} justify="space-between" gap="xs"><Text size="sm">{d.short}</Text><Badge color={w.color} variant="light">{w.days > 30 ? fullDate(c[d.key]!) : w.label}</Badge></Group>;
                })}
                {CAR_DATES.every((d) => !c[d.key]) && <Text size="sm" c="dimmed">Add dates to get reminders.</Text>}
              </Stack>
            </Card>
          ))}
        </SimpleGrid>
      )}
      {editing && <CarEditor key={editing.id || "new"} car={editing} onClose={(c) => { setEditing(null); if (c) reload(); }} />}
    </>
  );
}

// ---------------- pets ----------------

const blankPet: Pet = { id: "", name: "", emoji: "🐶", species: "", birthday: null, food: "", providerId: null, notes: "" };

function PetEditor({ pet, events, providers, onClose }: { pet: Pet; events: PetEvent[]; providers: Provider[]; onClose: (changed: boolean) => void }) {
  const [x, setX] = useState(pet);
  const [list, setList] = useState(events);
  const [changed, setChanged] = useState(false);
  const [ev, setEv] = useState<{ kind: string; name: string; date: string; nextDue: string }>({ kind: "vaccine", name: "", date: today(), nextDue: "" });
  const save = async () => {
    if (await attempt(() => call("pets.save", { pet: x }), "Saved")) onClose(true);
  };
  const del = async () => {
    if (!(await ask(`Delete ${pet.name}?`, "The record of vet visits is deleted too.", "Delete"))) return;
    if (await attempt(() => call("pets.delete", { id: pet.id }), "Deleted")) onClose(true);
  };
  const addEvent = async () => {
    const saved = await attempt(() => call<PetEvent>("petEvents.save", { event: { petId: pet.id, kind: ev.kind, name: ev.name.trim(), date: ev.date || null, nextDue: ev.nextDue || null } }));
    if (!saved) return;
    setList([saved, ...list]);
    setEv({ ...ev, name: "", nextDue: "" });
    setChanged(true);
  };
  const removeEvent = async (e: PetEvent) => {
    await attempt(() => call("petEvents.delete", { id: e.id }));
    setList(list.filter((o) => o.id !== e.id));
    setChanged(true);
  };
  return (
    <Modal opened onClose={() => onClose(changed)} size="lg" title={<Text fw={800} fz="lg">{pet.id ? pet.name : "Add a pet"}</Text>}>
      <Stack>
        <EmojiPick value={x.emoji} options={PET_EMOJI} onChange={(emoji) => setX({ ...x, emoji })} />
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput label="Name" placeholder="Biscuit" value={x.name} onChange={(e) => setX({ ...x, name: e.currentTarget.value })} data-autofocus />
          <TextInput label="Kind of animal and breed" placeholder="Dog, labrador" value={x.species} onChange={(e) => setX({ ...x, species: e.currentTarget.value })} />
          <OptionalDate label="Birthday" value={x.birthday} onChange={(v) => setX({ ...x, birthday: v })} />
          <TextInput label="Food" placeholder="Brand, and how much each day" value={x.food} onChange={(e) => setX({ ...x, food: e.currentTarget.value })} />
        </SimpleGrid>
        {providers.length > 0 && (
          <Select label="Vet" clearable placeholder="Nobody" value={x.providerId} onChange={(v) => setX({ ...x, providerId: v })}
            data={providers.map((p) => ({ value: p.id, label: `${tradeEmoji(p.trade)} ${p.name}` }))} />
        )}
        <Textarea label="Notes" placeholder="Chip number, insurance, allergies…" autosize minRows={2} value={x.notes} onChange={(e) => setX({ ...x, notes: e.currentTarget.value })} />
        {pet.id && (
          <Box>
            <Text fw={700} size="sm" mb={6}>Vet visits, vaccines and medicine</Text>
            <Group align="flex-end" gap="xs">
              <Select w={130} label="Kind" allowDeselect={false} value={ev.kind} onChange={(v) => v && setEv({ ...ev, kind: v })} data={PET_EVENT_KINDS.map((k) => ({ value: k.value, label: `${k.emoji} ${k.label}` }))} />
              <TextInput style={{ flex: 1, minWidth: 140 }} label="What" placeholder="Rabies vaccine" value={ev.name} onChange={(e) => setEv({ ...ev, name: e.currentTarget.value })} />
              <TextInput type="date" w={150} label="Given on" value={ev.date} onChange={(e) => setEv({ ...ev, date: e.currentTarget.value })} />
              <TextInput type="date" w={150} label="Next due" value={ev.nextDue} onChange={(e) => setEv({ ...ev, nextDue: e.currentTarget.value })} />
              <Button variant="light" disabled={!ev.name.trim()} onClick={addEvent}>Add</Button>
            </Group>
            <Stack gap={0} mt="xs">
              {list.map((e) => {
                const w = whenInfo(e.nextDue, 14);
                return (
                  <Group key={e.id} wrap="nowrap" py={6} className="hgg-row">
                    <Text>{PET_EVENT_KINDS.find((k) => k.value === e.kind)?.emoji}</Text>
                    <Box style={{ flex: 1, minWidth: 0 }}>
                      <Text size="sm" fw={650} truncate>{e.name}</Text>
                      <Text size="xs" c="dimmed">{e.date ? fullDate(e.date) : "No date"}</Text>
                    </Box>
                    {w && <Badge color={w.color} variant="light">Next: {w.label}</Badge>}
                    <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Delete ${e.name}`} onClick={() => removeEvent(e)}><IconX size={14} /></ActionIcon>
                  </Group>
                );
              })}
            </Stack>
          </Box>
        )}
        <Group justify="space-between">
          {pet.id ? <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={del}>Delete</Button> : <span />}
          <Group>
            <Button variant="default" onClick={() => onClose(changed)}>{changed ? "Close" : "Cancel"}</Button>
            <Button disabled={!x.name.trim()} onClick={save}>{pet.id ? "Save" : "Save, then add vet visits"}</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

function PetsPanel() {
  const { data, reload } = useData<Pet[]>("pets.list");
  const events = useData<PetEvent[]>("petEvents.list");
  const providers = useData<Provider[]>("providers.list");
  const [editing, setEditing] = useState<Pet | null>(null);
  const pets = data ?? [];
  const again = () => { reload(); events.reload(); };
  return (
    <>
      <Group justify="flex-end" mb="lg"><Button leftSection={<IconPlus size={16} />} onClick={() => setEditing(blankPet)}>Add pet</Button></Group>
      {data && pets.length === 0 ? (
        <Card><Empty emoji="🐾" title="No pets yet">Add a pet to record vet visits, vaccines and medicine. The app reminds you a week before the next one.</Empty></Card>
      ) : (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="lg">
          {pets.map((p) => {
            const due = (events.data ?? []).filter((e) => e.petId === p.id && e.nextDue).sort((a, b) => a.nextDue!.localeCompare(b.nextDue!));
            const age = p.birthday ? Math.floor((Date.now() - new Date(p.birthday).getTime()) / (365.25 * 86400000)) : null;
            return (
              <Card key={p.id} className="hgg-hover" onClick={() => setEditing(p)}>
                <Group wrap="nowrap" gap="sm" mb="sm">
                  <Text fz={36} lh={1}>{p.emoji}</Text>
                  <Box style={{ flex: 1, minWidth: 0 }}>
                    <Text fw={750} truncate>{p.name}</Text>
                    <Text size="sm" c="dimmed" truncate>{[p.species, age != null ? `${age} year${age === 1 ? "" : "s"} old` : ""].filter(Boolean).join(" · ") || "No details yet"}</Text>
                  </Box>
                </Group>
                <Stack gap={4}>
                  {due.slice(0, 3).map((e) => {
                    const w = whenInfo(e.nextDue, 14)!;
                    return <Group key={e.id} justify="space-between" gap="xs" wrap="nowrap"><Text size="sm" truncate>{e.name}</Text><Badge color={w.color} variant="light" style={{ flexShrink: 0 }}>{w.label}</Badge></Group>;
                  })}
                  {due.length === 0 && <Text size="sm" c="dimmed">{p.food ? `Food: ${p.food}` : "Nothing is due."}</Text>}
                </Stack>
              </Card>
            );
          })}
        </SimpleGrid>
      )}
      {editing && (
        <PetEditor key={editing.id || "new"} pet={editing} events={(events.data ?? []).filter((e) => e.petId === editing.id)} providers={providers.data ?? []}
          onClose={(c) => { setEditing(null); if (c) again(); }} />
      )}
    </>
  );
}

export default function Cars() {
  const [tab, setTab] = useState<string>(query("tab") || "cars");
  return (
    <>
      <PageHeader title="Cars & pets" sub="Insurance, inspections, vet visits and vaccines" />
      <Tabs value={tab} onChange={(t) => { if (t) { setTab(t); navigate(`/cars?tab=${t}`); } }} variant="pills" radius="xl" keepMounted={false}>
        <Tabs.List mb="lg">
          <Tabs.Tab value="cars">🚗 Cars</Tabs.Tab>
          <Tabs.Tab value="pets">🐾 Pets</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="cars"><CarsPanel /></Tabs.Panel>
        <Tabs.Panel value="pets"><PetsPanel /></Tabs.Panel>
      </Tabs>
    </>
  );
}
