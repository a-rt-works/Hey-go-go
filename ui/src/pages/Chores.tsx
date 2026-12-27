import { useState } from "react";
import {
  ActionIcon, Badge, Box, Button, Card, Checkbox, Group, Modal, MultiSelect, NumberInput, Popover, Progress, SegmentedControl, Select, SimpleGrid, Stack, Switch,
  Tabs, Text, TextInput, Tooltip,
} from "@mantine/core";
import { IconCamera, IconCheck, IconGift, IconLock, IconPencil, IconPlus, IconStarFilled, IconTrash, IconX } from "@tabler/icons-react";
import { call, setSessionPin } from "../api";
import { JobsCard, ReadingCard } from "./ChoreExtras";
import type { Chore, ChoreAudience, ChoreBoard, ChoreFrequency, Member, MemberPoints, PointEntry, Reward, RewardSettings } from "../types";
import { Avatar, Empty, PageHeader, ask, attempt, toast, unlockAdult, useApp, useData, usePinUnlocked } from "../ui";
import { relDay } from "../util";
import { CHORE_EMOJI, FREQUENCY_LABEL, REWARD_EMOJI, STARTER_CHORES, STARTER_REWARDS, badgesFor, choresFor, money, pickPhoto, readFile, type ChoreState } from "./homeUtil";

function EmojiPicker({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover opened={open} onChange={setOpen} position="bottom-start" withArrow>
      <Popover.Target>
        <Button variant="default" w={56} h={36} px={0} fz={20} mt={25} onClick={() => setOpen(!open)} aria-label="Choose a picture">{value || "⭐"}</Button>
      </Popover.Target>
      <Popover.Dropdown>
        <SimpleGrid cols={8} spacing={2}>
          {options.map((e) => <ActionIcon key={e} variant={e === value ? "light" : "subtle"} size="lg" fz={18} onClick={() => { onChange(e); setOpen(false); }}>{e}</ActionIcon>)}
        </SimpleGrid>
      </Popover.Dropdown>
    </Popover>
  );
}

function ChoreEditor({ chore, onClose }: { chore: Chore; onClose: (changed: boolean) => void }) {
  const { members } = useApp();
  const [x, setX] = useState(chore);
  const save = async () => { if (await attempt(() => call("chores.save", { chore: x }), "Saved")) onClose(true); };
  const del = async () => {
    if (!(await ask(`Delete “${chore.name}”?`, "Points already earned stay in the history.", "Delete"))) return;
    if (await attempt(() => call("chores.delete", { id: chore.id }), "Deleted")) onClose(true);
  };
  return (
    <Modal opened onClose={() => onClose(false)} title={<Text fw={800} fz="lg">{chore.id ? "Edit chore" : "Add a chore"}</Text>}>
      <Stack>
        <Group wrap="nowrap" align="flex-start">
          <EmojiPicker value={x.emoji} options={CHORE_EMOJI} onChange={(emoji) => setX({ ...x, emoji })} />
          <TextInput style={{ flex: 1 }} label="Chore" placeholder="Feed the dog" value={x.name} onChange={(e) => setX({ ...x, name: e.currentTarget.value })} data-autofocus />
          <NumberInput w={100} label="Points" min={0} max={1000} value={x.points} onChange={(v) => setX({ ...x, points: Number(v) || 0 })} />
        </Group>
        <Box>
          <Text size="sm" fw={500} mb={4}>How often</Text>
          <SegmentedControl fullWidth value={x.frequency} onChange={(v) => setX({ ...x, frequency: v as ChoreFrequency })}
            data={(Object.keys(FREQUENCY_LABEL) as ChoreFrequency[]).map((f) => ({ value: f, label: FREQUENCY_LABEL[f] }))} />
        </Box>
        <Group grow align="flex-start">
          <Select label="Who" value={x.memberIds.length ? "chosen" : x.audience}
            onChange={(v) => v && (v === "chosen" ? setX({ ...x, memberIds: members.filter((m) => m.kind === "child").map((m) => m.id) }) : setX({ ...x, audience: v as ChoreAudience, memberIds: [] }))}
            data={[{ value: "children", label: "Every child" }, { value: "adults", label: "Every adult" }, { value: "everyone", label: "Everyone" }, { value: "chosen", label: "The people I choose" }]} />
          {x.memberIds.length > 0 && (
            <MultiSelect label="People" data={members.map((m) => ({ value: m.id, label: `${m.avatar} ${m.name}` }))} value={x.memberIds} onChange={(v) => setX({ ...x, memberIds: v })} />
          )}
        </Group>
        <Switch checked={x.rotate} onChange={(e) => setX({ ...x, rotate: e.currentTarget.checked })} label="Take turns"
          description="One person has the chore each week. The turn moves to the next person every Monday." />
        <Switch checked={x.needsPhoto} onChange={(e) => setX({ ...x, needsPhoto: e.currentTarget.checked })} label="Ask for a photo"
          description="A child adds a photo as proof. The app deletes the photo when an adult approves." />
        <Switch checked={x.active} onChange={(e) => setX({ ...x, active: e.currentTarget.checked })} label="Show this chore" description="Turn this off to pause the chore." />
        <Group justify="space-between" mt="xs">
          {chore.id ? <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={del}>Delete</Button> : <span />}
          <Group>
            <Button variant="default" onClick={() => onClose(false)}>Cancel</Button>
            <Button disabled={!x.name.trim()} onClick={save}>Save</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

function RewardEditor({ reward, onClose }: { reward: Reward; onClose: (changed: boolean) => void }) {
  const [x, setX] = useState(reward);
  const save = async () => { if (await attempt(() => call("rewards.save", { reward: x }), "Saved")) onClose(true); };
  const del = async () => {
    if (!(await ask(`Delete “${reward.name}”?`, "Points already spent stay in the history.", "Delete"))) return;
    if (await attempt(() => call("rewards.delete", { id: reward.id }), "Deleted")) onClose(true);
  };
  return (
    <Modal opened onClose={() => onClose(false)} title={<Text fw={800} fz="lg">{reward.id ? "Edit reward" : "Add a reward"}</Text>}>
      <Stack>
        <Group wrap="nowrap" align="flex-start">
          <EmojiPicker value={x.emoji} options={REWARD_EMOJI} onChange={(emoji) => setX({ ...x, emoji })} />
          <TextInput style={{ flex: 1 }} label="Reward" placeholder="Movie night" value={x.name} onChange={(e) => setX({ ...x, name: e.currentTarget.value })} data-autofocus />
          <NumberInput w={110} label="Costs points" min={0} max={100000} value={x.cost} onChange={(v) => setX({ ...x, cost: Number(v) || 0 })} />
        </Group>
        <Group justify="space-between" mt="xs">
          {reward.id ? <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={del}>Delete</Button> : <span />}
          <Group>
            <Button variant="default" onClick={() => onClose(false)}>Cancel</Button>
            <Button disabled={!x.name.trim()} onClick={save}>Save</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

function BonusDialog({ m, onClose }: { m: Member; onClose: (changed: boolean) => void }) {
  const [points, setPoints] = useState<number | string>(10);
  const [why, setWhy] = useState("");
  const [take, setTake] = useState(false);
  const save = async () => {
    const n = Math.abs(Number(points) || 0) * (take ? -1 : 1);
    if (await attempt(() => call("points.add", { memberId: m.id, points: n, description: why }), take ? "Points removed" : "Bonus points added")) onClose(true);
  };
  return (
    <Modal opened onClose={() => onClose(false)} title={<Text fw={800} fz="lg">Points for {m.name}</Text>}>
      <Stack>
        <SegmentedControl fullWidth value={take ? "take" : "give"} onChange={(v) => setTake(v === "take")} data={[{ value: "give", label: "Give bonus points" }, { value: "take", label: "Take points away" }]} />
        <Group wrap="nowrap" align="flex-end">
          <NumberInput w={110} label="Points" min={1} max={10000} value={points} onChange={setPoints} />
          <TextInput style={{ flex: 1 }} label="Reason" placeholder={take ? "Why?" : "Helped a neighbour"} value={why} onChange={(e) => setWhy(e.currentTarget.value)} />
        </Group>
        <Group justify="flex-end">
          <Button variant="default" onClick={() => onClose(false)}>Cancel</Button>
          <Button color={take ? "red" : undefined} disabled={!Number(points)} onClick={save}>{take ? "Take away" : "Give"}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** One chore line: a tick box, or a "+" button for chores that can repeat in a day. */
export function ChoreLine({ s, disabled, onTick, onUndo }: { s: ChoreState; disabled?: boolean; onTick: () => void; onUndo: (p: PointEntry) => void }) {
  const waiting = s.entry?.status === "pending";
  const anytime = s.chore.frequency === "anytime";
  return (
    <Group wrap="nowrap" gap="sm" py={6} style={{ opacity: s.done && !waiting ? 0.55 : 1 }}>
      {anytime
        ? <ActionIcon size={24} radius="md" variant="light" color="teal" disabled={disabled} onClick={onTick} aria-label={`Add ${s.chore.name}`}><IconPlus size={15} /></ActionIcon>
        : <Checkbox size="md" radius="md" color={waiting ? "yellow" : "teal"} checked={s.done} disabled={disabled} aria-label={s.chore.name}
            onChange={() => (s.done && s.entry ? onUndo(s.entry) : onTick())} />}
      <Text style={{ flex: 1, minWidth: 0, textDecoration: s.done && !waiting ? "line-through" : undefined }}>
        {s.chore.emoji} {s.chore.name}
        {s.chore.frequency === "weekly" && <Text span size="xs" c="dimmed"> · this week</Text>}
        {s.chore.rotate && <Text span size="xs" c="dimmed"> · your turn</Text>}
        {s.chore.needsPhoto && !s.done && <IconCamera size={13} style={{ marginLeft: 6, verticalAlign: -2, opacity: 0.6 }} />}
        {anytime && s.count > 0 && <Text span size="xs" c="dimmed"> · {s.count}× today</Text>}
      </Text>
      {waiting && <Badge size="sm" color="yellow">Waiting</Badge>}
      {s.chore.points > 0 && <Text size="sm" fw={750} c="orange" className="nowrap">+{s.chore.points}</Text>}
    </Group>
  );
}

/** Tick a chore. A child adds a photo first when the chore asks for one. Returns the new entry. */
export async function completeChore(chore: Chore, memberId: string, adult: boolean): Promise<PointEntry | undefined> {
  let photo: string | undefined;
  if (chore.needsPhoto && !adult) {
    toast("Take a photo to show the chore is done. 📸");
    const file = await pickPhoto();
    if (!file) return undefined;
    const read = await attempt(() => readFile(file, 1200));
    if (!read) return undefined;
    photo = read.data;
  }
  const p = await attempt(() => call<PointEntry>("chores.complete", { choreId: chore.id, memberId, byAdult: adult, photo }));
  if (p) toast(p.status === "pending" ? "Done! An adult will check it. ⭐" : p.points > 0 ? `+${p.points} points ⭐` : "Done ✓");
  return p;
}

function PhotoDialog({ entry, onClose }: { entry: PointEntry; onClose: () => void }) {
  const photo = useData<{ data: string }>("points.photo", { id: entry.id });
  return (
    <Modal opened onClose={onClose} size="lg" title={<Text fw={800}>{entry.description}</Text>}>
      {photo.data ? <img src={`data:image/jpeg;base64,${photo.data.data}`} alt="Proof" style={{ maxWidth: "100%", maxHeight: "70vh", borderRadius: 12 }} /> : <Text c="dimmed">{photo.error ?? "Loading…"}</Text>}
    </Modal>
  );
}

function PayoutDialog({ m, mp, rules, currency, onClose }: { m: Member; mp: MemberPoints; rules: RewardSettings; currency: string; onClose: (changed: boolean) => void }) {
  const [points, setPoints] = useState<number | string>(mp.balance);
  const n = Math.max(0, Math.min(mp.balance, Number(points) || 0));
  const save = async () => { if (await attempt(() => call("rewards.payout", { memberId: m.id, points: n }), `Paid ${money(n * rules.pointValue, currency)} to ${m.name}`)) onClose(true); };
  return (
    <Modal opened onClose={() => onClose(false)} title={<Text fw={800} fz="lg">Pay allowance to {m.name}</Text>}>
      <Stack>
        <Text c="dimmed">{m.name} has {mp.balance} points. One point is worth {money(rules.pointValue, currency)}.</Text>
        <NumberInput label="Points to pay out" min={1} max={mp.balance} value={points} onChange={setPoints} />
        <Text fw={800} fz={26}>{money(n * rules.pointValue, currency)}</Text>
        <Text size="sm" c="dimmed">Give {m.name} the money yourself. The app takes the points off the balance.</Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={() => onClose(false)}>Cancel</Button>
          <Button disabled={n <= 0} onClick={save}>Pay out</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function PinCard() {
  const { settings, refresh } = useApp();
  const [pin, setPin] = useState("");
  const [current, setCurrent] = useState("");
  const save = async (next: string) => {
    if (!(await attempt(() => call("rewards.setPin", { pin: next, current }), next ? "PIN saved" : "PIN removed"))) return;
    setSessionPin(next);
    setPin(""); setCurrent("");
    refresh();
  };
  return (
    <Card>
      <Group justify="space-between" mb="xs">
        <Text fw={800}><IconLock size={17} style={{ verticalAlign: -3 }} /> Parent PIN</Text>
        <Badge color={settings.hasPin ? "teal" : "gray"}>{settings.hasPin ? "On" : "Off"}</Badge>
      </Group>
      <Text size="sm" c="dimmed" mb="sm">With a PIN, only a person who knows it can approve chores, give points or change the rules. The app asks once each time it opens.</Text>
      <Group align="flex-end">
        {settings.hasPin && <TextInput w={130} type="password" inputMode="numeric" label="Current PIN" value={current} onChange={(e) => setCurrent(e.currentTarget.value)} />}
        <TextInput w={170} type="password" inputMode="numeric" label={settings.hasPin ? "New PIN" : "PIN, 4 to 8 digits"} value={pin} onChange={(e) => setPin(e.currentTarget.value.replace(/\D/g, ""))} />
        <Button disabled={pin.length < 4} onClick={() => save(pin)}>Save PIN</Button>
        {settings.hasPin && <Button variant="subtle" color="red" disabled={!current} onClick={() => save("")}>Remove PIN</Button>}
      </Group>
    </Card>
  );
}

export default function Chores() {
  const { member, members, memberById, settings, refresh } = useApp();
  const unlocked = usePinUnlocked(settings.hasPin);
  const [photoOf, setPhotoOf] = useState<PointEntry | null>(null);
  const [payFor, setPayFor] = useState<Member | null>(null);
  const board = useData<ChoreBoard>("chores.board");
  const history = useData<PointEntry[]>("points.list", { limit: 40 });
  const [tab, setTab] = useState<string | null>("today");
  const [editChore, setEditChore] = useState<Chore | null>(null);
  const [editReward, setEditReward] = useState<Reward | null>(null);
  const [bonusFor, setBonusFor] = useState<Member | null>(null);
  const [shopFor, setShopFor] = useState<string | null>(null);

  const isAdult = member?.kind === "adult";
  // With a parent PIN, an adult profile acts as an adult only after the PIN.
  const adult = isAdult && unlocked;
  const rules = settings.rewards;
  const b = board.data;
  const reload = () => { board.reload(); history.reload(); };
  const run = async (fn: () => Promise<unknown>, ok?: string) => { if ((await attempt(fn, ok)) !== undefined) reload(); };

  const tick = async (chore: Chore, memberId: string) => { if (await completeChore(chore, memberId, adult)) reload(); };
  const undo = (p: PointEntry) => run(() => call("points.delete", { id: p.id, byAdult: adult }));
  const redeem = async (r: Reward, mp: MemberPoints) => {
    const m = memberById(mp.memberId);
    if (!m || !(await ask(`Spend ${r.cost} points?`, `${m.name} gets: ${r.emoji} ${r.name}`, "Spend points", false))) return;
    run(() => call("rewards.redeem", { rewardId: r.id, memberId: m.id }), `Enjoy, ${m.name}! 🎉`);
  };
  const addStarters = () =>
    run(async () => {
      for (const c of STARTER_CHORES) await call("chores.save", { chore: { ...newChore, ...c } });
      if ((b?.rewards.length ?? 0) === 0) for (const r of STARTER_REWARDS) await call("rewards.save", { reward: { ...r, active: true } });
    }, "Added the starter chores and rewards");
  const saveRules = async (rewards: typeof settings.rewards) => {
    if (await attempt(() => call("settings.save", { settings: { ...settings, rewards } }), "Saved")) refresh();
  };

  if (!b) return <PageHeader title="Chores & rewards" />;

  const kids = members.filter((m) => m.kind === "child");
  const shopMember = b.members.find((m) => m.memberId === (shopFor ?? (adult ? b.members[0]?.memberId : member?.id))) ?? b.members[0];
  const activeRewards = b.rewards.filter((r) => r.active);

  if (kids.length === 0 && b.members.length === 0) {
    return (
      <>
        <PageHeader title="Chores & rewards" sub="Children earn points for chores and spend them on rewards" />
        <Card><Empty emoji="🧒" title="No children in this household yet">Add a child in Settings → Family. Then set up chores here.</Empty></Card>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Chores & rewards" sub={relDay(b.date)}
        right={isAdult && !unlocked
          ? <Button variant="light" leftSection={<IconLock size={16} />} onClick={() => unlockAdult(settings.hasPin)}>Unlock adult tools</Button>
          : adult && b.pending.length > 0 ? <Badge size="lg" color="yellow">{b.pending.length} waiting for you</Badge> : undefined} />

      <Tabs value={tab} onChange={setTab} variant="pills" radius="xl" keepMounted={false}>
        <Tabs.List mb="lg">
          <Tabs.Tab value="today">Chores</Tabs.Tab>
          <Tabs.Tab value="rewards">Rewards</Tabs.Tab>
          <Tabs.Tab value="extras">Jobs & reading</Tabs.Tab>
          <Tabs.Tab value="history">History</Tabs.Tab>
          {adult && <Tabs.Tab value="setup">Set up</Tabs.Tab>}
        </Tabs.List>

        <Tabs.Panel value="today">
          <Stack gap="lg">
            {adult && b.pending.length > 0 && (
              <Card style={{ borderColor: "var(--mantine-color-yellow-5)" }}>
                <Group justify="space-between" mb="xs">
                  <Text fw={800}>👀 Waiting for an adult</Text>
                  <Button size="compact-sm" variant="light" color="teal" onClick={() => run(async () => { for (const p of b.pending) await call("points.approve", { id: p.id }); }, "Approved")}>Approve all</Button>
                </Group>
                <Stack gap={2}>
                  {b.pending.map((p) => (
                    <Group key={p.id} wrap="nowrap" gap="sm" py={4}>
                      <Avatar m={memberById(p.memberId)} size="sm" />
                      <Box style={{ flex: 1, minWidth: 0 }}>
                        <Text fw={650} truncate>{p.description}</Text>
                        <Text size="xs" c="dimmed">{memberById(p.memberId)?.name} · {relDay(p.date)} · +{p.points}</Text>
                      </Box>
                      {p.hasPhoto && <Button size="compact-sm" variant="default" leftSection={<IconCamera size={14} />} onClick={() => setPhotoOf(p)}>Photo</Button>}
                      <ActionIcon variant="light" color="teal" size="lg" onClick={() => run(() => call("points.approve", { id: p.id }))} aria-label="Approve"><IconCheck size={18} /></ActionIcon>
                      <ActionIcon variant="light" color="red" size="lg" onClick={() => run(() => call("points.delete", { id: p.id, byAdult: true }))} aria-label="Not done"><IconX size={18} /></ActionIcon>
                    </Group>
                  ))}
                </Stack>
              </Card>
            )}

            {b.chores.length === 0 ? (
              <Card>
                <Empty emoji="⭐" title="No chores yet">
                  {adult ? "Start with a ready-made set, or add your own." : "Ask an adult to add chores."}
                  {adult && (
                    <Group justify="center">
                      <Button onClick={addStarters}>Add starter chores and rewards</Button>
                      <Button variant="default" onClick={() => setEditChore(newChore)}>Add my own</Button>
                    </Group>
                  )}
                </Empty>
              </Card>
            ) : (
              <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="lg">
                {b.members.map((mp) => {
                  const m = memberById(mp.memberId);
                  if (!m) return null;
                  const list = choresFor(b, m.id);
                  const goal = rules.goals[m.id];
                  const earned = badgesFor(mp);
                  const countable = list.filter((s) => s.chore.frequency !== "anytime");
                  // A child can only tick their own chores.
                  const locked = !adult && member?.id !== m.id;
                  return (
                    <Card key={m.id} style={{ borderTop: `4px solid ${m.color}` }}>
                      <Group wrap="nowrap" mb="sm">
                        <Avatar m={m} size="lg" />
                        <Box style={{ flex: 1, minWidth: 0 }}>
                          <Text fw={800} truncate>{m.name}</Text>
                          <Text size="xs" c="dimmed">
                            +{mp.earnedWeek} this week{mp.pending > 0 && ` · ${mp.pending} waiting`}{mp.streak > 1 && ` · 🔥 ${mp.streak} days`}
                          </Text>
                        </Box>
                        <Box ta="right">
                          <Text fz={28} fw={850} lh={1} c="orange" style={{ letterSpacing: "-0.03em" }}><IconStarFilled size={20} /> {mp.balance}</Text>
                          <Text size="xs" c="dimmed" fw={650}>{rules.pointValue > 0 ? `points · ${money(mp.balance * rules.pointValue, settings.currency)}` : "points"}</Text>
                        </Box>
                      </Group>
                      {list.length === 0 ? <Text size="sm" c="dimmed">No chores for {m.name}.</Text> : (
                        <Stack gap={0}>
                          {list.map((s) => <ChoreLine key={s.chore.id} s={s} disabled={locked} onTick={() => tick(s.chore, m.id)} onUndo={undo} />)}
                        </Stack>
                      )}
                      {countable.length > 0 && countable.every((s) => s.done) && <Text size="sm" fw={700} c="teal" mt="xs">All done! 🎉</Text>}
                      {goal?.name && goal.points > 0 && (
                        <Box mt="sm">
                          <Group justify="space-between" mb={4}>
                            <Text size="sm" fw={700}>🎯 {goal.name}</Text>
                            <Text size="sm" c="dimmed">{Math.min(mp.balance, goal.points)} / {goal.points}</Text>
                          </Group>
                          <Progress value={Math.min(100, (mp.balance / goal.points) * 100)} color="orange" radius="xl" size="md" />
                        </Box>
                      )}
                      {(m.kind === "child" || mp.earnedTotal > 0) && <Group gap={4} mt="sm">
                        {earned.map((bd) => (
                          <Tooltip key={bd.name} label={bd.earned ? bd.name : `Not yet: ${bd.name}`} withArrow>
                            <Text fz={20} lh={1} style={{ filter: bd.earned ? undefined : "grayscale(1)", opacity: bd.earned ? 1 : 0.25 }}>{bd.emoji}</Text>
                          </Tooltip>
                        ))}
                      </Group>}
                      <Group mt="md" gap="xs">
                        <Button size="xs" variant="light" leftSection={<IconGift size={14} />} disabled={locked} onClick={() => { setShopFor(m.id); setTab("rewards"); }}>Spend points</Button>
                        {adult && <Button size="xs" variant="default" onClick={() => setBonusFor(m)}>Bonus</Button>}
                        {adult && rules.pointValue > 0 && mp.balance > 0 && <Button size="xs" variant="default" onClick={() => setPayFor(m)}>Pay out</Button>}
                      </Group>
                    </Card>
                  );
                })}
              </SimpleGrid>
            )}
          </Stack>
        </Tabs.Panel>

        <Tabs.Panel value="extras">
          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
            <JobsCard adult={adult} onChange={reload} />
            <ReadingCard adult={adult} onChange={reload} />
          </SimpleGrid>
        </Tabs.Panel>

        <Tabs.Panel value="rewards">
          {activeRewards.length === 0 ? (
            <Card><Empty emoji="🎁" title="No rewards yet">{adult ? "Add rewards in the Set up tab." : "Ask an adult to add rewards."}</Empty></Card>
          ) : (
            <Stack gap="lg">
              {b.members.length > 0 && shopMember && (
                <Group gap="sm">
                  <Text fw={700}>Spend points for</Text>
                  <SegmentedControl value={shopMember.memberId} onChange={setShopFor}
                    data={b.members.filter((mp) => adult || mp.memberId === member?.id || b.members.length === 1).map((mp) => ({ value: mp.memberId, label: `${memberById(mp.memberId)?.avatar ?? ""} ${memberById(mp.memberId)?.name ?? ""} · ${mp.balance}` }))} />
                </Group>
              )}
              <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="lg">
                {activeRewards.map((r) => {
                  const short = shopMember ? r.cost - shopMember.balance : r.cost;
                  const mine = adult || shopMember?.memberId === member?.id;
                  return (
                    <Card key={r.id}>
                      <Group wrap="nowrap">
                        <Text fz={38} lh={1}>{r.emoji || "🎁"}</Text>
                        <Box style={{ flex: 1, minWidth: 0 }}>
                          <Text fw={750}>{r.name}</Text>
                          <Text size="sm" fw={750} c="orange"><IconStarFilled size={12} /> {r.cost} points</Text>
                        </Box>
                      </Group>
                      <Button mt="md" fullWidth variant={short <= 0 ? "filled" : "default"} disabled={!shopMember || short > 0 || !mine} onClick={() => shopMember && redeem(r, shopMember)}>
                        {short > 0 ? `${short} more points to go` : "Get this reward"}
                      </Button>
                    </Card>
                  );
                })}
              </SimpleGrid>
            </Stack>
          )}
        </Tabs.Panel>

        <Tabs.Panel value="history">
          <Card>
            {(history.data?.length ?? 0) === 0 ? <Empty emoji="📜" title="No points yet" /> : (
              <Stack gap={2}>
                {history.data!.map((p) => (
                  <Group key={p.id} wrap="nowrap" gap="sm" py={5}>
                    <Avatar m={memberById(p.memberId)} size="sm" />
                    <Box style={{ flex: 1, minWidth: 0 }}>
                      <Text fw={650} truncate>{p.description}</Text>
                      <Text size="xs" c="dimmed">{memberById(p.memberId)?.name} · {relDay(p.date)}{p.status === "pending" && " · waiting for an adult"}</Text>
                    </Box>
                    <Text fw={800} c={p.status === "pending" ? "dimmed" : p.points < 0 ? "red" : "teal"} className="nowrap">{p.points > 0 ? "+" : ""}{p.points}</Text>
                    {adult && (
                      <ActionIcon variant="subtle" color="gray" aria-label="Remove"
                        onClick={async () => { if (await ask("Remove this entry?", p.points < 0 ? "The points go back to the balance." : "The points leave the balance.", "Remove")) run(() => call("points.delete", { id: p.id, byAdult: true })); }}>
                        <IconTrash size={15} />
                      </ActionIcon>
                    )}
                  </Group>
                ))}
              </Stack>
            )}
          </Card>
        </Tabs.Panel>

        {adult && (
          <Tabs.Panel value="setup">
            <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
              <Card>
                <Group justify="space-between" mb="xs">
                  <Text fw={800}>⭐ Chores</Text>
                  <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setEditChore(newChore)}>Add</Button>
                </Group>
                {b.chores.length === 0 ? <Button variant="default" onClick={addStarters}>Add starter chores and rewards</Button> : (
                  <Stack gap={0}>
                    {b.chores.map((c) => (
                      <Group key={c.id} wrap="nowrap" gap="sm" py={6} style={{ cursor: "pointer", opacity: c.active ? 1 : 0.5 }} onClick={() => setEditChore(c)}>
                        <Text fz={20} w={26} ta="center">{c.emoji || "⭐"}</Text>
                        <Box style={{ flex: 1, minWidth: 0 }}>
                          <Text fw={650} truncate>{c.name}</Text>
                          <Text size="xs" c="dimmed">
                            {FREQUENCY_LABEL[c.frequency]} · {c.memberIds.length ? c.memberIds.map((id) => memberById(id)?.name).filter(Boolean).join(", ") : c.audience === "adults" ? "every adult" : c.audience === "everyone" ? "everyone" : "every child"}
                            {c.rotate && ` · ${memberById(c.currentMemberId ?? "")?.name ?? "nobody"}'s turn`}{c.needsPhoto && " · photo"}{!c.active && " · paused"}
                          </Text>
                        </Box>
                        <Text fw={750} c="orange" className="nowrap">+{c.points}</Text>
                        <IconPencil size={15} color="gray" />
                      </Group>
                    ))}
                  </Stack>
                )}
              </Card>
              <Stack gap="lg">
                <Card>
                  <Group justify="space-between" mb="xs">
                    <Text fw={800}>🎁 Rewards</Text>
                    <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setEditReward(newReward)}>Add</Button>
                  </Group>
                  {b.rewards.length === 0 ? <Text size="sm" c="dimmed">No rewards yet.</Text> : (
                    <Stack gap={0}>
                      {b.rewards.map((r) => (
                        <Group key={r.id} wrap="nowrap" gap="sm" py={6} style={{ cursor: "pointer" }} onClick={() => setEditReward(r)}>
                          <Text fz={20} w={26} ta="center">{r.emoji || "🎁"}</Text>
                          <Text fw={650} truncate style={{ flex: 1 }}>{r.name}</Text>
                          <Text fw={750} c="orange" className="nowrap">{r.cost}</Text>
                          <IconPencil size={15} color="gray" />
                        </Group>
                      ))}
                    </Stack>
                  )}
                </Card>
                <Card>
                  <Text fw={800} mb="sm">📏 Rules</Text>
                  <Stack gap="md">
                    <Switch checked={settings.rewards.approval} onChange={(e) => saveRules({ ...settings.rewards, approval: e.currentTarget.checked })}
                      label="An adult approves chores" description="A chore that a child ticks off waits for an adult. A chore that an adult ticks off counts at once." />
                    <NumberInput w={220} label="Points for a finished workout" description="For children. Enter 0 to turn this off." min={0} max={1000}
                      value={settings.rewards.workoutPoints} onBlur={(e) => { const n = Number(e.currentTarget.value) || 0; if (n !== settings.rewards.workoutPoints) saveRules({ ...settings.rewards, workoutPoints: n }); }} />
                    <NumberInput w={220} label="Points for 10 minutes of reading" description="For children. Enter 0 to turn this off." min={0} max={100}
                      defaultValue={rules.readingPoints ?? 0} onBlur={(e) => { const n = Number(e.currentTarget.value) || 0; if (n !== rules.readingPoints) saveRules({ ...rules, readingPoints: n }); }} />
                    <NumberInput w={220} label="Allowance: money for one point" description="Enter 0 for no allowance. Set the money sign in Settings." min={0} step={0.01} decimalScale={3}
                      prefix={settings.currency} defaultValue={rules.pointValue} onBlur={(e) => { const n = Number(e.currentTarget.value.replace(/[^0-9.]/g, "")) || 0; if (n !== rules.pointValue) saveRules({ ...rules, pointValue: n }); }} />
                  </Stack>
                </Card>
                <Card>
                  <Text fw={800} mb="xs">🎯 Savings goals</Text>
                  <Text size="sm" c="dimmed" mb="sm">One goal for each person. The card on the Chores tab shows the progress.</Text>
                  <Stack gap="xs">
                    {b.members.map((mp) => {
                      const m = memberById(mp.memberId);
                      const g = rules.goals[mp.memberId] ?? { name: "", points: 0 };
                      if (!m) return null;
                      const save = (next: typeof g) => { if (next.name !== g.name || next.points !== g.points) saveRules({ ...rules, goals: { ...rules.goals, [m.id]: next } }); };
                      return (
                        <Group key={m.id} wrap="nowrap" gap="xs">
                          <Avatar m={m} size="sm" />
                          <TextInput style={{ flex: 1 }} placeholder={`${m.name} saves for…`} defaultValue={g.name} onBlur={(e) => save({ ...g, name: e.currentTarget.value.trim() })} />
                          <NumberInput w={110} placeholder="Points" min={0} defaultValue={g.points || ""} onBlur={(e) => save({ ...g, points: Number(e.currentTarget.value) || 0 })} />
                        </Group>
                      );
                    })}
                  </Stack>
                </Card>
                <PinCard />
              </Stack>
            </SimpleGrid>
          </Tabs.Panel>
        )}
      </Tabs>

      {editChore && <ChoreEditor key={editChore.id || "new"} chore={editChore} onClose={(c) => { setEditChore(null); if (c) reload(); }} />}
      {editReward && <RewardEditor key={editReward.id || "new"} reward={editReward} onClose={(c) => { setEditReward(null); if (c) reload(); }} />}
      {photoOf && <PhotoDialog entry={photoOf} onClose={() => setPhotoOf(null)} />}
      {payFor && b.members.find((x) => x.memberId === payFor.id) && (
        <PayoutDialog m={payFor} mp={b.members.find((x) => x.memberId === payFor.id)!} rules={rules} currency={settings.currency} onClose={(c) => { setPayFor(null); if (c) reload(); }} />
      )}
      {bonusFor && <BonusDialog m={bonusFor} onClose={(c) => { setBonusFor(null); if (c) reload(); }} />}
    </>
  );
}

const newChore: Chore = { id: "", name: "", emoji: "⭐", points: 5, frequency: "daily", memberIds: [], active: true, sortOrder: 0, audience: "children", rotate: false, needsPhoto: false };
const newReward: Reward = { id: "", name: "", emoji: "🎁", cost: 50, active: true };
