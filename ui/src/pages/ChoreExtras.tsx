// Extra one-time jobs that the first child takes, and the reading log.
import { useState } from "react";
import { ActionIcon, Badge, Box, Button, Card, Group, NumberInput, Select, SimpleGrid, Stack, Text, TextInput } from "@mantine/core";
import { IconPlus, IconX } from "@tabler/icons-react";
import { call } from "../api";
import type { Job, Member, ReadingEntry } from "../types";
import { Avatar, Empty, ask, attempt, useApp, useData } from "../ui";
import { fullDate, today } from "../util";
import { CHORE_EMOJI } from "./homeUtil";

export function JobsCard({ adult, onChange }: { adult: boolean; onChange: () => void }) {
  const { member, members, memberById } = useApp();
  const { data, reload } = useData<Job[]>("jobs.list");
  const [name, setName] = useState("");
  const [points, setPoints] = useState<number | string>(30);
  const [emoji, setEmoji] = useState("⭐");
  const kids = members.filter((m) => m.kind === "child");
  const jobs = data ?? [];
  const live = jobs.filter((j) => j.status !== "done");
  const done = jobs.filter((j) => j.status === "done").slice(0, 5);
  const run = async (fn: () => Promise<unknown>, ok?: string) => { if ((await attempt(fn, ok)) !== undefined) { reload(); onChange(); } };
  const add = () => name.trim() && run(async () => { await call("jobs.save", { job: { name: name.trim(), emoji, points: Number(points) || 0 } }); setName(""); });
  const claim = async (j: Job) => {
    // A child takes the job for themselves. An adult chooses the child.
    let who: Member | undefined = member?.kind === "child" ? member : undefined;
    if (!who && kids.length === 1) who = kids[0];
    if (!who) return;
    run(() => call("jobs.claim", { id: j.id, memberId: who!.id }), `${who.name} has the job`);
  };
  return (
    <Card>
      <Text fw={800} mb={4}>⚡ Extra jobs</Text>
      <Text size="sm" c="dimmed" mb="sm">One-time jobs for extra points. The first child to take a job has it.</Text>
      {adult && (
        <Group align="flex-end" gap="xs" mb="sm">
          <Select w={76} aria-label="Picture" allowDeselect={false} value={emoji} onChange={(v) => v && setEmoji(v)} data={CHORE_EMOJI} />
          <TextInput style={{ flex: 1, minWidth: 150 }} placeholder="Wash the car" value={name} onChange={(e) => setName(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && add()} aria-label="Job" />
          <NumberInput w={96} min={1} max={1000} value={points} onChange={setPoints} aria-label="Points" suffix=" pts" />
          <ActionIcon size={36} onClick={add} aria-label="Add the job"><IconPlus size={18} /></ActionIcon>
        </Group>
      )}
      <Stack gap={0}>
        {live.map((j) => {
          const who = j.claimedBy ? memberById(j.claimedBy) : undefined;
          const mine = j.claimedBy === member?.id;
          return (
            <Group key={j.id} wrap="nowrap" py={8} className="hgg-row" gap="sm">
              <Text fz={24} lh={1}>{j.emoji}</Text>
              <Box style={{ flex: 1, minWidth: 0 }}>
                <Text fw={700} truncate>{j.name}</Text>
                <Text size="xs" c="dimmed">{who ? `${who.name} is doing this` : "Open to the first child"}</Text>
              </Box>
              <Badge color="yellow" variant="light">+{j.points}</Badge>
              {j.status === "open" && (member?.kind === "child" || kids.length === 1) && <Button size="compact-sm" onClick={() => claim(j)}>{member?.kind === "child" ? "I'll do it" : `Give to ${kids[0].name}`}</Button>}
              {j.status === "open" && member?.kind !== "child" && kids.length > 1 && (
                <Select w={130} size="xs" placeholder="Give to…" value={null} data={kids.map((k) => ({ value: k.id, label: `${k.avatar} ${k.name}` }))}
                  onChange={(v) => v && run(() => call("jobs.claim", { id: j.id, memberId: v }))} aria-label={`Give ${j.name} to a child`} />
              )}
              {j.status === "claimed" && (mine || adult) && (
                <>
                  <Button size="compact-sm" color="teal" onClick={() => run(() => call("jobs.done", { id: j.id, byAdult: adult }), adult ? "Done. Points added." : "Done! An adult will check it. 🎉")}>Done</Button>
                  <Button size="compact-sm" variant="subtle" color="gray" onClick={() => run(() => call("jobs.release", { id: j.id }))}>Give back</Button>
                </>
              )}
              {who && !mine && !adult && <Avatar m={who} size="sm" />}
              {adult && <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Delete ${j.name}`} onClick={async () => { if (await ask(`Delete “${j.name}”?`, undefined, "Delete")) run(() => call("jobs.delete", { id: j.id })); }}><IconX size={14} /></ActionIcon>}
            </Group>
          );
        })}
        {data && live.length === 0 && <Text size="sm" c="dimmed" py={6}>{adult ? "No open jobs. Add one above." : "No extra jobs right now. Ask an adult."}</Text>}
      </Stack>
      {done.length > 0 && <Text size="xs" c="dimmed" mt="sm">Done lately: {done.map((j) => `${j.emoji} ${j.name} (${memberById(j.claimedBy ?? "")?.name ?? "?"})`).join(" · ")}</Text>}
    </Card>
  );
}

export function ReadingCard({ adult, onChange }: { adult: boolean; onChange: () => void }) {
  const { member, members, memberById, settings } = useApp();
  const { data, reload } = useData<ReadingEntry[]>("reading.list");
  const kids = members.filter((m) => m.kind === "child");
  const [who, setWho] = useState<string | null>(member?.kind === "child" ? member.id : kids[0]?.id ?? member?.id ?? null);
  const [minutes, setMinutes] = useState<number | string>(20);
  const [title, setTitle] = useState("");
  const per10 = settings.rewards.readingPoints ?? 0;
  const entries = data ?? [];
  const weekAgo = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  const readers = (kids.length ? kids : members).map((m) => {
    const mine = entries.filter((e) => e.memberId === m.id);
    return { m, week: mine.filter((e) => e.date >= weekAgo).reduce((n, e) => n + e.minutes, 0), books: new Set(mine.map((e) => e.title.trim().toLowerCase()).filter(Boolean)).size };
  });
  const run = async (fn: () => Promise<unknown>, ok?: string) => { if ((await attempt(fn, ok)) !== undefined) { reload(); onChange(); } };
  const add = () => {
    const target = member?.kind === "child" ? member.id : who;
    if (!target || !Number(minutes)) return;
    const earns = memberById(target)?.kind === "child" ? Math.floor((Number(minutes) * per10) / 10) : 0;
    run(async () => { await call("reading.save", { memberId: target, date: today(), minutes: Number(minutes), title: title.trim(), byAdult: adult }); },
      earns ? `Saved. +${earns} points${adult || !settings.rewards.approval ? "" : " when an adult approves"}` : "Saved");
  };
  return (
    <Card>
      <Text fw={800} mb={4}>📖 Reading log</Text>
      <Text size="sm" c="dimmed" mb="sm">{per10 > 0 ? `Children earn ${per10} point${per10 === 1 ? "" : "s"} for each 10 minutes of reading.` : "Record what everyone reads."}</Text>
      <Group align="flex-end" gap="xs" mb="md">
        {member?.kind !== "child" && <Select w={140} label="Who" allowDeselect={false} value={who} onChange={setWho} data={members.map((m) => ({ value: m.id, label: `${m.avatar} ${m.name}` }))} />}
        <NumberInput w={110} label="Minutes" min={1} max={600} step={5} value={minutes} onChange={setMinutes} />
        <TextInput style={{ flex: 1, minWidth: 150 }} label="Book (optional)" placeholder="The Hobbit" value={title} onChange={(e) => setTitle(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <Button onClick={add}>Add</Button>
      </Group>
      {entries.length === 0 && data ? <Empty emoji="📚" title="No reading yet" /> : (
        <>
          <SimpleGrid cols={{ base: 2, sm: Math.min(4, Math.max(2, readers.length)) }} spacing="xs" mb="sm">
            {readers.map(({ m, week, books }) => (
              <Group key={m.id} gap="xs" wrap="nowrap">
                <Avatar m={m} size="sm" />
                <Box><Text size="sm" fw={700} lh={1.2}>{week} min this week</Text><Text size="xs" c="dimmed">{books} book{books === 1 ? "" : "s"}</Text></Box>
              </Group>
            ))}
          </SimpleGrid>
          <Stack gap={0}>
            {entries.slice(0, 8).map((e) => (
              <Group key={e.id} wrap="nowrap" py={5} className="hgg-row" gap="sm">
                <Avatar m={memberById(e.memberId)} size="xs" />
                <Text size="sm" style={{ flex: 1 }} truncate>{e.title || "Reading"}</Text>
                <Text size="xs" c="dimmed" className="nowrap">{e.minutes} min · {fullDate(e.date)}</Text>
                {(adult || e.memberId === member?.id) && (
                  <ActionIcon variant="subtle" color="gray" size="sm" aria-label="Delete this entry" onClick={() => run(() => call("reading.delete", { id: e.id }))}><IconX size={13} /></ActionIcon>
                )}
              </Group>
            ))}
          </Stack>
        </>
      )}
    </Card>
  );
}
