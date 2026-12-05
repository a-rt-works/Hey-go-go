import { useState } from "react";
import {
  Accordion, Alert, Badge, Box, Button, Card, Code, FileButton, Group, Modal, MultiSelect, NumberInput, PasswordInput, SegmentedControl, Select,
  SimpleGrid, Stack, Text, TextInput,
} from "@mantine/core";
import { IconCloud, IconDatabase, IconDownload, IconPlus, IconSparkles, IconTerminal2, IconTrash, IconUpload, IconUsers } from "@tabler/icons-react";
import { call, serverUrl, setServerUrl, testServer, transportLabel } from "../api";
import type { Member, Settings } from "../types";
import { Avatar, PageHeader, ask, attempt, toast, useApp } from "../ui";
import { AVATARS, COLORS, KB_SIZES, defaultTargets, fromKg } from "../util";
import { AvatarPicker } from "./Onboarding";

function MemberEditor({ m, onClose }: { m: Member; onClose: (changed: boolean) => void }) {
  const { settings } = useApp();
  const [x, setX] = useState<Member>(m);
  const bellOpts = KB_SIZES.map((k) => ({ value: String(k), label: settings.units === "imperial" ? `${Math.round(k * 2.20462)} lb (${k} kg)` : `${k} kg` }));
  const save = async () => {
    if (await attempt(() => call("members.save", { member: x }), "Saved")) onClose(true);
  };
  const del = async () => {
    if (!(await ask(`Remove ${m.name}?`, "Their food log, workouts and schedule are deleted too.", "Remove"))) return;
    if (await attempt(() => call("members.delete", { id: m.id }), "Removed")) onClose(true);
  };
  const t = x.targets;
  return (
    <Modal opened onClose={() => onClose(false)} size="lg" title={<Text fw={800} fz="lg">{m.id ? `Edit ${m.name}` : "Add family member"}</Text>}>
      <Stack>
        <Group wrap="nowrap">
          <AvatarPicker value={x.avatar} color={x.color} onChange={(p) => setX({ ...x, ...p })} />
          <TextInput style={{ flex: 1 }} label="Name" value={x.name} onChange={(e) => setX({ ...x, name: e.currentTarget.value })} />
          <Box>
            <Text size="sm" fw={500} mb={4}>Type</Text>
            <SegmentedControl value={x.kind} onChange={(v) => setX({ ...x, kind: v as Member["kind"] })} data={[{ value: "adult", label: "Adult" }, { value: "child", label: "Kid" }]} />
          </Box>
        </Group>
        <Text fw={700} mt="xs">🎯 Daily nutrition targets</Text>
        <SimpleGrid cols={4}>
          <NumberInput label="kcal" value={t.calories} onChange={(v) => setX({ ...x, targets: { ...t, calories: Number(v) || 0 } })} />
          <NumberInput label="Protein g" value={t.protein} onChange={(v) => setX({ ...x, targets: { ...t, protein: Number(v) || 0 } })} />
          <NumberInput label="Carbs g" value={t.carbs} onChange={(v) => setX({ ...x, targets: { ...t, carbs: Number(v) || 0 } })} />
          <NumberInput label="Fat g" value={t.fat} onChange={(v) => setX({ ...x, targets: { ...t, fat: Number(v) || 0 } })} />
        </SimpleGrid>
        <Button variant="subtle" size="xs" w="fit-content" onClick={() => setX({ ...x, targets: defaultTargets(x.kind) })}>Reset to typical {x.kind === "adult" ? "adult" : "kid"} targets</Button>
        <Text fw={700} mt="xs">🔔 Kettlebells</Text>
        <Text size="sm" c="dimmed" mt={-8}>Workouts say light, medium or heavy. These are the bells {x.name || "they"} pick up for each.</Text>
        <SimpleGrid cols={3}>
          <Select label="Light" data={bellOpts} value={String(x.kbLight)} onChange={(v) => v && setX({ ...x, kbLight: Number(v) })} />
          <Select label="Medium" data={bellOpts} value={String(x.kbMedium)} onChange={(v) => v && setX({ ...x, kbMedium: Number(v) })} />
          <Select label="Heavy" data={bellOpts} value={String(x.kbHeavy)} onChange={(v) => v && setX({ ...x, kbHeavy: Number(v) })} />
        </SimpleGrid>
        <Group justify="space-between" mt="md">
          {m.id ? <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={del}>Remove</Button> : <span />}
          <Group>
            <Button variant="default" onClick={() => onClose(false)}>Cancel</Button>
            <Button disabled={!x.name.trim()} onClick={save}>Save</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

export default function SettingsPage() {
  const { boot, members, settings, refresh } = useApp();
  const [s, setS] = useState<Settings>(settings);
  const [key, setKey] = useState("");
  const [editing, setEditing] = useState<Member | null>(null);
  const [server, setServer] = useState(serverUrl());

  const [cc, setCc] = useState<{ found: boolean; path?: string; version?: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const checkCc = async () => {
    setChecking(true);
    setCc((await attempt(() => call<{ found: boolean; path?: string; version?: string }>("ai.checkClaudeCode", { path: s.claudeCodePath }))) ?? null);
    setChecking(false);
  };

  const save = async (apiKey?: string, next: Settings = s) => {
    if (await attempt(() => call("settings.save", apiKey === undefined ? { settings: next } : { settings: next, apiKey }), "Settings saved")) {
      setKey("");
      refresh();
    }
  };

  const exportData = async () => {
    const data = await call("data.export");
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `hey-go-go-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  const importData = async (f: File | null) => {
    if (!f || !(await ask("Restore this backup?", "All data on this device is replaced by the backup.", "Replace data"))) return;
    const data = JSON.parse(await f.text());
    if (await attempt(() => call("data.import", { data }), "Backup restored")) refresh();
  };
  const connect = async () => {
    if (server && !(await testServer(server))) return toast("Could not reach that server", true);
    setServerUrl(server);
    toast(server ? "Connected to household server" : "Using this device");
    setTimeout(() => location.reload(), 600);
  };

  const blank: Member = { id: "", name: "", kind: "child", avatar: AVATARS[members.length % AVATARS.length], color: COLORS[members.length % COLORS.length], targets: defaultTargets("child"), kbLight: 4, kbMedium: 6, kbHeavy: 8, sortOrder: members.length };

  return (
    <>
      <PageHeader title="Settings" sub={s.householdName} />
      <Stack>
        <Card>
          <Group justify="space-between" mb="md">
            <Text fw={800}><IconUsers size={18} style={{ verticalAlign: -3 }} /> Family</Text>
            <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setEditing(blank)}>Add</Button>
          </Group>
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            {members.map((m) => (
              <Card key={m.id} padding="sm" className="hgg-hover" onClick={() => setEditing(m)} shadow="none">
                <Group wrap="nowrap">
                  <Avatar m={m} size="lg" />
                  <Box style={{ flex: 1, minWidth: 0 }}>
                    <Group gap={6}><Text fw={750}>{m.name}</Text><Badge size="sm" color={m.kind === "adult" ? "orange" : "teal"}>{m.kind === "adult" ? "Adult" : "Kid"}</Badge></Group>
                    <Text size="xs" c="dimmed">{m.targets.calories} kcal · {m.targets.protein} g protein</Text>
                    <Text size="xs" c="dimmed">Bells {fromKg(m.kbLight, s)} / {fromKg(m.kbMedium, s)} / {fromKg(m.kbHeavy, s)} {s.units === "imperial" ? "lb" : "kg"}</Text>
                  </Box>
                </Group>
              </Card>
            ))}
          </SimpleGrid>
        </Card>

        <Card>
          <Text fw={800} mb="md">🏠 Household</Text>
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <TextInput label="Household name" value={s.householdName} onChange={(e) => setS({ ...s, householdName: e.currentTarget.value })} />
            <Box>
              <Text size="sm" fw={500} mb={4}>Units</Text>
              <SegmentedControl fullWidth value={s.units} onChange={(v) => setS({ ...s, units: v as Settings["units"] })} data={[{ value: "metric", label: "kg" }, { value: "imperial", label: "lb" }]} />
            </Box>
            <MultiSelect label="Kettlebells we own" data={KB_SIZES.map((k) => ({ value: String(k), label: `${k} kg` }))} value={s.ownedBells.map(String)}
              onChange={(v) => setS({ ...s, ownedBells: v.map(Number).sort((a, b) => a - b) })} />
          </SimpleGrid>
          <Group justify="flex-end" mt="md"><Button onClick={() => save()}>Save</Button></Group>
        </Card>

        <Card>
          <Group justify="space-between" mb="xs">
            <Text fw={800}><IconSparkles size={18} style={{ verticalAlign: -3 }} /> AI recipe import</Text>
            <Badge color={settings.hasAi ? "teal" : "gray"}>{settings.hasAi ? "Ready" : "Not set up"}</Badge>
          </Group>
          <Text size="sm" c="dimmed" mb="md">
            Claude reads recipe pages and pasted text, tidies them up and estimates nutrition. Choose how the app reaches Claude.
          </Text>
          <SegmentedControl fullWidth mb="md" value={s.aiProvider}
            onChange={(v) => { const next = { ...s, aiProvider: v as Settings["aiProvider"] }; setS(next); save(undefined, next); }}
            data={[{ value: "claudeCode", label: "Claude Code on this Mac" }, { value: "api", label: "Anthropic API key" }]} />
          {s.aiProvider === "claudeCode" ? (
            <Stack gap="sm">
              <Text size="sm" c="dimmed">
                The app runs the <Code>claude</Code> command in the background and uses your Claude sign-in. You need no API key.
                If the app cannot download a page, Claude Code reads the page itself.
              </Text>
              <Alert variant="light" color={cc?.found ?? settings.claudeCodeFound ? "teal" : "orange"} icon={<IconTerminal2 size={18} />}>
                {cc?.found
                  ? <>Found {cc.version} at <Code>{cc.path}</Code></>
                  : cc && !cc.found
                    ? <>The app could not find the <Code>claude</Code> command. Install Claude Code, run <Code>claude</Code> once in Terminal to sign in, then check again.</>
                    : settings.claudeCodeFound
                      ? <>Found at <Code>{settings.claudeCodeFound}</Code></>
                      : <>The app could not find the <Code>claude</Code> command. Install Claude Code, run <Code>claude</Code> once in Terminal to sign in, then check again.</>}
              </Alert>
              <SimpleGrid cols={{ base: 1, sm: 2 }}>
                <TextInput label="Path to claude (optional)" placeholder="Found automatically" value={s.claudeCodePath} onChange={(e) => setS({ ...s, claudeCodePath: e.currentTarget.value })} />
                <TextInput label="Model" description="For example sonnet, opus or a full model name" value={s.aiModel} onChange={(e) => setS({ ...s, aiModel: e.currentTarget.value })} />
              </SimpleGrid>
              <Group justify="flex-end">
                <Button variant="default" loading={checking} onClick={checkCc}>Check again</Button>
                <Button onClick={() => save()}>Save</Button>
              </Group>
            </Stack>
          ) : (
            <Stack gap="sm">
              <Text size="sm" c="dimmed">
                Get an API key from the Anthropic Console (console.anthropic.com). The key stays in this device's database and is never shown again.
              </Text>
              <SimpleGrid cols={{ base: 1, sm: 2 }}>
                <PasswordInput label="Anthropic API key" placeholder={settings.hasApiKey ? "•••••••• (saved)" : "sk-ant-…"} value={key} onChange={(e) => setKey(e.currentTarget.value)} />
                <TextInput label="Model" value={s.aiModel} onChange={(e) => setS({ ...s, aiModel: e.currentTarget.value })} />
              </SimpleGrid>
              <Group justify="flex-end">
                {settings.hasApiKey && <Button variant="subtle" color="red" onClick={() => save("")}>Remove key</Button>}
                <Button variant="default" onClick={() => save()}>Save model</Button>
                <Button disabled={!key.trim()} onClick={() => save(key.trim())}>Save key</Button>
              </Group>
            </Stack>
          )}
        </Card>

        <Card>
          <Text fw={800} mb="xs"><IconCloud size={18} style={{ verticalAlign: -3 }} /> Sync between devices</Text>
          <Text size="sm" c="dimmed" mb="md">
            Right now: <b>{transportLabel()}</b>. To share one database across the family's phones and computers, run the Hey Go Go household server on an
            always-on computer at home (or a small cloud machine), then enter its address here on each device.
          </Text>
          <Group align="flex-end">
            <TextInput style={{ flex: 1 }} label="Household server address" placeholder="http://192.168.1.20:8787" value={server} onChange={(e) => setServer(e.currentTarget.value)} />
            <Button variant={server ? "filled" : "default"} onClick={connect}>{server ? "Connect" : "Use this device"}</Button>
          </Group>
          <Accordion variant="contained" mt="md">
            <Accordion.Item value="how">
              <Accordion.Control>How to run the household server</Accordion.Control>
              <Accordion.Panel>
                <Text size="sm">On the always-on computer, from the project folder:</Text>
                <Code block mt="xs">{`cd ui && npm run build && cd ..\ncargo run --release -p hgg-server -- --db ~/hey-go-go.db --port 8787`}</Code>
                <Text size="sm" mt="xs" c="dimmed">Phones can also open the server address in a browser to use the web version.</Text>
              </Accordion.Panel>
            </Accordion.Item>
          </Accordion>
        </Card>

        <Card>
          <Text fw={800} mb="xs"><IconDatabase size={18} style={{ verticalAlign: -3 }} /> Your data</Text>
          <Text size="sm" c="dimmed" mb="md">Everything lives in a SQLite database{boot.dbPath ? <> at <Code>{boot.dbPath}</Code></> : ""}. Back it up or move it to another device.</Text>
          <Group>
            <Button variant="default" leftSection={<IconDownload size={16} />} onClick={exportData}>Export backup</Button>
            <FileButton onChange={importData} accept="application/json">
              {(props) => <Button variant="default" leftSection={<IconUpload size={16} />} {...props}>Restore backup</Button>}
            </FileButton>
          </Group>
          <Alert mt="md" variant="light" color="gray">Hey Go Go v{boot.version}. No accounts and no tracking.</Alert>
        </Card>
      </Stack>
      {editing && <MemberEditor key={editing.id || "new"} m={editing} onClose={(c) => { setEditing(null); if (c) refresh(); }} />}
    </>
  );
}
