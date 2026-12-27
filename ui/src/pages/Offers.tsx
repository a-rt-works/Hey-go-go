// Sponsored suggestions from vendors. The device matches one public list against its own appliances.
// Nothing about the household leaves the device. A tap reports the offer's id only.
import { useEffect } from "react";
import { Anchor, Badge, Box, Group, Text } from "@mantine/core";
import { IconExternalLink } from "@tabler/icons-react";
import { call } from "../api";
import type { MatchedOffers, Offer } from "../types";
import { useApp, useData } from "../ui";

const DAY = 24 * 3600 * 1000;

/** The offers that fit this household. The list refreshes once a day, and only when an address is set. */
export function useOffers(): MatchedOffers | null {
  const { settings } = useApp();
  const { data, reload } = useData<MatchedOffers>("offers.matched");
  const stale = !!data && settings.offers?.enabled && !!settings.offers.url && (!data.fetchedAt || Date.now() - new Date(data.fetchedAt).getTime() > DAY);
  useEffect(() => {
    if (stale) call("offers.refresh").then(reload).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stale]);
  return data;
}

export function OfferLine({ offer }: { offer: Offer }) {
  return (
    <Box py={6} px="sm" style={{ borderRadius: 10, background: "var(--mantine-color-default-hover)" }}>
      <Group gap={8} wrap="nowrap" align="flex-start">
        <Badge color="gray" variant="outline" size="sm" style={{ flexShrink: 0, marginTop: 2 }}>Ad</Badge>
        <Box style={{ flex: 1, minWidth: 0 }}>
          <Anchor href={offer.url} target="_blank" rel="noreferrer sponsored" fw={700} size="sm" onClick={(e) => { e.stopPropagation(); call("offers.tap", { id: offer.id }).catch(() => {}); }}>
            {offer.title} <IconExternalLink size={12} />
          </Anchor>
          <Text size="xs" c="dimmed">{offer.vendor}{offer.text ? ` · ${offer.text}` : ""}</Text>
        </Box>
      </Group>
    </Box>
  );
}
