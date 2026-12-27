import { AppShell, Box, Group, NavLink, ScrollArea, Stack, Text, UnstyledButton } from "@mantine/core";
import {
  IconBarbell, IconBolt, IconCar, IconCreditCard, IconUsersGroup, IconCalendarEvent, IconCalendarMonth, IconChartLine, IconChefHat, IconDots, IconFolder, IconHome, IconReceipt, IconSettings,
  IconShoppingCart, IconStar, IconTool, IconToolsKitchen2,
} from "@tabler/icons-react";
import { useMediaQuery } from "@mantine/hooks";
import { AppProvider, ConfirmHost, DragStrip, MemberSwitcher, PinHost, useApp, useRoute } from "./ui";
import Onboarding from "./pages/Onboarding";
import Today from "./pages/Today";
import Recipes from "./pages/Recipes";
import RecipeDetail from "./pages/RecipeDetail";
import RecipeEdit from "./pages/RecipeEdit";
import MealPlan from "./pages/MealPlan";
import Shopping from "./pages/Shopping";
import FoodLog from "./pages/FoodLog";
import Train from "./pages/Train";
import WorkoutDetail from "./pages/WorkoutDetail";
import WorkoutEdit from "./pages/WorkoutEdit";
import Runner from "./pages/Runner";
import Progress from "./pages/Progress";
import SettingsPage from "./pages/Settings";
import Chores from "./pages/Chores";
import Maintenance from "./pages/Maintenance";
import Appliances from "./pages/Appliances";
import Calendar from "./pages/Calendar";
import Energy from "./pages/Energy";
import Papers from "./pages/Papers";
import Family from "./pages/Family";
import Bills from "./pages/Bills";
import Cars from "./pages/Cars";
import { PairRoute } from "./pages/Pairing";
import More, { type NavItem } from "./pages/More";

const NAV: NavItem[] = [
  { path: "", label: "Today", icon: IconHome, section: null },
  { path: "calendar", label: "Calendar", icon: IconCalendarMonth, section: null },
  { path: "recipes", label: "Recipes", icon: IconChefHat, section: "Food" },
  { path: "plan", label: "Meal plan", icon: IconCalendarEvent, section: "Food" },
  { path: "shopping", label: "Shopping & pantry", icon: IconShoppingCart, section: "Food" },
  { path: "food", label: "Food log", icon: IconToolsKitchen2, section: "Food" },
  { path: "train", label: "Training", icon: IconBarbell, section: "Fitness" },
  { path: "progress", label: "Progress", icon: IconChartLine, section: "Fitness" },
  { path: "family", label: "To-dos & dates", icon: IconUsersGroup, section: "Family" },
  { path: "chores", label: "Chores & rewards", icon: IconStar, section: "Family" },
  { path: "bills", label: "Bills", icon: IconCreditCard, section: "Home" },
  { path: "home", label: "Maintenance", icon: IconTool, section: "Home" },
  { path: "appliances", label: "Appliances", icon: IconReceipt, section: "Home" },
  { path: "energy", label: "Energy & utilities", icon: IconBolt, section: "Home" },
  { path: "papers", label: "Papers", icon: IconFolder, section: "Home" },
  { path: "cars", label: "Cars & pets", icon: IconCar, section: "Home" },
  { path: "settings", label: "Settings", icon: IconSettings, section: "Household" },
];
// The phone tab bar. "More" lists every other screen.
const MORE: NavItem = { path: "more", label: "More", icon: IconDots, section: null };
const TABS = ["", "recipes", "plan", "train", "more"];

function Page() {
  const [head, ...rest] = useRoute();
  switch (head) {
    case undefined: return <Today />;
    case "recipes":
      if (rest[0] === "new") return <RecipeEdit />;
      if (rest[1] === "edit") return <RecipeEdit id={rest[0]} />;
      return rest[0] ? <RecipeDetail id={rest[0]} /> : <Recipes />;
    case "plan": return <MealPlan />;
    case "shopping": return <Shopping />;
    case "food": return <FoodLog />;
    case "train": return <Train />;
    case "workouts":
      if (rest[0] === "new") return <WorkoutEdit />;
      if (rest[1] === "edit") return <WorkoutEdit id={rest[0]} />;
      return <WorkoutDetail id={rest[0]} />;
    case "progress": return <Progress />;
    case "chores": return <Chores />;
    case "home": return <Maintenance />;
    case "appliances": return <Appliances />;
    case "calendar": return <Calendar />;
    case "energy": return <Energy />;
    case "papers": return <Papers />;
    case "family": return <Family />;
    case "bills": return <Bills />;
    case "cars": return <Cars />;
    case "more": return <More items={NAV.filter((n) => !TABS.includes(n.path))} />;
    case "settings": return <SettingsPage />;
    default: return <Today />;
  }
}

function Shell() {
  const route = useRoute();
  const { members } = useApp();
  const head = route[0] ?? "";
  const mobile = useMediaQuery("(max-width: 48em)") ?? false;

  if (head === "pair") return <PairRoute code={route[1]} />;
  if (members.length === 0) return <Onboarding />;
  if (head === "run") return <Runner workoutId={route[1]} />;

  const activeNav = head === "workouts" ? "train" : head;
  let lastSection: string | null = null;

  return (
    <AppShell
      navbar={{ width: 244, breakpoint: "sm", collapsed: { mobile: true } }}
      footer={{ height: 64, collapsed: !mobile }}
      padding={0}
    >
      <AppShell.Navbar p="sm">
        <a href="#/">
          <Group gap={10} px="xs" pt={28} pb="md">
            <img src="/icon.svg" alt="" width={32} height={32} style={{ borderRadius: 9 }} />
            <Text fw={850} fz={19} style={{ letterSpacing: "-0.03em" }}>Our Homes</Text>
          </Group>
        </a>
        <AppShell.Section grow component={ScrollArea}>
          {NAV.map((n) => {
            const showSection = n.section && n.section !== lastSection;
            lastSection = n.section;
            return (
              <Box key={n.path}>
                {showSection && (
                  <Text tt="uppercase" fz={11} fw={700} c="dimmed" px="sm" pt="md" pb={4} style={{ letterSpacing: "0.08em" }}>{n.section}</Text>
                )}
                <NavLink
                  href={`#/${n.path}`}
                  label={n.label}
                  leftSection={<n.icon size={19} stroke={1.8} />}
                  active={activeNav === n.path}
                  variant="light"
                  style={{ borderRadius: 10, fontWeight: 600 }}
                />
              </Box>
            );
          })}
        </AppShell.Section>
        <AppShell.Section>
          <Text tt="uppercase" fz={11} fw={700} c="dimmed" px={4} pb={6} style={{ letterSpacing: "0.08em" }}>Who's using the app?</Text>
          <MemberSwitcher compact />
        </AppShell.Section>
      </AppShell.Navbar>

      <AppShell.Main>
        <Box maw={1200} mx="auto" px={{ base: "md", sm: "xl" }} pt={{ base: "md", sm: 32 }} pb={{ base: 100, sm: 64 }}>
          <Page />
        </Box>
      </AppShell.Main>

      <AppShell.Footer withBorder style={{ backdropFilter: "blur(16px)" }}>
        <Group grow h={64} gap={0}>
          {TABS.map((p) => {
            const n = NAV.find((x) => x.path === p) ?? MORE;
            const on = p === "more" ? !TABS.includes(activeNav) || activeNav === "more" : activeNav === p;
            return (
              <UnstyledButton key={p} component="a" href={`#/${p}`}>
                <Stack gap={2} align="center" c={on ? "orange" : "dimmed"}>
                  <n.icon size={23} stroke={on ? 2.2 : 1.7} />
                  <Text fz={10.5} fw={650}>{n.label.split(" ")[0]}</Text>
                </Stack>
              </UnstyledButton>
            );
          })}
        </Group>
      </AppShell.Footer>
    </AppShell>
  );
}

export default function App() {
  return (
    <AppProvider>
      <DragStrip />
      <Shell />
      <ConfirmHost />
      <PinHost />
    </AppProvider>
  );
}
