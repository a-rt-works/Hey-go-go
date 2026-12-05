import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Avatar as MAvatar, Button, Center, Group, Loader, Modal, Paper, Stack, Text, Title, Tooltip, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMediaQuery } from "@mantine/hooks";
import type { Bootstrap, Member, Settings } from "./types";
import { call } from "./api";

// ---------------- routing (hash based, works in Tauri and the browser) ----------------

export function useRoute(): string[] {
  const read = () => window.location.hash.replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean);
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => {
      setRoute(read());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

export function query(key: string): string | null {
  const q = window.location.hash.split("?")[1] ?? "";
  return new URLSearchParams(q).get(key);
}

export const navigate = (path: string) => {
  window.location.hash = path.startsWith("#") ? path : `#${path}`;
};

// ---------------- app state ----------------

interface AppCtx {
  boot: Bootstrap;
  members: Member[];
  settings: Settings;
  member: Member | undefined;
  setMemberId: (id: string) => void;
  refresh: () => Promise<void>;
  toast: (msg: string, error?: boolean) => void;
  memberById: (id: string) => Member | undefined;
}

const Ctx = createContext<AppCtx | null>(null);
export const useApp = () => useContext(Ctx)!;

export function toast(msg: string, error = false) {
  notifications.show({
    message: msg,
    color: error ? "red" : "teal",
    autoClose: error ? 6000 : 2500,
    withBorder: true,
  });
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [memberId, setMemberIdState] = useState<string>(() => localStorage.getItem("hgg.member") ?? "");

  const refresh = useCallback(async () => {
    try {
      setBoot(await call<Bootstrap>("app.bootstrap"));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  useEffect(() => {
    refresh();
    // Phones: schedule the next week of reminders with the system.
    import("./notify").then((m) => m.rescheduleSoon());
  }, [refresh]);

  const setMemberId = (id: string) => {
    localStorage.setItem("hgg.member", id);
    setMemberIdState(id);
  };

  if (err && !boot) {
    return (
      <Center h="100vh" p="md">
        <Paper withBorder shadow="md" radius="xl" p="xl" maw={460} ta="center">
          <Text fz={44}>🔌</Text>
          <Title order={3} mt="sm">Can't reach your data</Title>
          <Text c="dimmed" mt="xs">{err}</Text>
          <Group justify="center" mt="lg">
            <Button onClick={refresh}>Try again</Button>
            <Button variant="default" onClick={() => { localStorage.removeItem("hgg.serverUrl"); refresh(); }}>Use this device</Button>
          </Group>
        </Paper>
      </Center>
    );
  }
  if (!boot) {
    return (
      <Center h="100vh">
        <Loader color="orange" type="dots" size="lg" />
      </Center>
    );
  }

  const members = boot.members;
  const member = members.find((m) => m.id === memberId) ?? members[0];
  const value: AppCtx = {
    boot, members, settings: boot.settings, member, setMemberId, refresh, toast,
    memberById: (id) => members.find((m) => m.id === id),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Load data from the backend, with a reload function. */
export function useData<T>(cmd: string, args: Record<string, unknown> = {}, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(args);
  const load = useCallback(async () => {
    try {
      setData(await call<T>(cmd, args));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cmd, key, ...deps]);
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, reload: load, setData };
}

/** Run an async action and show any error as a notification. */
export async function attempt<T>(fn: () => Promise<T>, success?: string): Promise<T | undefined> {
  try {
    const r = await fn();
    if (success) toast(success);
    return r;
  } catch (e) {
    toast((e as Error).message, true);
    return undefined;
  }
}

// ---------------- components ----------------

export function Avatar({ m, size = "md" }: { m?: Member; size?: "xs" | "sm" | "md" | "lg" | "xl" | number }) {
  if (!m) return null;
  return (
    <Tooltip label={m.name} withArrow openDelay={400}>
      <MAvatar
        size={size}
        radius="xl"
        styles={{ placeholder: { fontSize: "1.1em", background: `color-mix(in srgb, ${m.color} 22%, transparent)`, boxShadow: `inset 0 0 0 2px ${m.color}` } }}
      >
        {m.avatar || m.name[0]}
      </MAvatar>
    </Tooltip>
  );
}

export function MemberSwitcher({ compact: forceCompact = false }: { compact?: boolean }) {
  const { members, member, setMemberId } = useApp();
  const narrow = useMediaQuery("(max-width: 48em)") ?? false;
  const compact = forceCompact || narrow;
  return (
    <Group gap={6}>
      {members.map((m) => {
        const on = member?.id === m.id;
        return (
          <UnstyledButton
            key={m.id}
            className="hgg-member-btn"
            onClick={() => setMemberId(m.id)}
            aria-pressed={on}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: compact ? 3 : "4px 12px 4px 4px",
              borderRadius: 999,
              border: `1.5px solid ${on ? m.color : "var(--mantine-color-default-border)"}`,
              background: on ? `color-mix(in srgb, ${m.color} 12%, transparent)` : "var(--mantine-color-body)",
              fontWeight: 650,
              fontSize: 14,
            }}
          >
            <Avatar m={m} size={compact ? 30 : 28} />
            {!compact && m.name}
          </UnstyledButton>
        );
      })}
    </Group>
  );
}

export function PageHeader({ title, sub, eyebrow, right }: { title: ReactNode; sub?: ReactNode; eyebrow?: ReactNode; right?: ReactNode }) {
  return (
    <Group justify="space-between" align="flex-end" mb="lg" wrap="wrap" gap="md">
      <div>
        {eyebrow && <Text size="sm" fw={700} c="dimmed">{eyebrow}</Text>}
        <Title order={1} fz={{ base: 26, sm: 32 }} fw={850} style={{ letterSpacing: "-0.03em" }}>{title}</Title>
        {sub && <Text c="dimmed" mt={4}>{sub}</Text>}
      </div>
      {right}
    </Group>
  );
}

export function Empty({ emoji, title, children }: { emoji: string; title: string; children?: ReactNode }) {
  return (
    <Stack align="center" gap={6} py="xl" ta="center">
      <Text fz={42} lh={1}>{emoji}</Text>
      <Text fw={700}>{title}</Text>
      {children && <Stack gap="xs" align="center"><Text size="sm" c="dimmed" component="div">{children}</Text></Stack>}
    </Stack>
  );
}

// ---------------- confirm dialog ----------------
// The macOS web view ignores window.confirm, so the app draws its own dialog.

export interface ConfirmChoice { label: string; value: string; color?: string; variant?: string }
interface ConfirmRequest { title: string; message?: ReactNode; choices: ConfirmChoice[]; resolve: (v: string | null) => void }

let pushConfirm: ((r: ConfirmRequest) => void) | null = null;

/** Ask a question with any set of buttons. Resolves to the chosen value, or null when dismissed. */
export function choose(title: string, message: ReactNode, choices: ConfirmChoice[]): Promise<string | null> {
  return new Promise((resolve) => {
    if (!pushConfirm) return resolve(null);
    pushConfirm({ title, message, choices, resolve });
  });
}

/** Ask a yes or no question. */
export async function ask(title: string, message?: ReactNode, confirmLabel = "OK", danger = true): Promise<boolean> {
  const v = await choose(title, message, [
    { label: "Cancel", value: "cancel", variant: "default" },
    { label: confirmLabel, value: "ok", color: danger ? "red" : undefined },
  ]);
  return v === "ok";
}

export function ConfirmHost() {
  const [req, setReq] = useState<ConfirmRequest | null>(null);
  useEffect(() => {
    pushConfirm = setReq;
    return () => { pushConfirm = null; };
  }, []);
  const done = (v: string | null) => { req?.resolve(v); setReq(null); };
  return (
    <Modal opened={!!req} onClose={() => done(null)} centered zIndex={2000} title={<Text fw={800} fz="lg">{req?.title}</Text>}>
      {req?.message && <Text c="dimmed" component="div">{req.message}</Text>}
      <Group justify="flex-end" mt="lg" gap="sm">
        {req?.choices.map((c, n) => (
          <Button key={c.value} color={c.color} variant={c.variant ?? "filled"} data-autofocus={n === req.choices.length - 1 || undefined} onClick={() => done(c.value)}>
            {c.label}
          </Button>
        ))}
      </Group>
    </Modal>
  );
}

/** A transparent strip across the top of the desktop window that lets people drag it. */
export function DragStrip() {
  const desktop = "__TAURI_INTERNALS__" in window && !navigator.maxTouchPoints;
  return desktop ? <div className="hgg-drag" data-tauri-drag-region /> : null;
}
