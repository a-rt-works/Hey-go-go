import { useEffect, useState } from "react";
import { Button, Card, Grid, NumberInput, SimpleGrid, Stack, Switch, TagsInput, Text, TextInput, Textarea } from "@mantine/core";
import { IconArrowLeft, IconDeviceFloppy } from "@tabler/icons-react";
import { call } from "../api";
import type { Ingredient, Recipe } from "../types";
import { PageHeader, attempt, navigate } from "../ui";

const BLANK: Recipe = {
  id: "", title: "", description: "", sourceUrl: "", imageUrl: "", servings: 4, prepMinutes: null, cookMinutes: null,
  ingredients: [], steps: [], tags: [], nutrition: { calories: null, protein: null, carbs: null, fat: null, fiber: null },
  kidFriendly: false, favorite: false, rating: null, notes: "",
};

const ingLine = (i: Ingredient) => i.raw || [i.qty ?? "", i.unit, i.item].filter(Boolean).join(" ") + (i.note ? `, ${i.note}` : "");

export default function RecipeEdit({ id }: { id?: string }) {
  const [r, setR] = useState<Recipe>(BLANK);
  const [ingText, setIngText] = useState("");
  const [stepText, setStepText] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    call<Recipe>("recipes.get", { id }).then((x) => {
      setR(x);
      setIngText(x.ingredients.map(ingLine).join("\n"));
      setStepText(x.steps.join("\n\n"));
    });
  }, [id]);

  const set = <K extends keyof Recipe>(k: K, v: Recipe[K]) => setR((x) => ({ ...x, [k]: v }));
  const setN = (k: keyof Recipe["nutrition"], v: number | string) => setR((x) => ({ ...x, nutrition: { ...x.nutrition, [k]: v === "" ? null : Number(v) } }));
  const num = (v: number | string) => (v === "" ? null : Number(v));

  const save = async () => {
    setBusy(true);
    const saved = await attempt(async () => {
      // Keep existing structured ingredients when a line is unchanged; parse the rest.
      const lines = ingText.split("\n").map((l) => l.trim()).filter(Boolean);
      const parsed = await call<Ingredient[]>("recipes.parseIngredients", { text: lines.join("\n") });
      const ingredients = lines.map((l, i) => r.ingredients.find((x) => ingLine(x) === l) ?? parsed[i]);
      const steps = stepText.split(/\n\s*\n|\n(?=\d+[.)]\s)/).map((s) => s.replace(/^\d+[.)]\s*/, "").trim()).filter(Boolean);
      return call<Recipe>("recipes.save", { recipe: { ...r, ingredients, steps } });
    }, "Recipe saved");
    setBusy(false);
    if (saved) navigate(`/recipes/${saved.id}`);
  };

  return (
    <>
      <Button variant="subtle" color="gray" mb="md" leftSection={<IconArrowLeft size={17} />} onClick={() => history.back()}>Back</Button>
      <PageHeader
        title={id ? "Edit recipe" : "New recipe"}
        right={<Button size="md" loading={busy} disabled={!r.title.trim()} leftSection={<IconDeviceFloppy size={18} />} onClick={save}>Save recipe</Button>}
      />
      <Grid gutter="lg">
        <Grid.Col span={{ base: 12, md: 7 }}>
          <Stack>
            <Card>
              <Stack>
                <TextInput label="Title" size="md" required value={r.title} onChange={(e) => set("title", e.currentTarget.value)} placeholder="Grandma's lasagne" />
                <Textarea label="Description" autosize minRows={2} value={r.description} onChange={(e) => set("description", e.currentTarget.value)} />
                <TextInput label="Photo URL" value={r.imageUrl} onChange={(e) => set("imageUrl", e.currentTarget.value)} placeholder="https://…" />
                <TextInput label="Source link" value={r.sourceUrl} onChange={(e) => set("sourceUrl", e.currentTarget.value)} />
              </Stack>
            </Card>
            <Card>
              <Textarea
                label="Ingredients" description="One per line, e.g. “1 1/2 cups flour, sifted”. Amounts scale and feed the shopping list."
                autosize minRows={8} value={ingText} onChange={(e) => setIngText(e.currentTarget.value)} styles={{ input: { fontFamily: "ui-monospace, Menlo, monospace", fontSize: 13.5 } }}
              />
            </Card>
            <Card>
              <Textarea label="Method" description="Leave a blank line between steps." autosize minRows={8} value={stepText} onChange={(e) => setStepText(e.currentTarget.value)} />
            </Card>
          </Stack>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 5 }}>
          <Stack>
            <Card>
              <Stack>
                <SimpleGrid cols={3}>
                  <NumberInput label="Servings" min={1} value={r.servings} onChange={(v) => set("servings", Number(v) || 1)} />
                  <NumberInput label="Prep min" min={0} value={r.prepMinutes ?? ""} onChange={(v) => set("prepMinutes", num(v))} />
                  <NumberInput label="Cook min" min={0} value={r.cookMinutes ?? ""} onChange={(v) => set("cookMinutes", num(v))} />
                </SimpleGrid>
                <TagsInput label="Tags" placeholder="dinner, chicken, quick…" value={r.tags} onChange={(v) => set("tags", v)} />
                <Switch label="Kid friendly" checked={r.kidFriendly} onChange={(e) => set("kidFriendly", e.currentTarget.checked)} />
                <Switch label="Favourite" checked={r.favorite} onChange={(e) => set("favorite", e.currentTarget.checked)} />
              </Stack>
            </Card>
            <Card>
              <Text fw={700} mb="sm">Nutrition per serving</Text>
              <SimpleGrid cols={{ base: 2, sm: 3 }}>
                <NumberInput label="Calories" value={r.nutrition.calories ?? ""} onChange={(v) => setN("calories", v)} />
                <NumberInput label="Protein g" value={r.nutrition.protein ?? ""} onChange={(v) => setN("protein", v)} />
                <NumberInput label="Carbs g" value={r.nutrition.carbs ?? ""} onChange={(v) => setN("carbs", v)} />
                <NumberInput label="Fat g" value={r.nutrition.fat ?? ""} onChange={(v) => setN("fat", v)} />
                <NumberInput label="Fibre g" value={r.nutrition.fiber ?? ""} onChange={(v) => setN("fiber", v)} />
              </SimpleGrid>
            </Card>
            <Card>
              <Textarea label="Notes" autosize minRows={3} value={r.notes} onChange={(e) => set("notes", e.currentTarget.value)} placeholder="Kids prefer it without chilli…" />
            </Card>
          </Stack>
        </Grid.Col>
      </Grid>
    </>
  );
}
