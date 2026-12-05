import { useMemo, useState } from "react";
import { Badge, Box, Button, Card, Group, Skeleton, Stack, Text, Title } from "@mantine/core";
import { IconArrowLeft, IconCalendarPlus, IconCopy, IconPencil, IconPlayerPlayFilled, IconTrash } from "@tabler/icons-react";
import { call } from "../api";
import type { Exercise, Workout } from "../types";
import { Avatar, PageHeader, ask, attempt, navigate, useApp, useData } from "../ui";
import { FOCUS_COLOR, KIND_LABEL, blockSummary, focusLabel, itemDose, itemLoad, sportIcon } from "./workoutUtil";
import { ScheduleModal } from "./Train";

export default function WorkoutDetail({ id }: { id: string }) {
  const { member, settings } = useApp();
  const { data: w } = useData<Workout>("workouts.get", { id });
  const { data: ex } = useData<Exercise[]>("exercises.list");
  const workouts = useData<Workout[]>("workouts.list");
  const exMap = useMemo(() => new Map((ex ?? []).map((e) => [e.id, e])), [ex]);
  const [scheduling, setScheduling] = useState(false);

  if (!w) return <Stack><Skeleton h={60} /><Skeleton h={300} /></Stack>;
  const color = FOCUS_COLOR[w.focus] ?? "orange";

  const del = async () => {
    if (!(await ask(`Delete “${w.name}”?`, "This removes the workout from your library.", "Delete"))) return;
    if (await attempt(() => call("workouts.delete", { id: w.id }), "Workout deleted")) navigate("/train");
  };

  return (
    <>
      <Button variant="subtle" color="gray" mb="md" leftSection={<IconArrowLeft size={17} />} onClick={() => navigate("/train")}>Training</Button>
      <PageHeader
        title={w.name}
        sub={w.description}
        right={
          <Group>
            {w.builtin ? (
              <Button variant="default" leftSection={<IconCopy size={16} />} onClick={() => navigate(`/workouts/${w.id}/edit`)}>Customise</Button>
            ) : (
              <>
                <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={del}>Delete</Button>
                <Button variant="default" leftSection={<IconPencil size={16} />} onClick={() => navigate(`/workouts/${w.id}/edit`)}>Edit</Button>
              </>
            )}
            <Button variant="light" leftSection={<IconCalendarPlus size={16} />} onClick={() => setScheduling(true)}>Schedule</Button>
            <Button leftSection={<IconPlayerPlayFilled size={16} />} onClick={() => navigate(`/run/${w.id}`)}>Start now</Button>
          </Group>
        }
      />
      <Group gap={6} mb="lg">
        <Badge size="lg" color={color}>{sportIcon(w.sport)} {focusLabel(w.focus)}</Badge>
        <Badge size="lg" color="gray">{w.level}</Badge>
        <Badge size="lg" color="gray">~{w.estMinutes} min</Badge>
        {w.kidFriendly && <Badge size="lg" color="teal">Family friendly</Badge>}
        {member && <Badge size="lg" variant="outline" color="gray" leftSection={<Avatar m={member} size={18} />}>Weights shown for {member.name}</Badge>}
      </Group>
      <Stack>
        {w.blocks.map((b, bi) => (
          <Card key={bi}>
            <Group justify="space-between" mb="sm" wrap="nowrap">
              <Box>
                <Group gap="xs"><Title order={3}>{b.name}</Title><Badge color={color} variant="filled">{KIND_LABEL[b.kind]}</Badge></Group>
                <Text size="sm" c="dimmed">{blockSummary(b)}</Text>
              </Box>
            </Group>
            {b.notes && <Text size="sm" mb="sm" c="orange.8">💡 {b.notes}</Text>}
            <Stack gap={0}>
              {b.items.map((it, ii) => {
                const e = exMap.get(it.exerciseId);
                const load = itemLoad(it, member, settings);
                return (
                  <Group key={ii} wrap="nowrap" py="sm" style={{ borderTop: ii ? "1px dashed var(--mantine-color-default-border)" : undefined }}>
                    <Text fz={22}>{e?.equipment === "kettlebell" ? "🔔" : "🤸"}</Text>
                    <Box style={{ flex: 1, minWidth: 0 }}>
                      <Text fw={700}>{e?.name ?? it.exerciseId}</Text>
                      <Text size="sm" c="dimmed" lineClamp={1}>{e?.description}</Text>
                    </Box>
                    <Stack gap={2} align="flex-end">
                      <Text fw={750} className="nowrap">{itemDose(it, 1, b.kind)}</Text>
                      {load && <Badge color="orange">{load}</Badge>}
                    </Stack>
                  </Group>
                );
              })}
            </Stack>
          </Card>
        ))}
      </Stack>
      {scheduling && <ScheduleModal workouts={workouts.data ?? [w]} workoutId={w.id} opened onClose={() => setScheduling(false)} />}
    </>
  );
}
