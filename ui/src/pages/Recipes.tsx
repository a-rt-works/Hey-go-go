import { useMemo, useState } from "react";
import { ActionIcon, Alert, Badge, Box, Button, Card, Chip, Group, Modal, SegmentedControl, SimpleGrid, Skeleton, Stack, Text, TextInput, Textarea } from "@mantine/core";
import { IconClock, IconHeart, IconHeartFilled, IconLink, IconPlus, IconSearch, IconSparkles } from "@tabler/icons-react";
import { call } from "../api";
import type { Recipe } from "../types";
import { Empty, PageHeader, navigate, toast, useApp, useData } from "../ui";

export function recipeEmoji(r: Pick<Recipe, "tags" | "title">) {
  const s = `${r.tags.join(" ")} ${r.title}`.toLowerCase();
  if (s.includes("smoothie")) return "🥤";
  if (s.includes("pancake")) return "🥞";
  if (s.includes("breakfast") || s.includes("oat")) return "🥣";
  if (s.includes("pizza")) return "🍕";
  if (s.includes("pasta") || s.includes("spaghetti")) return "🍝";
  if (s.includes("curry")) return "🍛";
  if (s.includes("salmon") || s.includes("fish")) return "🐟";
  if (s.includes("taco") || s.includes("mexican")) return "🌮";
  if (s.includes("chili")) return "🌶️";
  if (s.includes("chicken")) return "🍗";
  if (s.includes("snack") || s.includes("bites")) return "🍪";
  if (s.includes("salad") || s.includes("lunch")) return "🥗";
  return "🍲";
}

export function RecipeCard({ r, onFav, onClick }: { r: Recipe; onFav?: () => void; onClick?: () => void }) {
  const mins = (r.prepMinutes ?? 0) + (r.cookMinutes ?? 0);
  return (
    <Card padding={0} className="hgg-hover" onClick={onClick ?? (() => navigate(`/recipes/${r.id}`))}>
      <div className={r.imageUrl ? "hgg-recipe-img" : "hgg-recipe-img noimg"} style={r.imageUrl ? { backgroundImage: `url("${r.imageUrl}")` } : undefined}>
        {!r.imageUrl && recipeEmoji(r)}
      </div>
      {onFav && (
        <ActionIcon
          pos="absolute" top={10} right={10} radius="xl" size="lg" variant="white" color={r.favorite ? "red" : "gray"}
          onClick={(e) => { e.stopPropagation(); onFav(); }} aria-label="Favourite"
        >
          {r.favorite ? <IconHeartFilled size={18} /> : <IconHeart size={18} />}
        </ActionIcon>
      )}
      <Stack gap={8} p="md">
        <Text fw={750} lh={1.25} lineClamp={2}>{r.title}</Text>
        <Group gap={6}>
          {mins > 0 && <Badge color="gray" leftSection={<IconClock size={12} />}>{mins} min</Badge>}
          {r.nutrition.calories != null && <Badge color="orange">{Math.round(r.nutrition.calories)} kcal</Badge>}
          {r.nutrition.protein != null && <Badge color="red">{Math.round(r.nutrition.protein)}g protein</Badge>}
          {r.kidFriendly && <Badge color="teal">Kid friendly</Badge>}
        </Group>
      </Stack>
    </Card>
  );
}

export function ImportModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { settings } = useApp();
  const [mode, setMode] = useState<"link" | "text">("link");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const go = async () => {
    setBusy(true);
    try {
      const res = await call<{ recipe: Recipe; method: string; warnings: string[] }>(
        mode === "link" ? "recipes.import" : "recipes.importText",
        mode === "link" ? { url } : { text },
      );
      toast(`Imported “${res.recipe.title}” · ${res.method}`);
      res.warnings.forEach((w) => toast(w, true));
      onClose();
      setUrl("");
      setText("");
      navigate(`/recipes/${res.recipe.id}`);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={800} fz="lg">Import a recipe</Text>} size="lg">
      <Stack>
        <SegmentedControl fullWidth value={mode} onChange={(v) => setMode(v as "link" | "text")}
          data={[{ value: "link", label: "From a link" }, { value: "text", label: "Paste text" }]} />
        {mode === "link" ? (
          <TextInput
            size="md" autoFocus leftSection={<IconLink size={18} />} placeholder="https://www.example.com/best-chili-recipe"
            value={url} onChange={(e) => setUrl(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && url && go()}
          />
        ) : (
          <Textarea autosize minRows={8} maxRows={16} autoFocus placeholder="Paste the ingredients and method from anywhere: a message, a PDF, a photo caption…"
            value={text} onChange={(e) => setText(e.currentTarget.value)} />
        )}
        <Alert variant="light" color={settings.hasAi ? "orange" : "gray"} icon={<IconSparkles size={18} />}>
          {settings.hasAi
            ? `${settings.aiProvider === "claudeCode" ? "Claude Code" : "Claude"} reads the page, cleans up the recipe and estimates nutrition per serving.${settings.aiProvider === "claudeCode" ? " This can take up to a minute." : ""}`
            : mode === "link"
              ? "Most recipe sites work without AI. Set up AI recipe import in Settings so Claude can read any page and estimate nutrition."
              : "Pasting text needs Claude. Set up AI recipe import in Settings first."}
        </Alert>
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={mode === "link" ? !url.trim() : !text.trim() || !settings.hasAi} onClick={go} leftSection={<IconSparkles size={16} />}>
            Import
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

export default function Recipes() {
  const { data, reload } = useData<Recipe[]>("recipes.list");
  const [q, setQ] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [filter, setFilter] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);

  const tags = useMemo(() => {
    const count = new Map<string, number>();
    (data ?? []).forEach((r) => r.tags.forEach((t) => t !== "nutrition-estimated" && count.set(t, (count.get(t) ?? 0) + 1)));
    return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([t]) => t);
  }, [data]);

  const list = (data ?? []).filter((r) => {
    const s = q.toLowerCase();
    if (s && !(r.title.toLowerCase().includes(s) || r.ingredients.some((i) => i.item.toLowerCase().includes(s)) || r.tags.some((t) => t.includes(s)))) return false;
    if (tag && !r.tags.includes(tag)) return false;
    if (filter.includes("fav") && !r.favorite) return false;
    if (filter.includes("kid") && !r.kidFriendly) return false;
    if (filter.includes("quick") && (r.prepMinutes ?? 0) + (r.cookMinutes ?? 0) > 30) return false;
    if (filter.includes("protein") && (r.nutrition.protein ?? 0) < 30) return false;
    return true;
  });

  const toggleFav = async (r: Recipe) => {
    await call("recipes.save", { recipe: { ...r, favorite: !r.favorite } });
    reload();
  };

  return (
    <>
      <PageHeader
        title="Recipes"
        sub={data ? `${data.length} family recipes` : " "}
        right={
          <Group>
            <Button variant="default" leftSection={<IconPlus size={17} />} onClick={() => navigate("/recipes/new")}>New</Button>
            <Button leftSection={<IconSparkles size={17} />} onClick={() => setImporting(true)}>Import from link</Button>
          </Group>
        }
      />
      <Stack gap="sm" mb="lg">
        <TextInput size="md" radius="xl" leftSection={<IconSearch size={18} />} placeholder="Search recipes, ingredients or tags" value={q} onChange={(e) => setQ(e.currentTarget.value)} />
        <Group gap={6}>
          <Chip.Group multiple value={filter} onChange={setFilter}>
            <Chip value="fav" variant="light" color="red">♥ Favourites</Chip>
            <Chip value="kid" variant="light" color="teal">Kid friendly</Chip>
            <Chip value="quick" variant="light">Under 30 min</Chip>
            <Chip value="protein" variant="light" color="red">High protein</Chip>
          </Chip.Group>
          <Box w={1} h={22} bg="var(--mantine-color-default-border)" mx={4} />
          {tags.map((t) => (
            <Chip key={t} size="xs" variant="outline" checked={tag === t} onChange={() => setTag(tag === t ? null : t)}>{t}</Chip>
          ))}
        </Group>
      </Stack>

      {!data ? (
        <SimpleGrid cols={{ base: 1, xs: 2, md: 3, lg: 4 }}>{[...Array(8)].map((_, i) => <Skeleton key={i} h={240} radius="lg" />)}</SimpleGrid>
      ) : list.length === 0 ? (
        <Card><Empty emoji="🔍" title="No recipes match">Try another search, or import one from a link.</Empty></Card>
      ) : (
        <SimpleGrid cols={{ base: 1, xs: 2, md: 3, lg: 4 }} spacing="lg">
          {list.map((r) => <RecipeCard key={r.id} r={r} onFav={() => toggleFav(r)} />)}
        </SimpleGrid>
      )}
      <ImportModal opened={importing} onClose={() => setImporting(false)} />
    </>
  );
}
