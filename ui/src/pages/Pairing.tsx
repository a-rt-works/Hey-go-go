// Pairing: one device shows a QR code, and the next device reads it. The code holds the server address and password.
import { useMemo, useState } from "react";
import { Alert, Box, Button, CopyButton, Group, Modal, Stack, Text, Textarea } from "@mantine/core";
import qrcode from "qrcode-generator";
import { isTauri, serverMode, serverPassword, serverUrl, setServerPassword, setServerUrl, testServer, viaHttp, type ServerMode } from "../api";
import { attempt, toast } from "../ui";
import { Scanner, canScan } from "./Scanner";

export interface Pairing { u: string; p: string; m: ServerMode }

const encode = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const decode = (code: string) => new TextDecoder().decode(Uint8Array.from(atob(code.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

/** The pairing for the server this device uses now, or null when it uses none. */
export function currentPairing(): Pairing | null {
  const base = serverUrl();
  if (base) return { u: base, p: serverPassword(base), m: serverMode() };
  // A browser page that the household server itself serves.
  if (!isTauri() && /^https?:$/.test(location.protocol)) return { u: location.origin, p: serverPassword(""), m: "direct" };
  return null;
}

export const pairingCode = (p: Pairing) => `hgg1.${encode(JSON.stringify(p))}`;

/** Read a pairing from a code, or from a link that holds a code. */
export function readPairing(text: string): Pairing | null {
  const code = text.trim().match(/hgg1\.([A-Za-z0-9_-]+)/)?.[1];
  if (!code) return null;
  try {
    const p = JSON.parse(decode(code)) as Pairing;
    if (typeof p.u !== "string" || !/^https?:\/\//.test(p.u)) return null;
    return { u: p.u.replace(/\/+$/, ""), p: typeof p.p === "string" ? p.p : "", m: p.m === "sync" ? "sync" : "direct" };
  } catch {
    return null;
  }
}

/** Check the server, store its address and password, and start the app again. */
export async function applyPairing(p: Pairing): Promise<boolean> {
  const t = await testServer(p.u);
  if (!t.ok) { toast(`This device could not reach ${p.u}. Join the same Wi-Fi network as the server, then try again.`, true); return false; }
  const sameOrigin = !isTauri() && p.u === location.origin;
  setServerPassword(p.p, sameOrigin ? "" : p.u);
  if (!(await attempt(() => viaHttp(sameOrigin ? "" : p.u, "sync.changes", { after: 0, limit: 0 })))) return false;
  // The app in a browser always works on the server's data directly. A cloud server can only sync.
  if (!sameOrigin) setServerUrl(p.u, t.syncOnly || p.m === "sync" ? "sync" : isTauri() ? p.m : "direct");
  toast("Connected to your household");
  setTimeout(() => { location.hash = "#/"; location.reload(); }, 700);
  return true;
}

function Qr({ text }: { text: string }) {
  const cells = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    return { n, dark: Array.from({ length: n * n }, (_, i) => qr.isDark(Math.floor(i / n), i % n)) };
  }, [text]);
  return (
    <svg viewBox={`-2 -2 ${cells.n + 4} ${cells.n + 4}`} role="img" aria-label="Pairing code" style={{ width: "100%", maxWidth: 280, background: "#fff", borderRadius: 12 }} shapeRendering="crispEdges">
      {cells.dark.map((d, i) => (d ? <rect key={i} x={i % cells.n} y={Math.floor(i / cells.n)} width={1} height={1} fill="#000" /> : null))}
    </svg>
  );
}

/** Show the code for the next device. */
export function PairDialog({ onClose }: { onClose: () => void }) {
  const p = currentPairing();
  if (!p) return null;
  const code = pairingCode(p);
  const local = /\/\/(localhost|127\.0\.0\.1)/.test(p.u);
  // When the server also serves the app, a phone's own camera can open this link.
  const link = `${p.u}/#/pair/${code}`;
  return (
    <Modal opened onClose={onClose} title={<Text fw={800} fz="lg">Add another device</Text>}>
      <Stack align="center">
        {local && <Alert color="orange" variant="light" w="100%">This device reaches the server as “localhost”. Another device cannot use that address. Enter the server's network address in Settings first.</Alert>}
        <Qr text={link} />
        <Text size="sm" ta="center">On the new device, open the app and choose <b>Join a household</b>. Then point the camera at this code.</Text>
        <CopyButton value={code}>{({ copied, copy }) => <Button variant="default" size="compact-sm" onClick={copy}>{copied ? "Copied" : "Copy the code as text"}</Button>}</CopyButton>
        <Text size="xs" c="dimmed" ta="center">{p.p ? "The code holds the server address and its password. Show it only to your family." : "The code holds the server address."}</Text>
      </Stack>
    </Modal>
  );
}

/** Read a code on a new device. */
export function JoinDialog({ onClose }: { onClose: () => void }) {
  const [scanning, setScanning] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const use = async (value: string) => {
    setScanning(false);
    const p = readPairing(value);
    if (!p) return toast("That is not a pairing code from this app.", true);
    setBusy(true);
    if (!(await applyPairing(p))) setBusy(false);
  };
  return (
    <Modal opened onClose={onClose} title={<Text fw={800} fz="lg">Join a household</Text>}>
      <Stack>
        <Text size="sm">On a device that already uses the app, open <b>Settings → Sync between devices → Add another device</b>. It shows a code.</Text>
        {canScan() && <Button onClick={() => setScanning(true)} loading={busy}>Read the code with the camera</Button>}
        <Textarea label={canScan() ? "Or paste the code" : "Paste the code"} placeholder="hgg1.…" autosize minRows={2} value={text} onChange={(e) => setText(e.currentTarget.value)} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button disabled={!text.trim()} loading={busy} onClick={() => use(text)}>Connect</Button>
        </Group>
        <Box><Text size="xs" c="dimmed">This device then shows your household's data. The data that is on this device now stays here.</Text></Box>
      </Stack>
      {scanning && <Scanner title="Read the pairing code" formats={["qr_code"]} typedLabel="Or paste the code" typedPlaceholder="hgg1.…" onResult={use} onClose={() => setScanning(false)} />}
    </Modal>
  );
}

/** The page a phone opens when its camera reads the QR code as a link. */
export function PairRoute({ code }: { code?: string }) {
  const p = readPairing(code ?? "");
  const [busy, setBusy] = useState(false);
  return (
    <Stack align="center" justify="center" mih="100dvh" p="xl" gap="md">
      <Text fz={56} lh={1}>🏡</Text>
      {p ? (
        <>
          <Text fw={800} fz="xl" ta="center">Join this household?</Text>
          <Text c="dimmed" ta="center">This device will use the household server at {p.u}.</Text>
          <Group>
            <Button variant="default" onClick={() => { location.hash = "#/"; }}>Cancel</Button>
            <Button loading={busy} onClick={async () => { setBusy(true); if (!(await applyPairing(p))) setBusy(false); }}>Join</Button>
          </Group>
        </>
      ) : (
        <>
          <Text fw={800} fz="xl">This pairing code does not work</Text>
          <Button onClick={() => { location.hash = "#/"; }}>Open the app</Button>
        </>
      )}
    </Stack>
  );
}
