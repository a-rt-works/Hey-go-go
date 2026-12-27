import { useState } from "react";
import { ActionIcon, Box, Button, Card, Center, ColorSwatch, Group, Popover, SegmentedControl, SimpleGrid, Stack, Text, TextInput, Title, UnstyledButton } from "@mantine/core";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { call } from "../api";
import { JoinDialog } from "./Pairing";
import type { Member } from "../types";
import { attempt, useApp } from "../ui";
import { AVATARS, COLORS, defaultTargets } from "../util";

type Draft = Pick<Member, "name" | "kind" | "avatar" | "color">;

const START: Draft[] = [
  { name: "", kind: "adult", avatar: "🦊", color: COLORS[0] },
  { name: "", kind: "adult", avatar: "🐻", color: COLORS[1] },
  { name: "", kind: "child", avatar: "🦖", color: COLORS[2] },
  { name: "", kind: "child", avatar: "🦄", color: COLORS[4] },
];

export function AvatarPicker({ value, color, onChange }: { value: string; color: string; onChange: (p: { avatar?: string; color?: string }) => void }) {
  return (
    <Popover width={300} position="bottom-start" shadow="md" withArrow>
      <Popover.Target>
        <UnstyledButton
          aria-label="Choose avatar"
          style={{ width: 52, height: 52, borderRadius: "50%", fontSize: 28, display: "grid", placeItems: "center", flex: "none",
            background: `color-mix(in srgb, ${color} 22%, transparent)`, boxShadow: `inset 0 0 0 2.5px ${color}` }}
        >
          {value}
        </UnstyledButton>
      </Popover.Target>
      <Popover.Dropdown>
        <SimpleGrid cols={8} spacing={4}>
          {AVATARS.map((a) => (
            <UnstyledButton key={a} onClick={() => onChange({ avatar: a })} fz={20} p={4}
              style={{ borderRadius: 8, background: a === value ? "var(--mantine-color-orange-light)" : undefined, textAlign: "center" }}>
              {a}
            </UnstyledButton>
          ))}
        </SimpleGrid>
        <Group gap={6} mt="sm">
          {COLORS.map((c) => (
            <ColorSwatch key={c} color={c} component="button" onClick={() => onChange({ color: c })}
              style={{ cursor: "pointer", outline: c === color ? "2px solid var(--mantine-color-text)" : undefined, outlineOffset: 2 }} />
          ))}
        </Group>
      </Popover.Dropdown>
    </Popover>
  );
}

export default function Onboarding() {
  const [joining, setJoining] = useState(false);
  const { refresh } = useApp();
  const [house, setHouse] = useState("");
  const [rows, setRows] = useState<Draft[]>(START);
  const [busy, setBusy] = useState(false);

  const update = (i: number, patch: Partial<Draft>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const named = rows.filter((r) => r.name.trim());

  const save = async () => {
    setBusy(true);
    await attempt(async () => {
      const members = named.map((r) => ({
        ...r,
        name: r.name.trim(),
        targets: defaultTargets(r.kind),
        kbLight: r.kind === "adult" ? 8 : 4,
        kbMedium: r.kind === "adult" ? 12 : 6,
        kbHeavy: r.kind === "adult" ? 16 : 8,
      }));
      await call("household.setup", { members, householdName: house.trim() || "Our family" });
      await refresh();
    });
    setBusy(false);
  };

  return (
    <Center mih="100vh" p="md" className="hgg-safe" style={{ background: "radial-gradient(80% 60% at 50% 0%, var(--mantine-color-orange-light), var(--mantine-color-body))" }}>
      <Stack w="100%" maw={680} gap="lg">
        <Stack align="center" gap={6} ta="center">
          <img src="/icon.svg" alt="" width={76} height={76} style={{ borderRadius: 20 }} />
          <Title order={1} mt="sm" fw={850}>Welcome to Hey Go Go</Title>
          <Text c="dimmed" maw={460}>Recipes, meal plans and training for the whole family: kettlebells, cycling and Pilates. Who's on the team?</Text>
        </Stack>

        <Card>
          <Stack>
            <TextInput label="Household name" placeholder="The Smiths" value={house} onChange={(e) => setHouse(e.currentTarget.value)} size="md" />
            {rows.map((r, i) => (
              <Group key={i} wrap="nowrap" gap="sm">
                <AvatarPicker value={r.avatar} color={r.color} onChange={(p) => update(i, p)} />
                <TextInput
                  style={{ flex: 1, minWidth: 0 }}
                  size="md"
                  placeholder={r.kind === "adult" ? "Adult's name" : "Kid's name"}
                  value={r.name}
                  onChange={(e) => update(i, { name: e.currentTarget.value })}
                />
                <SegmentedControl
                  size="sm"
                  value={r.kind}
                  onChange={(v) => update(i, { kind: v as Draft["kind"] })}
                  data={[{ value: "adult", label: "Adult" }, { value: "child", label: "Kid" }]}
                />
                <ActionIcon variant="subtle" color="gray" size="lg" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove">
                  <IconTrash size={18} />
                </ActionIcon>
              </Group>
            ))}
            <Box>
              <Button variant="subtle" leftSection={<IconPlus size={17} />}
                onClick={() => setRows([...rows, { name: "", kind: "child", avatar: AVATARS[rows.length % AVATARS.length], color: COLORS[rows.length % COLORS.length] }])}>
                Add someone
              </Button>
            </Box>
          </Stack>
        </Card>

        <Button size="xl" radius="xl" disabled={named.length === 0} loading={busy} onClick={save}>
          Let's go{named.length ? ` · ${named.length} ${named.length === 1 ? "person" : "people"}` : ""}
        </Button>
        <Text ta="center" size="xs" c="dimmed">Everything stays on this device. You can change all of this later in Settings.</Text>
        <Button variant="subtle" onClick={() => setJoining(true)}>Your family already uses the app? Join a household</Button>
        {joining && <JoinDialog onClose={() => setJoining(false)} />}
      </Stack>
    </Center>
  );
}
