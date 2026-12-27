import { useEffect, useState } from "react";
import {
  Accordion, Alert, Badge, Box, Button, Card, Code, FileButton, Group, Modal, MultiSelect, NumberInput, PasswordInput, SegmentedControl, Select,
  SimpleGrid, Slider, Stack, Switch, Text, TextInput,
} from "@mantine/core";
import { IconBell, IconCloud, IconQrcode, IconPlayerPlay, IconRefresh, IconVolume, IconDatabase, IconDownload, IconPlus, IconSparkles, IconTerminal2, IconTrash, IconUpload, IconUsers } from "@tabler/icons-react";
import { call, callLocal, serverMode, serverPassword, serverUrl, setServerPassword, setServerUrl, testServer, transportLabel, viaHttp, type ServerMode } from "../api";
import { onSyncStatus, resetSync, syncNow, syncStatus, type SyncStatus } from "../sync";
import type { Member, NotificationSettings, Settings } from "../types";
import { loadVoices, saveVoicePrefs, speak, speechSupported, voicePrefs, type VoicePrefs } from "../speech";
import { notificationsAvailable, notify } from "../notify";
import { Avatar, PageHeader, ask, attempt, toast, useApp } from "../ui";
import { AVATARS, COLORS, KB_SIZES, defaultTargets, fromKg } from "../util";
import { AvatarPicker } from "./Onboarding";
import { JoinDialog, PairDialog, currentPairing } from "./Pairing";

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

function TimeField({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return <TextInput type="time" label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.currentTarget.value)} w={130} />;
}

function RemindersCard({ s, setS, save }: { s: Settings; setS: (s: Settings) => void; save: () => void }) {
  const n = s.notifications;
  const set = (p: Partial<NotificationSettings>) => setS({ ...s, notifications: { ...n, ...p } });
  const row = (key: keyof NotificationSettings, title: string, desc: string, extra?: React.ReactNode) => (
    <Group justify="space-between" align="flex-end" wrap="wrap" gap="sm" py={6}>
      <Switch disabled={!n.enabled} checked={n[key] as boolean} onChange={(e) => set({ [key]: e.currentTarget.checked } as Partial<NotificationSettings>)}
        label={<Text fw={650}>{title}</Text>} description={desc} style={{ flex: 1, minWidth: 240 }} />
      {extra}
    </Group>
  );
  const test = async () => {
    if (!notificationsAvailable()) return toast("Notifications work in the desktop and phone app.", true);
    if (await notify("Hey Go Go", "Reminders are working. 🎉")) toast("Test notification sent");
    else toast("Notifications are turned off for Hey Go Go. Turn them on in System Settings → Notifications.", true);
  };
  return (
    <Card>
      <Group justify="space-between" mb="xs">
        <Text fw={800}><IconBell size={18} style={{ verticalAlign: -3 }} /> Reminders</Text>
        <Switch checked={n.enabled} onChange={(e) => set({ enabled: e.currentTarget.checked })} label="On" />
      </Group>
      <Text size="sm" c="dimmed" mb="sm">The app sends system notifications from your plan and your home tasks. On a Mac it needs to be open, even in the background.</Text>
      <Stack gap={0}>
        {row("workout", "Today's training", "Who is training today, and which workout.", <TimeField label="At" value={n.workoutTime} disabled={!n.enabled || !n.workout} onChange={(v) => set({ workoutTime: v })} />)}
        {row("cook", "Start cooking", "Uses the recipe's prep and cook time to tell you when to start.",
          <Group gap="xs"><TimeField label="Dinner at" value={n.dinnerTime} disabled={!n.enabled || !n.cook} onChange={(v) => set({ dinnerTime: v })} />
            <NumberInput label="Extra min" value={n.cookLead} min={0} max={60} w={100} disabled={!n.enabled || !n.cook} onChange={(v) => set({ cookLead: Number(v) || 0 })} /></Group>)}
        {row("defrost", "Defrost reminder", "The night before a recipe with meat or fish.", <TimeField label="At" value={n.defrostTime} disabled={!n.enabled || !n.defrost} onChange={(v) => set({ defrostTime: v })} />)}
        {row("logMeals", "Log your meals", "When an adult has not logged any food that day.", <TimeField label="At" value={n.logTime} disabled={!n.enabled || !n.logMeals} onChange={(v) => set({ logTime: v })} />)}
        {row("planWeek", "Plan next week", "When fewer than 5 dinners are planned for next week.",
          <Group gap="xs"><Select label="On" w={130} disabled={!n.enabled || !n.planWeek} value={String(n.planDay)} onChange={(v) => v && set({ planDay: Number(v) })}
            data={["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((d, i) => ({ value: String(i), label: d }))} />
            <TimeField label="At" value={n.planTime} disabled={!n.enabled || !n.planWeek} onChange={(v) => set({ planTime: v })} /></Group>)}
        {row("streak", "Streak at risk", "On Saturday, for anyone who has not trained yet that week.")}
        {row("home", "Home maintenance", "On the day a task is due. A late task repeats once a week.", <TimeField label="At" value={n.homeTime} disabled={!n.enabled || !n.home} onChange={(v) => set({ homeTime: v })} />)}
        {row("warranty", "Warranty ends soon", "30 days before a warranty or a household paper ends.")}
        {row("bills", "Bills", "Three days before a bill is due, and on the day. A bill that the bank pays shows on the day only.")}
        {row("family", "Family dates", "Dates, to-dos, car dates, pet dates and food to use soon. They share the time of home maintenance.")}
        {row("chores", "Chores to do", "When a child still has daily chores to do.", <TimeField label="At" value={n.choresTime} disabled={!n.enabled || !n.chores} onChange={(v) => set({ choresTime: v })} />)}
      </Stack>
      <Group justify="flex-end" mt="md">
        <Button variant="default" onClick={test}>Send a test</Button>
        <Button onClick={save}>Save</Button>
      </Group>
    </Card>
  );
}

function VoiceCard() {
  const [p, setP] = useState<VoicePrefs>(voicePrefs);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => { loadVoices().then(setVoices); }, []);
  const update = (x: Partial<VoicePrefs>) => { const next = { ...p, ...x }; setP(next); saveVoicePrefs(next); };
  const lang = navigator.language.slice(0, 2);
  const sorted = [...voices].sort((a, b) => Number(b.lang.startsWith(lang)) - Number(a.lang.startsWith(lang)) || a.name.localeCompare(b.name));
  if (!speechSupported()) return null;
  return (
    <Card>
      <Text fw={800} mb="xs"><IconVolume size={18} style={{ verticalAlign: -3 }} /> Voice</Text>
      <Text size="sm" c="dimmed" mb="md">The workout timer and cook mode can speak. These choices are saved on this device. Add more voices in System Settings → Accessibility → Spoken Content.</Text>
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <Select label="Voice" searchable value={p.voiceURI} onChange={(v) => update({ voiceURI: v ?? "" })}
          data={[{ value: "", label: "System default" }, ...sorted.map((v) => ({ value: v.voiceURI, label: `${v.name} (${v.lang})` }))]} />
        <Box>
          <Text size="sm" fw={500} mb={10}>Speed</Text>
          <Slider min={0.6} max={1.4} step={0.05} value={p.rate} onChange={(v) => update({ rate: v })}
            marks={[{ value: 0.6, label: "Slow" }, { value: 1, label: "Normal" }, { value: 1.4, label: "Fast" }]} label={(v) => `${v.toFixed(2)}×`} />
        </Box>
      </SimpleGrid>
      <Stack gap="xs" mt="xl">
        <Switch checked={p.workoutCues} onChange={(e) => update({ workoutCues: e.currentTarget.checked })} label="Spoken cues in the workout timer" description="Announces each exercise, rest and the last seconds." />
        <Switch checked={p.cookReading} onChange={(e) => update({ cookReading: e.currentTarget.checked })} label="Read steps aloud in cook mode" description="Reads each step as you move to it. You can also turn it off inside cook mode." />
      </Stack>
      <Group justify="flex-end" mt="md">
        <Button variant="default" leftSection={<IconPlayerPlay size={16} />} onClick={() => speak("Ten kettlebell swings. Medium bell, sixteen kilos. Three, two, one, go!", { prefs: p })}>Test voice</Button>
      </Group>
    </Card>
  );
}

export default function SettingsPage() {
  const { boot, members, settings, refresh } = useApp();
  const [s, setS] = useState<Settings>(settings);
  const [key, setKey] = useState("");
  const [editing, setEditing] = useState<Member | null>(null);
  const [server, setServer] = useState(serverUrl());
  const [mode, setMode] = useState<ServerMode>(serverMode());
  const [password, setPassword] = useState(serverPassword());
  const [sync, setSync] = useState<SyncStatus>(syncStatus());
  const [pairing, setPairing] = useState<"show" | "join" | null>(null);
  useEffect(() => onSyncStatus(setSync), []);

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
    const url = server.trim().replace(/\/+$/, "");
    if (url) {
      const t = await testServer(url);
      if (!t.ok) return toast("Could not reach that server", true);
      if (t.needsPassword && !password) return toast("This server needs its password", true);
      if (t.syncOnly && mode !== "sync") { setMode("sync"); return toast("This is a cloud server. It can only sync, so the app chose that. Press Connect again."); }
      setServerPassword(password, url);
      // Check the password before the app depends on the server.
      if (!(await attempt(() => viaHttp(url, "sync.changes", { after: 0, limit: 0 })))) return;
    }
    setServerUrl(url, mode);
    toast(!url ? "Using this device" : mode === "sync" ? "This device now syncs with the household server" : "Connected to household server");
    setTimeout(() => location.reload(), 600);
  };
  /** Sync mode, first use: throw away this device's data and take the server's. */
  const takeServerData = async () => {
    if (!(await ask("Replace the data on this device?", "Everything on this device is replaced by the data from the household server.", "Replace data"))) return;
    const data = await attempt(() => viaHttp(serverUrl(), "data.export", {}));
    if (!data || !(await attempt(() => callLocal("data.import", { data }), "This device now has the server's data"))) return;
    resetSync();
    await syncNow();
    refresh();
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
            <Switch mt={{ sm: 30 }} checked={s.convertImportUnits} onChange={(e) => setS({ ...s, convertImportUnits: e.currentTarget.checked })}
              label={`Convert imported recipes to ${s.units === "imperial" ? "lb, oz and cups" : "grams, ml and °C"}`}
              description="Applies to recipes imported from now on." />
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

        <RemindersCard s={s} setS={setS} save={() => save()} />
        <VoiceCard />

        <Card>
          <Text fw={800} mb="xs"><IconCloud size={18} style={{ verticalAlign: -3 }} /> Sync between devices</Text>
          <Text size="sm" c="dimmed" mb="md">
            Right now: <b>{transportLabel()}</b>. To share one database across the family's phones and computers, run the Hey Go Go household server on an
            always-on computer at home (or a small cloud machine), then enter its address here on each device.
          </Text>
          <Stack gap="sm">
            <Group align="flex-end">
              <TextInput style={{ flex: 1, minWidth: 220 }} label="Household server address" placeholder="http://192.168.1.20:8787" value={server} onChange={(e) => setServer(e.currentTarget.value)} />
              <PasswordInput w={200} label="Server password" placeholder="If the server has one" value={password} onChange={(e) => setPassword(e.currentTarget.value)} />
            </Group>
            {server.trim() && (
              <SegmentedControl fullWidth value={mode} onChange={(v) => setMode(v as ServerMode)}
                data={[{ value: "direct", label: "Use the server's data directly" }, { value: "sync", label: "Keep a copy on this device and sync" }]} />
            )}
            {server.trim() && (
              <Text size="xs" c="dimmed">
                {mode === "direct"
                  ? "Every change goes straight to the server. This device needs the home network to work."
                  : "This device works anywhere, also with no network. It exchanges changes with the server when it can. When two devices change the same thing, the later change wins."}
              </Text>
            )}
            <Group>
              <Button variant={server ? "filled" : "default"} onClick={connect}>{server.trim() ? "Connect" : "Use this device"}</Button>
              {currentPairing() && <Button variant="default" leftSection={<IconQrcode size={16} />} onClick={() => setPairing("show")}>Add another device</Button>}
              {!serverUrl() && <Button variant="subtle" onClick={() => setPairing("join")}>Join with a code</Button>}
              {serverUrl() && serverMode() === "sync" && (
                <>
                  <Button variant="default" loading={sync.state === "running"} leftSection={<IconRefresh size={16} />} onClick={() => syncNow()}>Sync now</Button>
                  <Button variant="subtle" color="red" onClick={takeServerData}>Replace this device's data with the server's</Button>
                </>
              )}
            </Group>
            {serverUrl() && serverMode() === "sync" && (
              <Text size="sm" c={sync.state === "error" ? "red" : "dimmed"}>
                {sync.state === "error" ? `The last sync failed: ${sync.error}`
                  : sync.state === "running" ? "Syncing…"
                  : sync.at ? `Last sync at ${new Date(sync.at).toLocaleTimeString()}. Sent ${sync.sent ?? 0} and received ${sync.received ?? 0} changes.` : "Not synced yet."}
              </Text>
            )}
          </Stack>
          <Accordion variant="contained" mt="md">
            <Accordion.Item value="how">
              <Accordion.Control>How to run the household server</Accordion.Control>
              <Accordion.Panel>
                <Text size="sm">On the always-on computer, from the project folder:</Text>
                <Code block mt="xs">{`cd ui && npm run build && cd ..\ncargo run --release -p hgg-server -- --db ~/hey-go-go.db --port 8787 --password "choose your own words"`}</Code>
                <Text size="sm" mt="xs" c="dimmed">With a password, each device must enter it once. Without one, anyone on your network can read your data.</Text>
                <Text size="sm" mt="xs" c="dimmed">Phones can also open the server address in a browser to use the web version.</Text>
                <Text size="sm" mt="xs" c="dimmed">Add <Code>--offers offers.json</Code> to hand out a list of sponsored suggestions. The server counts taps for each offer and stores nothing else.</Text>
              </Accordion.Panel>
            </Accordion.Item>
            <Accordion.Item value="cloud">
              <Accordion.Control>Sync with no computer at home</Accordion.Control>
              <Accordion.Panel>
                <Text size="sm">The <Code>cloud</Code> folder of the project holds a small sync server for a free Cloudflare account. Follow <Code>cloud/README.md</Code>, then enter the address and the password here.</Text>
                <Text size="sm" mt="xs" c="dimmed">A cloud server only syncs. Each device keeps its own copy of the data. A file above 1.9 MB stays on the device that added it.</Text>
              </Accordion.Panel>
            </Accordion.Item>
            <Accordion.Item value="what">
              <Accordion.Control>What syncs</Accordion.Control>
              <Accordion.Panel>
                <Text size="sm">All lists sync. The household settings sync too: the name, the units, the money sign, the reminder times, the reward rules, the energy prices and the parent PIN.</Text>
                <Text size="sm" mt="xs" c="dimmed">These stay on each device: the Claude set-up and API key, the voice, the server address and the person who uses the device.</Text>
              </Accordion.Panel>
            </Accordion.Item>
          </Accordion>
        </Card>

        <Card>
          <Group justify="space-between" mb="xs">
            <Text fw={800}>📣 Sponsored suggestions</Text>
            <Switch checked={s.offers?.enabled ?? true} onChange={(e) => { const next = { ...s, offers: { ...s.offers, enabled: e.currentTarget.checked } }; setS(next); save(undefined, next); }} label="On" />
          </Group>
          <Text size="sm" c="dimmed" mb="md">
            Vendors can pay to suggest a replacement appliance or an installer. Each suggestion carries the mark “Ad”. Your device downloads one public list and chooses from it.
            The app sends nothing about your home. A tap on a suggestion reports which suggestion, and nothing about you.
          </Text>
          <Group align="flex-end">
            <TextInput style={{ flex: 1, minWidth: 240 }} label="Address of the list" placeholder="https://example.com/offers.json" disabled={!(s.offers?.enabled ?? true)}
              value={s.offers?.url ?? ""} onChange={(e) => setS({ ...s, offers: { ...s.offers, url: e.currentTarget.value } })} />
            <Button variant="default" disabled={!(s.offers?.enabled ?? true) || !s.offers?.url?.trim()} onClick={async () => {
              if (!(await attempt(() => call("settings.save", { settings: s })))) return;
              refresh();
              const r = await attempt(() => call<{ count: number }>("offers.refresh"));
              if (r) toast(`The list holds ${r.count} suggestion${r.count === 1 ? "" : "s"}`);
            }}>Save and load</Button>
          </Group>
          <Text size="xs" c="dimmed" mt={8}>With no address, the app shows no suggestions.</Text>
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
      {pairing === "show" && <PairDialog onClose={() => setPairing(null)} />}
      {pairing === "join" && <JoinDialog onClose={() => setPairing(null)} />}
      {editing && <MemberEditor key={editing.id || "new"} m={editing} onClose={(c) => { setEditing(null); if (c) refresh(); }} />}
    </>
  );
}
