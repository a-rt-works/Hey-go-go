import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Avatar as MAvatar, Button, Center, Group, Loader, Paper, Stack, Text, Title, Tooltip, UnstyledButton } from "@mantine/core";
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
