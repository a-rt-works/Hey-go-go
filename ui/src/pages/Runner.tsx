import { useEffect, useMemo, useRef, useState } from "react";
import { ActionIcon, Badge, Box, Button, Center, Group, Loader, Paper, SimpleGrid, Stack, Text, Textarea, Title } from "@mantine/core";
import {
  IconCheck, IconMinus, IconPlayerPauseFilled, IconPlayerPlayFilled, IconPlayerSkipForwardFilled, IconPlus, IconX,
} from "@tabler/icons-react";
import { call } from "../api";
import type { Exercise, LoggedSet, Workout } from "../types";
import { Avatar, attempt, choose, navigate, query, useApp, useData } from "../ui";
import { beep, cls, kgLabel, loadKg, mmss, today } from "../util";
import { sayable, speak, stopSpeaking, voicePrefs } from "../speech";
import { notify } from "../notify";
import { exName, flatten, sportIcon, type Step } from "./workoutUtil";

function useWakeLock() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    return () => { lock?.release().catch(() => {}); };
  }, []);
}

export default function Runner({ workoutId }: { workoutId: string }) {
  const { settings, member: active, memberById } = useApp();
  const member = memberById(query("member") ?? "") ?? active;
  const scheduleId = query("schedule");
  const { data: workout } = useData<Workout>("workouts.get", { id: workoutId });
  const { data: exercises } = useData<Exercise[]>("exercises.list");
  const exMap = useMemo(() => new Map((exercises ?? []).map((e) => [e.id, e])), [exercises]);
  const steps = useMemo(() => (workout ? flatten(workout) : []), [workout]);
  useWakeLock();

  const [i, setI] = useState(-1); // -1 = ready screen
  const [remaining, setRemaining] = useState(0);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [reps, setReps] = useState<number>(0);
  const [amrapRounds, setAmrapRounds] = useState(0);
  const [sets, setSets] = useState<LoggedSet[]>([]);
  const [startedAt] = useState(() => Date.now());
  const [finished, setFinished] = useState(false);
  const [rpe, setRpe] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const elapsedRef = useRef(0);

  const step: Step | undefined = steps[i];

  // Set up each step when it starts.
  useEffect(() => {
    if (!step) return;
    if (step.type === "work") {
      setReps(step.reps ?? 0);
      if (step.seconds != null) { setRemaining(step.seconds); setRunning(step.block.kind === "intervals"); } else setRunning(false);
    } else if (step.type === "rest") {
      setRemaining(step.seconds); setRunning(true);
    } else if (step.type === "emom") {
      setRemaining(60); setRunning(true);
    } else if (step.type === "amrap") {
      setRemaining(step.seconds); setRunning(false); setAmrapRounds(0);
    }
    setPaused(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, steps]);

  // ---------- spoken cues ----------
  const cues = useMemo(() => voicePrefs().workoutCues, []);
  const say = (t: string, queue = false) => { if (cues) speak(sayable(t), { queue }); };
  useEffect(() => () => stopSpeaking(), []);
  const duration = (sec: number) => (sec < 90 ? `${sec} seconds` : `${Math.round(sec / 60)} minutes`);
  const describe = (s: Step | undefined): string => {
    if (!s) return "the finish";
    if (s.type === "work") {
      const dose = s.reps != null ? `${s.reps} reps` : s.seconds != null ? duration(s.seconds) : "";
      return `${exName(exMap, s.item.exerciseId)}${dose ? `, ${dose}` : ""}${s.item.perSide ? " each side" : ""}`;
    }
    if (s.type === "emom") return `minute ${s.minute} of ${s.totalMinutes}`;
    if (s.type === "amrap") return `as many rounds as possible, ${duration(s.seconds)}`;
    return "rest";
  };
  useEffect(() => {
    if (!step || !member) return;
    if (step.type === "work") {
      const kg = loadKg(step.item.load, member);
      const bell = kg != null ? `. ${step.item.load} bell, ${kgLabel(kg, settings)}` : "";
      say(`${describe(step)}${bell}.${step.round > 1 || step.totalRounds > 1 ? ` Round ${step.round} of ${step.totalRounds}.` : ""}`);
    } else if (step.type === "rest") {
      const nxt = steps.slice(i + 1).find((x) => x.type !== "rest");
      say(`Rest, ${duration(step.seconds)}. Next: ${describe(nxt)}.`);
    } else if (step.type === "emom") {
      say(`Minute ${step.minute} of ${step.totalMinutes}. ${step.block.items.map((it) => `${it.reps ?? ""} ${exName(exMap, it.exerciseId)}`).join(", ")}.`);
    } else if (step.type === "amrap") {
      say(`As many rounds as possible in ${duration(step.seconds)}: ${step.block.items.map((it) => `${it.reps ?? ""} ${exName(exMap, it.exerciseId)}`).join(", ")}.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, steps]);
  useEffect(() => {
    if (!running || paused || !step) return;
    const total = step.type === "rest" ? step.seconds : step.type === "work" ? step.seconds ?? 0 : step.type === "amrap" ? step.seconds : 60;
    if (remaining === 10 && total >= 30) say("10 seconds", true);
    if (remaining === 3) say("3, 2, 1", true);
    if (step.type === "work" && step.seconds && step.seconds >= 300 && remaining === Math.floor(step.seconds / 2)) say("Halfway", true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining]);
  useEffect(() => {
    if (finished && member) say(`Workout complete. Great job, ${member.name}!`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  // The clock.
  useEffect(() => {
    if (!running || paused) return;
    const t = setInterval(() => {
      setRemaining((r) => {
        if (r <= 4 && r > 1) beep(660, 120);
        if (r <= 1) {
          beep(990, 350, 0.3);
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [running, paused]);

  // Auto-advance timed steps when the clock reaches zero.
  useEffect(() => {
    if (!running || remaining > 0 || !step) return;
    if (step.type === "work" && step.seconds != null) logWork(step, null, step.seconds);
    if (step.type === "emom") logEmom(step);
    if (step.type === "amrap") logAmrap(step);
    if (step.type === "rest" && document.hidden) notify("Rest is over", `Next: ${describe(steps.slice(i + 1).find((x) => x.type !== "rest"))}`);
    next();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining, running]);

  const next = () => {
    if (i + 1 >= steps.length) {
      elapsedRef.current = Math.round((Date.now() - startedAt) / 1000);
      setFinished(true);
      setRunning(false);
    } else setI(i + 1);
  };

  const logWork = (s: Extract<Step, { type: "work" }>, r: number | null, sec: number | null) => {
    setSets((x) => [...x, { exerciseId: s.item.exerciseId, blockIndex: s.blockIndex, round: s.round, reps: r, seconds: sec, kg: loadKg(s.item.load, member) }]);
  };
  const logEmom = (s: Extract<Step, { type: "emom" }>) => {
    s.block.items.forEach((it) => setSets((x) => [...x, { exerciseId: it.exerciseId, blockIndex: s.blockIndex, round: s.minute, reps: it.reps, seconds: it.seconds, kg: loadKg(it.load, member) }]));
  };
  const logAmrap = (s: Extract<Step, { type: "amrap" }>) => {
    for (let r = 1; r <= amrapRounds; r++)
      s.block.items.forEach((it) => setSets((x) => [...x, { exerciseId: it.exerciseId, blockIndex: s.blockIndex, round: r, reps: it.reps, seconds: it.seconds, kg: loadKg(it.load, member) }]));
  };

  const doneSet = () => {
    if (step?.type === "work") logWork(step, step.reps != null ? reps : null, step.seconds != null ? (step.seconds - remaining) : null);
    if (step?.type === "amrap") logAmrap(step);
    beep(880, 120);
    next();
  };

  const save = async () => {
    if (!member || !workout) return;
    setSaving(true);
    const ok = await attempt(() => call("logs.save", {
      log: {
        memberId: member.id, workoutId: workout.id, scheduleId, workoutName: workout.name, date: today(),
        durationSec: elapsedRef.current, rpe, notes, sets,
      },
    }), "Workout saved. Great job! 🎉");
    setSaving(false);
    if (ok) navigate("/");
  };

  const leave = () => navigate(scheduleId ? "/" : `/workouts/${workoutId}`);

  const quit = async () => {
    if (i < 0 || finished) return leave();
    const wasPaused = paused;
    setPaused(true);
    const done = sets.length;
    const v = await choose(
      "End this workout?",
      done > 0
        ? `You have finished ${done} ${done === 1 ? "set" : "sets"}. You can save them as a shorter workout, or throw them away.`
        : "You have not finished any sets yet.",
      [
        { label: "Keep going", value: "keep", variant: "default" },
        { label: "Discard", value: "discard", color: "red", variant: "light" },
        ...(done > 0 ? [{ label: "Save what I did", value: "save", color: "teal" }] : []),
      ],
    );
    if (v === "discard") return leave();
    if (v === "save") {
      elapsedRef.current = Math.round((Date.now() - startedAt) / 1000);
      setRunning(false);
      setFinished(true);
      return;
    }
    setPaused(wasPaused);
  };

  if (!workout || !exercises || !member) return <Center className="hgg-runner"><Loader color="orange" /></Center>;

  const progress = steps.length ? Math.max(0, i) / steps.length : 0;
  const nextWork = steps.slice(i + 1).find((s) => s.type !== "rest");
  const nextLabel = nextWork ? (nextWork.type === "work" ? exName(exMap, nextWork.item.exerciseId) : nextWork.type === "emom" ? "EMOM" : "AMRAP") : "Finish";
  const isRest = step?.type === "rest";
  const urgent = running && remaining <= 3 && remaining > 0;

  // ---------- finished ----------
  if (finished) {
    const totalReps = sets.reduce((a, s) => a + (s.reps ?? 0), 0);
    const volume = sets.reduce((a, s) => a + (s.reps ?? 0) * (s.kg ?? 0), 0);
    return (
      <div className="hgg-runner">
        <Center flex={1} p="lg">
          <Stack maw={520} w="100%" align="center" ta="center">
            <Text fz={64}>🏆</Text>
            <Title c="white" fz={40} fw={850}>{i + 1 >= steps.length ? "Workout complete!" : "Nice work!"}</Title>
            <Text c="gray.4" fz="lg">{workout.name} · {member.name}</Text>
            <SimpleGrid cols={3} w="100%" mt="md">
              {[[mmss(elapsedRef.current), "time"], [totalReps, "reps"], [volume ? kgLabel(volume, settings) : "–", "moved"]].map(([v, k]) => (
                <Paper key={k as string} p="md" radius="lg" bg="#1c1917">
                  <Text fz={26} fw={850} c="white">{v}</Text>
                  <Text size="xs" c="gray.5" fw={650}>{k}</Text>
                </Paper>
              ))}
            </SimpleGrid>
            <Text c="gray.4" mt="md" fw={650}>How hard was it?</Text>
            <Group gap={6} justify="center">
              {[...Array(10)].map((_, n) => (
                <ActionIcon key={n} size={40} radius="xl" variant={rpe === n + 1 ? "filled" : "default"} color={n < 4 ? "teal" : n < 7 ? "orange" : "red"}
                  onClick={() => setRpe(n + 1)} style={rpe === n + 1 ? undefined : { background: "#292524", borderColor: "#44403c", color: "white" }}>
                  {n + 1}
                </ActionIcon>
              ))}
            </Group>
            <Textarea w="100%" placeholder="Notes: how did the bell feel? Ready to move up?" value={notes} onChange={(e) => setNotes(e.currentTarget.value)}
              styles={{ input: { background: "#1c1917", borderColor: "#44403c", color: "white" } }} />
            <Button size="xl" radius="xl" fullWidth color="teal" loading={saving} leftSection={<IconCheck />} onClick={save}>Save workout</Button>
            <Button variant="subtle" color="gray" onClick={() => navigate("/")}>Discard</Button>
          </Stack>
        </Center>
      </div>
    );
  }

  return (
    <div className={cls("hgg-runner", isRest && "rest", urgent && "urgent")}>
      <div className="hgg-runner-progress"><div style={{ width: `${progress * 100}%` }} /></div>
      <div className="hgg-runner-top">
        <Group gap="sm">
          <Avatar m={member} />
          <Box>
            <Text fw={800} c="white" lh={1.2}>{workout.name}</Text>
            <Text size="sm" c="gray.5">{i < 0 ? `${steps.length} steps` : step && "block" in step ? step.block.name : "Rest"}</Text>
          </Box>
        </Group>
        <ActionIcon size="xl" radius="xl" variant="filled" color="dark" onClick={quit} aria-label="End workout"><IconX /></ActionIcon>
      </div>

      <div className="hgg-runner-body">
        {i < 0 && (
          <>
            <Text fz={64}>{sportIcon(workout.sport)}</Text>
            <div className="hgg-ex-name">Ready, {member.name}?</div>
            {workout.sport === "cycling" || workout.sport === "pilates"
              ? <div className="hgg-ex-meta">{Math.round(steps.reduce((t, s) => t + (s.type === "rest" ? s.seconds : s.type === "work" ? s.seconds ?? 0 : 0), 0) / 60)} minutes{workout.sport === "cycling" ? " on the bike. Water bottle ready?" : " on the mat."}</div>
              : <div className="hgg-ex-meta">Bells today: light {kgLabel(member.kbLight, settings)} · medium {kgLabel(member.kbMedium, settings)} · heavy {kgLabel(member.kbHeavy, settings)}</div>}
            <Button size="xl" radius="xl" h={84} px={48} fz={26} leftSection={<IconPlayerPlayFilled size={28} />} onClick={() => { beep(880, 150); setI(0); }}>Let's go</Button>
          </>
        )}

        {step?.type === "work" && (() => {
          const ex = exMap.get(step.item.exerciseId);
          const kg = loadKg(step.item.load, member);
          return (
            <>
              <Group gap="xs" justify="center">
                <Badge size="xl" variant="filled" color="dark">{step.block.kind === "ladder" ? "Rung" : step.block.kind === "sets" ? "Set" : "Round"} {step.round} / {step.totalRounds}</Badge>
                {step.item.notes && <Badge size="xl" color="orange" variant="filled">{step.item.notes}</Badge>}
              </Group>
              <div className="hgg-ex-name">{ex?.name ?? step.item.exerciseId}</div>
              {kg != null && <Badge size="xl" h={44} px="lg" radius="xl" color="orange" variant="light" fz={20}>🔔 {kgLabel(kg, settings)}</Badge>}
              {step.seconds != null ? (
                <>
                  <div className="hgg-clock">{mmss(remaining)}</div>
                  {!running ? (
                    <Button size="xl" radius="xl" h={76} px={40} fz={24} leftSection={<IconPlayerPlayFilled />} onClick={() => setRunning(true)}>Start {step.seconds}s</Button>
                  ) : (
                    <Group>
                      <Button size="xl" radius="xl" variant="default" leftSection={paused ? <IconPlayerPlayFilled /> : <IconPlayerPauseFilled />} onClick={() => setPaused(!paused)}>{paused ? "Resume" : "Pause"}</Button>
                      <Button size="xl" radius="xl" color="teal" leftSection={<IconCheck />} onClick={doneSet}>Done</Button>
                    </Group>
                  )}
                </>
              ) : (
                <>
                  <Group gap="xl" justify="center">
                    <ActionIcon size={64} radius="xl" variant="default" onClick={() => setReps(Math.max(0, reps - 1))} aria-label="Fewer reps" style={{ background: "#292524", borderColor: "#44403c", color: "white" }}><IconMinus size={28} /></ActionIcon>
                    <Stack gap={0}><div className="hgg-stepper-v">{reps}</div><Text c="gray.5" fw={650}>reps</Text></Stack>
                    <ActionIcon size={64} radius="xl" variant="default" onClick={() => setReps(reps + 1)} aria-label="More reps" style={{ background: "#292524", borderColor: "#44403c", color: "white" }}><IconPlus size={28} /></ActionIcon>
                  </Group>
                  <Button size="xl" radius="xl" h={84} px={56} fz={26} color="teal" leftSection={<IconCheck size={30} />} onClick={doneSet}>Done set</Button>
                </>
              )}
              {ex?.description && <Text c="gray.5" maw={640} size="sm">{ex.description}</Text>}
            </>
          );
        })()}

        {step?.type === "rest" && (
          <>
            <Text c="green.3" fw={800} fz={22} tt="uppercase" style={{ letterSpacing: "0.1em" }}>{step.label}</Text>
            <div className="hgg-clock">{mmss(remaining)}</div>
            <Group>
              <Button size="lg" radius="xl" variant="default" onClick={() => setRemaining(remaining + 15)}>+15s</Button>
              <Button size="lg" radius="xl" variant="default" leftSection={paused ? <IconPlayerPlayFilled /> : <IconPlayerPauseFilled />} onClick={() => setPaused(!paused)}>{paused ? "Resume" : "Pause"}</Button>
              <Button size="lg" radius="xl" color="teal" leftSection={<IconPlayerSkipForwardFilled />} onClick={next}>Skip</Button>
            </Group>
          </>
        )}

        {step?.type === "emom" && (
          <>
            <Badge size="xl" variant="filled" color="dark">Minute {step.minute} / {step.totalMinutes}</Badge>
            {step.block.items.map((it, k) => (
              <div key={k} className="hgg-ex-name">{it.reps ? `${it.reps} × ` : ""}{exName(exMap, it.exerciseId)}</div>
            ))}
            {loadKg(step.block.items[0]?.load ?? "bodyweight", member) != null && (
              <Badge size="xl" h={44} px="lg" radius="xl" color="orange" variant="light" fz={20}>🔔 {kgLabel(loadKg(step.block.items[0].load, member)!, settings)}</Badge>
            )}
            <div className="hgg-clock">{mmss(remaining)}</div>
            <Text c="gray.4">Do the reps, then rest until the next minute starts.</Text>
            <Button size="lg" radius="xl" variant="default" leftSection={paused ? <IconPlayerPlayFilled /> : <IconPlayerPauseFilled />} onClick={() => setPaused(!paused)}>{paused ? "Resume" : "Pause"}</Button>
          </>
        )}

        {step?.type === "amrap" && (
          <>
            <Badge size="xl" variant="filled" color="dark">AMRAP · {Math.round(step.seconds / 60)} min</Badge>
            <Stack gap={4}>
              {step.block.items.map((it, k) => (
                <Text key={k} fz={{ base: 22, sm: 30 }} fw={800}>{it.reps ? `${it.reps} ` : it.seconds ? `${it.seconds}s ` : ""}{exName(exMap, it.exerciseId)}{it.perSide ? " / side" : ""}</Text>
              ))}
            </Stack>
            <div className="hgg-clock">{mmss(remaining)}</div>
            {!running ? (
              <Button size="xl" radius="xl" h={76} px={40} fz={24} leftSection={<IconPlayerPlayFilled />} onClick={() => setRunning(true)}>Start clock</Button>
            ) : (
              <Group>
                <Button size="xl" radius="xl" h={76} fz={24} leftSection={<IconPlus />} onClick={() => { setAmrapRounds(amrapRounds + 1); beep(880, 100); }}>Round done · {amrapRounds}</Button>
                <Button size="xl" radius="xl" h={76} variant="default" onClick={() => setPaused(!paused)}>{paused ? <IconPlayerPlayFilled /> : <IconPlayerPauseFilled />}</Button>
                <Button size="xl" radius="xl" h={76} color="teal" onClick={doneSet}>Finish</Button>
              </Group>
            )}
          </>
        )}

        {i >= 0 && <Text c="gray.5" fw={600}>Up next: {nextLabel}</Text>}
      </div>
    </div>
  );
}
