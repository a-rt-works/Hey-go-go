// Bills and subscriptions: what is due, what it costs in a year, and a record of payments.
import { useState } from "react";
import { ActionIcon, Badge, Box, Button, Card, Group, Modal, NumberInput, Select, SimpleGrid, Stack, Switch, Table, Text, TextInput, Textarea } from "@mantine/core";
import { IconArrowBackUp, IconCheck, IconPlus, IconTrash } from "@tabler/icons-react";
import { call } from "../api";
import type { Bill, BillLog, EveryUnit, Provider } from "../types";
import { Empty, PageHeader, ask, attempt, useApp, useData } from "../ui";
import { fullDate, today } from "../util";
import { DateInput } from "./DateInput";
import { BILL_CATEGORIES, billEmoji, everyLabel, money, tradeEmoji, whenInfo, wholeMoney, yearlyCost } from "./homeUtil";

const blank: Bill = { id: "", name: "", category: "Subscription", amount: null, everyN: 1, everyUnit: "months", nextDue: today(), autopay: false, providerId: null, notes: "" };

function BillEditor({ bill, providers, onClose }: { bill: Bill; providers: Provider[]; onClose: (changed: boolean) => void }) {
  const { settings } = useApp();
  const [x, setX] = useState(bill);
  const repeats = x.everyN > 0;
  const save = async () => {
    if (await attempt(() => call("bills.save", { bill: x }), "Saved")) onClose(true);
  };
  const del = async () => {
    if (!(await ask(`Delete “${bill.name}”?`, "The record of its payments is deleted too.", "Delete"))) return;
    if (await attempt(() => call("bills.delete", { id: bill.id }), "Deleted")) onClose(true);
  };
  return (
    <Modal opened onClose={() => onClose(false)} size="lg" title={<Text fw={800} fz="lg">{bill.id ? "Edit bill" : "Add a bill or subscription"}</Text>}>
      <Stack>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput label="Name" placeholder="Internet" value={x.name} onChange={(e) => setX({ ...x, name: e.currentTarget.value })} data-autofocus />
          <Select label="Kind" allowDeselect={false} value={x.category} onChange={(v) => v && setX({ ...x, category: v })}
            data={Object.entries(BILL_CATEGORIES).map(([c, e]) => ({ value: c, label: `${e} ${c}` }))} />
          <NumberInput label="Amount" prefix={settings.currency} min={0} decimalScale={2} value={x.amount ?? ""} onChange={(v) => setX({ ...x, amount: v === "" ? null : Number(v) })} />
          <DateInput label="Next due date" value={x.nextDue ?? ""} onChange={(v) => setX({ ...x, nextDue: v })} />
        </SimpleGrid>
        <Switch checked={repeats} onChange={(e) => setX({ ...x, everyN: e.currentTarget.checked ? 1 : 0 })} label="This bill repeats" />
        {repeats && (
          <Group align="flex-end">
            <NumberInput label="Every" w={100} min={1} max={99} value={x.everyN} onChange={(v) => setX({ ...x, everyN: Math.max(1, Number(v) || 1) })} />
            <Select w={150} allowDeselect={false} value={x.everyUnit} onChange={(v) => v && setX({ ...x, everyUnit: v as EveryUnit })}
              data={[{ value: "weeks", label: "weeks" }, { value: "months", label: "months" }, { value: "years", label: "years" }]} />
            {!!x.amount && <Text size="sm" c="dimmed" pb={8}>{wholeMoney(yearlyCost(x), settings.currency)} a year</Text>}
          </Group>
        )}
        <Switch checked={x.autopay} onChange={(e) => setX({ ...x, autopay: e.currentTarget.checked })} label="The bank pays this automatically"
          description="The app reminds you on the day only, so you can check the account." />
        {providers.length > 0 && (
          <Select label="Company (optional)" clearable placeholder="Nobody" value={x.providerId} onChange={(v) => setX({ ...x, providerId: v })}
            data={providers.map((p) => ({ value: p.id, label: `${tradeEmoji(p.trade)} ${p.name}` }))} />
        )}
        <Textarea label="Notes" placeholder="Customer number, how to cancel, when the price last changed…" autosize minRows={2} value={x.notes} onChange={(e) => setX({ ...x, notes: e.currentTarget.value })} />
        <Group justify="space-between">
          {bill.id ? <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={del}>Delete</Button> : <span />}
          <Group>
            <Button variant="default" onClick={() => onClose(false)}>Cancel</Button>
            <Button disabled={!x.name.trim()} onClick={save}>Save</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

export default function Bills() {
  const { settings } = useApp();
  const { data, reload } = useData<{ bills: Bill[]; yearly: number; log: BillLog[] }>("bills.list");
  const providers = useData<Provider[]>("providers.list");
  const [editing, setEditing] = useState<Bill | null>(null);
  const bills = data?.bills ?? [];
  const open = bills.filter((b) => b.nextDue);
  const paidOff = bills.filter((b) => !b.nextDue);
  const cur = settings.currency;
  const dueSoon = open.filter((b) => (whenInfo(b.nextDue, 7)?.days ?? 99) <= 7);
  const byCategory = Object.keys(BILL_CATEGORIES).map((c) => ({ c, sum: bills.filter((b) => b.category === c).reduce((n, b) => n + yearlyCost(b), 0) })).filter((x) => x.sum > 0).sort((a, b) => b.sum - a.sum);

  const pay = async (b: Bill) => {
    if (await attempt(() => call("bills.pay", { id: b.id, date: today() }), b.everyN > 0 ? "Paid. The app moved the bill to its next date." : "Paid")) reload();
  };
  const unpay = async (l: BillLog) => {
    if (await attempt(() => call("bills.unpay", { logId: l.id }), "Payment removed")) reload();
  };

  return (
    <>
      <PageHeader title="Bills & subscriptions"
        sub={bills.length ? `${wholeMoney(data?.yearly ?? 0, cur)} a year · ${wholeMoney((data?.yearly ?? 0) / 12, cur)} a month` : "Due dates, amounts and reminders"}
        right={<Button leftSection={<IconPlus size={16} />} onClick={() => setEditing(blank)}>Add bill</Button>} />
      {data && bills.length === 0 ? (
        <Card><Empty emoji="💳" title="No bills yet">Add the rent, the internet and each subscription. The app reminds you three days before a bill is due, and it shows what everything costs in a year.</Empty></Card>
      ) : (
        <Stack gap="lg">
          <SimpleGrid cols={{ base: 1, md: 3 }} spacing="lg">
            <Card className="span-2">
              <Group justify="space-between" mb="sm">
                <Text fw={800}>Coming up</Text>
                {dueSoon.length > 0 && <Badge color="orange">{dueSoon.length} due within a week</Badge>}
              </Group>
              <Stack gap={0}>
                {open.map((b) => {
                  const w = whenInfo(b.nextDue, 7)!;
                  return (
                    <Group key={b.id} wrap="nowrap" py={8} className="hgg-row" style={{ cursor: "pointer" }} onClick={() => setEditing(b)}>
                      <Text fz={24} lh={1} w={30} ta="center">{billEmoji(b.category)}</Text>
                      <Box style={{ flex: 1, minWidth: 0 }}>
                        <Text fw={700} truncate>{b.name}</Text>
                        <Text size="xs" c="dimmed" truncate>{b.everyN > 0 ? everyLabel(b.everyN, b.everyUnit) : "One time"}{b.autopay ? " · paid automatically" : ""}</Text>
                      </Box>
                      <Box ta="right">
                        {b.amount != null && <Text fw={750} className="nowrap">{money(b.amount, cur)}</Text>}
                        <Badge color={w.color} variant="light">{w.label}</Badge>
                      </Box>
                      <ActionIcon variant="light" color="teal" size="lg" aria-label={`Mark ${b.name} as paid`} title="Mark as paid" onClick={(e) => { e.stopPropagation(); pay(b); }}><IconCheck size={18} /></ActionIcon>
                    </Group>
                  );
                })}
                {open.length === 0 && <Text c="dimmed" size="sm">Nothing is due.</Text>}
              </Stack>
            </Card>
            <Card>
              <Text fw={800} mb="sm">Cost in a year</Text>
              <Stack gap={8}>
                {byCategory.map(({ c, sum }) => (
                  <Box key={c}>
                    <Group justify="space-between" gap="xs"><Text size="sm">{billEmoji(c)} {c}</Text><Text size="sm" fw={700}>{wholeMoney(sum, cur)}</Text></Group>
                    <Box h={6} mt={3} style={{ borderRadius: 3, background: "var(--mantine-color-default-border)" }}>
                      <Box h={6} style={{ borderRadius: 3, width: `${Math.max(3, (sum / byCategory[0].sum) * 100)}%`, background: "var(--mantine-color-orange-6)" }} />
                    </Box>
                  </Box>
                ))}
                {byCategory.length === 0 && <Text c="dimmed" size="sm">Add amounts to see the cost in a year.</Text>}
              </Stack>
            </Card>
          </SimpleGrid>
          {(data?.log.length ?? 0) > 0 && (
            <Card>
              <Text fw={800} mb="sm">Payments</Text>
              <Table.ScrollContainer minWidth={420}>
                <Table verticalSpacing={6}>
                  <Table.Tbody>
                    {data!.log.slice(0, 25).map((l) => {
                      const b = bills.find((x) => x.id === l.billId);
                      return (
                        <Table.Tr key={l.id}>
                          <Table.Td w={130} c="dimmed">{fullDate(l.date)}</Table.Td>
                          <Table.Td>{billEmoji(b?.category ?? "")} {b?.name}</Table.Td>
                          <Table.Td ta="right" fw={650}>{l.amount != null ? money(l.amount, cur) : "—"}</Table.Td>
                          <Table.Td w={40}><ActionIcon variant="subtle" color="gray" size="sm" aria-label="Remove this payment" title="Remove this payment" onClick={() => unpay(l)}><IconArrowBackUp size={15} /></ActionIcon></Table.Td>
                        </Table.Tr>
                      );
                    })}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            </Card>
          )}
          {paidOff.length > 0 && (
            <Card>
              <Text fw={800} mb="xs">Paid, with no next date</Text>
              <Group gap="xs">{paidOff.map((b) => <Badge key={b.id} color="gray" size="lg" style={{ cursor: "pointer" }} onClick={() => setEditing(b)}>{billEmoji(b.category)} {b.name}</Badge>)}</Group>
            </Card>
          )}
        </Stack>
      )}
      {editing && <BillEditor key={editing.id || "new"} bill={editing} providers={providers.data ?? []} onClose={(c) => { setEditing(null); if (c) reload(); }} />}
    </>
  );
}
