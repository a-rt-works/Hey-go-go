import { AreaChart, BarChart, LineChart } from "@mantine/charts";
import { Badge, Box, Card, Group, SimpleGrid, Stack, Text } from "@mantine/core";
import type { Summary } from "../types";
import { Empty, MemberSwitcher, PageHeader, useApp, useData } from "../ui";
import { fromKg, mmss, parseDate, relDay } from "../util";

export default function Progress() {
  const { member, settings } = useApp();
  const { data: s } = useData<Summary>("stats.summary", { memberId: member?.id }, [member?.id]);
  if (!member) return null;

  const tiles = [
    ["🔥", s?.streakWeeks ?? 0, "week streak"],
    ["🏋️", s?.workouts30d ?? 0, "workouts · 30 days"],
    ["🔔", s?.swings30d ?? 0, "swings · 30 days"],
    ["✅", `${s?.adherence30d ?? 0}%`, "plan completed"],
  ];
  const weekly = (s?.weekly ?? []).map((w) => ({ week: parseDate(w.week).toLocaleDateString(undefined, { day: "numeric", month: "short" }), Workouts: w.workouts, Minutes: w.minutes }));
  const nutrition = (s?.nutrition ?? []).map((n) => ({ day: parseDate(n.date).toLocaleDateString(undefined, { weekday: "short" }), Calories: n.calories, Protein: n.protein }));
  const weights = (s?.weights ?? []).map((w) => ({ date: parseDate(w.date).toLocaleDateString(undefined, { day: "numeric", month: "short" }), Weight: fromKg(w.weightKg, settings) }));

  return (
    <>
      <PageHeader title="Progress" sub={`${member.name}'s training and nutrition`} right={<MemberSwitcher />} />
      <SimpleGrid cols={{ base: 2, md: 4 }} spacing="lg" mb="lg">
        {tiles.map(([e, v, k]) => (
          <Card key={k as string}>
            <Text fz={24}>{e}</Text>
            <Text fz={32} fw={850} lh={1.1} style={{ letterSpacing: "-0.03em" }}>{v}</Text>
            <Text size="sm" c="dimmed" fw={600}>{k}</Text>
          </Card>
        ))}
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
        <Card>
          <Text fw={800} mb="md">Workouts per week</Text>
          <BarChart h={220} data={weekly} dataKey="week" series={[{ name: "Workouts", color: "orange.6" }]} barProps={{ radius: 6 }} withTooltip tickLine="none" gridAxis="y" />
        </Card>
        <Card>
          <Text fw={800} mb="md">Calories & protein · last 7 days</Text>
          <AreaChart h={220} data={nutrition} dataKey="day" curveType="monotone" withLegend
            series={[{ name: "Calories", color: "orange.5" }, { name: "Protein", color: "red.6", yAxisId: "right" }]} withRightYAxis
            referenceLines={[{ y: member.targets.calories, label: "Target", color: "gray.5" }]} tickLine="none" gridAxis="y" />
        </Card>
        <Card>
          <Text fw={800} mb="md">Body weight</Text>
          {weights.length < 2 ? (
            <Empty emoji="⚖️" title="Log a couple of weigh-ins">Add your weight on the Food log page to see the trend.</Empty>
          ) : (
            <LineChart h={220} data={weights} dataKey="date" series={[{ name: "Weight", color: "blue.6" }]} curveType="monotone" yAxisProps={{ domain: ["dataMin - 1", "dataMax + 1"] }} unit={settings.units === "imperial" ? " lb" : " kg"} tickLine="none" gridAxis="y" />
          )}
        </Card>
        <Card>
          <Text fw={800} mb="sm">Recent workouts</Text>
          {(s?.recentLogs ?? []).length === 0 ? (
            <Empty emoji="🏁" title="No workouts logged yet">Finish a workout in the runner and it shows up here.</Empty>
          ) : (
            <Stack gap={0}>
              {s!.recentLogs.map((l) => (
                <Group key={l.id} py="xs" wrap="nowrap" style={{ borderBottom: "1px dashed var(--mantine-color-default-border)" }}>
                  <Box style={{ flex: 1, minWidth: 0 }}>
                    <Text fw={700} truncate>{l.workoutName}</Text>
                    <Text size="xs" c="dimmed">{relDay(l.date)} · {mmss(l.durationSec)} · {l.sets.length} sets</Text>
                  </Box>
                  {l.rpe != null && <Badge color={l.rpe < 5 ? "teal" : l.rpe < 8 ? "orange" : "red"}>RPE {l.rpe}</Badge>}
                </Group>
              ))}
            </Stack>
          )}
        </Card>
      </SimpleGrid>
    </>
  );
}
