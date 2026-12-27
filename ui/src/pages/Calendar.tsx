// One calendar for the household: meals, training, home tasks and the dates that end.
import { useState } from "react";
import { ActionIcon, Badge, Box, Button, Card, Chip, Code, CopyButton, Group, Modal, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconCalendarShare, IconChevronLeft, IconChevronRight, IconDownload } from "@tabler/icons-react";
import { useMediaQuery } from "@mantine/hooks";
import type { CalendarEvent } from "../types";
import { Avatar, Empty, PageHeader, attempt, navigate, useApp, useData } from "../ui";
import { call, isTauri, serverPassword, serverUrl } from "../api";
import { saveTextFile } from "./homeUtil";
import { addDays, fmtDate, longDate, parseDate, today } from "../util";

const KINDS: { value: CalendarEvent["kind"]; label: string; emoji: string }[] = [
  { value: "meal", label: "Meals", emoji: "🍲" }, { value: "workout", label: "Training", emoji: "💪" }, { value: "maintenance", label: "Home tasks", emoji: "🧰" },
  { value: "warranty", label: "Warranties", emoji: "🛡️" }, { value: "paper", label: "Papers", emoji: "📄" },
  { value: "event", label: "Dates", emoji: "📌" }, { value: "todo", label: "To-dos", emoji: "✅" }, { value: "bill", label: "Bills", emoji: "💳" },
  { value: "bin", label: "Bin days", emoji: "🗑️" }, { value: "car", label: "Cars", emoji: "🚗" }, { value: "pet", label: "Pets", emoji: "🐾" },
];
const emoji = (kind: string) => KINDS.find((k) => k.value === kind)?.emoji ?? "•";

/** Two ways to put the family calendar into a phone's or a computer's calendar app. */
function ShareDialog({ onClose }: { onClose: () => void }) {
  // In a browser with no server address, the page itself comes from the household server.
  const base = serverUrl() || (isTauri() ? "" : location.origin);
  const feed = base ? `${base.replace(/^http/, "webcal")}/calendar.ics${serverPassword(base) ? `?key=${encodeURIComponent(serverPassword(base))}` : ""}` : "";
  const download = async () => {
    const r = await attempt(() => call<{ ics: string }>("calendar.ics"));
    if (r) saveTextFile("family-calendar.ics", "text/calendar", r.ics);
  };
  return (
    <Modal opened onClose={onClose} title={<Text fw={800} fz="lg">Send to a calendar app</Text>}>
      <Stack>
        <Box>
          <Text fw={700}>A file, one time</Text>
          <Text size="sm" c="dimmed" mb="xs">The file holds the last 30 days and the next year. Open the file to add the dates to Apple Calendar, Google Calendar or Outlook. Later changes need a new file.</Text>
          <Button variant="light" leftSection={<IconDownload size={16} />} onClick={download}>Save the calendar file</Button>
        </Box>
        <Box>
          <Text fw={700}>A link that stays up to date</Text>
          {feed ? (
            <>
              <Text size="sm" c="dimmed" mb="xs">Your household server offers the calendar at this address. Add the address to your calendar app as a subscription.</Text>
              <Code block style={{ wordBreak: "break-all", whiteSpace: "pre-wrap" }}>{feed}</Code>
              <Group mt="xs" gap="xs">
                <CopyButton value={feed}>{({ copied, copy }) => <Button size="compact-sm" variant="default" onClick={copy}>{copied ? "Copied" : "Copy the address"}</Button>}</CopyButton>
                <Button size="compact-sm" variant="default" component="a" href={feed}>Open in the calendar app</Button>
              </Group>
              {serverPassword(base) && <Text size="xs" c="dimmed" mt="xs">The address holds the server password. Share it only with your family.</Text>}
            </>
          ) : <Text size="sm" c="dimmed">This needs the household server. Set the server up in Settings, under “Sync between devices”.</Text>}
        </Box>
      </Stack>
    </Modal>
  );
}

export default function Calendar() {
  const [sharing, setSharing] = useState(false);
  const { settings, memberById } = useApp();
  const mobile = useMediaQuery("(max-width: 48em)") ?? false;
  const [month, setMonth] = useState(today().slice(0, 7));
  const [kinds, setKinds] = useState<string[]>(KINDS.map((k) => k.value));
  const [picked, setPicked] = useState<string | null>(null);

  const first = `${month}-01`;
  const d0 = parseDate(first);
  const last = fmtDate(new Date(d0.getFullYear(), d0.getMonth() + 1, 0));
  // The grid starts on the household's first day of the week.
  const lead = (d0.getDay() - (settings.weekStartsMonday ? 1 : 0) + 7) % 7;
  const gridStart = addDays(first, -lead);
  const cells = Array.from({ length: Math.ceil((lead + Number(last.slice(8))) / 7) * 7 }, (_, i) => addDays(gridStart, i));
  const { data } = useData<CalendarEvent[]>("calendar.list", { start: gridStart, end: cells[cells.length - 1] }, [gridStart]);

  const events = (data ?? []).filter((e) => kinds.includes(e.kind));
  const on = (day: string) => events.filter((e) => e.date === day);
  const move = (n: number) => { setMonth(fmtDate(new Date(d0.getFullYear(), d0.getMonth() + n, 1)).slice(0, 7)); setPicked(null); };
  const title = d0.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const names = cells.slice(0, 7).map((c) => parseDate(c).toLocaleDateString(undefined, { weekday: "short" }));

  const line = (e: CalendarEvent, i: number) => (
    <Group key={i} wrap="nowrap" gap="sm" py={6} style={{ cursor: "pointer", opacity: e.done ? 0.5 : 1 }} onClick={() => navigate(e.link)}>
      <Text fz={20} lh={1} w={26} ta="center">{emoji(e.kind)}</Text>
      <Box style={{ flex: 1, minWidth: 0 }}>
        <Text fw={650} truncate style={{ textDecoration: e.done ? "line-through" : undefined }}>{e.title}</Text>
        {e.detail && <Text size="xs" c="dimmed" truncate>{e.detail}</Text>}
      </Box>
      {e.memberId && <Avatar m={memberById(e.memberId)} size="sm" />}
    </Group>
  );
  const agendaDays = (picked ? [picked] : cells.filter((c) => c.startsWith(month))).filter((c) => picked || on(c).length > 0);

  return (
    <>
      <PageHeader title="Family calendar" sub="Meals, training, dates, bills and home tasks in one place"
        right={
          <Group gap="xs">
            <Button variant="default" size="compact-sm" leftSection={<IconCalendarShare size={15} />} onClick={() => setSharing(true)}>Send to my phone's calendar</Button>
            <ActionIcon variant="default" size="lg" onClick={() => move(-1)} aria-label="Month before"><IconChevronLeft size={18} /></ActionIcon>
            <Text fw={750} w={150} ta="center">{title}</Text>
            <ActionIcon variant="default" size="lg" onClick={() => move(1)} aria-label="Next month"><IconChevronRight size={18} /></ActionIcon>
            {month !== today().slice(0, 7) && <Button variant="subtle" size="compact-sm" onClick={() => { setMonth(today().slice(0, 7)); setPicked(null); }}>Today</Button>}
          </Group>
        } />
      <Chip.Group multiple value={kinds} onChange={setKinds}>
        <Group gap={6} mb="lg">{KINDS.map((k) => <Chip key={k.value} value={k.value}>{k.emoji} {k.label}</Chip>)}</Group>
      </Chip.Group>

      <Card p={mobile ? "xs" : "md"} mb="lg">
        <Box style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: mobile ? 2 : 6 }}>
          {names.map((n) => <Text key={n} ta="center" size="xs" fw={700} c="dimmed" tt="uppercase" pb={4}>{n}</Text>)}
          {cells.map((c) => {
            const list = on(c);
            const inMonth = c.startsWith(month);
            const isToday = c === today();
            return (
              <UnstyledButton key={c} onClick={() => setPicked(picked === c ? null : c)} aria-label={`${longDate(c)}: ${list.length} event${list.length === 1 ? "" : "s"}`}
                style={{
                  minHeight: mobile ? 52 : 104, padding: mobile ? 4 : 8, borderRadius: 10, opacity: inMonth ? 1 : 0.4, overflow: "hidden",
                  border: `1.5px solid ${picked === c ? "var(--mantine-color-orange-6)" : "var(--mantine-color-default-border)"}`,
                  background: isToday ? "var(--mantine-color-orange-light)" : undefined, display: "flex", flexDirection: "column", alignItems: "stretch", justifyContent: "flex-start",
                }}>
                <Text size="sm" fw={isToday ? 850 : 650} c={isToday ? "orange" : undefined} ta={mobile ? "center" : "left"}>{Number(c.slice(8))}</Text>
                {mobile ? (
                  <Text ta="center" fz={11} lh={1.3} style={{ letterSpacing: -1 }}>{[...new Set(list.map((e) => emoji(e.kind)))].slice(0, 3).join("")}</Text>
                ) : (
                  <Stack gap={1} mt={2}>
                    {list.slice(0, 3).map((e, i) => (
                      <Text key={i} fz={11.5} lh={1.35} truncate style={{ opacity: e.done ? 0.5 : 1 }}>{emoji(e.kind)} {e.title}</Text>
                    ))}
                    {list.length > 3 && <Text fz={11} c="dimmed">+{list.length - 3} more</Text>}
                  </Stack>
                )}
              </UnstyledButton>
            );
          })}
        </Box>
      </Card>

      {data && events.filter((e) => e.date.startsWith(month)).length === 0 && !picked ? (
        <Card><Empty emoji="🗓️" title="Nothing planned this month">Plan meals, schedule workouts or add home tasks. They show up here.</Empty></Card>
      ) : (
        <Stack gap="md">
          {agendaDays.map((day) => (
            <Card key={day}>
              <Group justify="space-between" mb={2}>
                <Text fw={800}>{longDate(day)}</Text>
                {day === today() && <Badge color="orange">Today</Badge>}
              </Group>
              {on(day).length === 0 ? <Text size="sm" c="dimmed">Nothing planned.</Text> : <Stack gap={0}>{on(day).map(line)}</Stack>}
            </Card>
          ))}
        </Stack>
      )}
      {sharing && <ShareDialog onClose={() => setSharing(false)} />}
    </>
  );
}
