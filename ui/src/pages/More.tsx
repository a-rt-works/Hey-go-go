import { Card, Group, SimpleGrid, Text, ThemeIcon } from "@mantine/core";
import type { ComponentType } from "react";
import { MemberSwitcher, PageHeader } from "../ui";

export interface NavItem { path: string; label: string; icon: ComponentType<{ size?: number; stroke?: number }>; section: string | null }

/** Phone only: every screen that has no place in the tab bar. */
export default function More({ items }: { items: NavItem[] }) {
  return (
    <>
      <PageHeader title="More" right={<MemberSwitcher />} />
      <SimpleGrid cols={2} spacing="md">
        {items.map((n) => (
          <Card key={n.path} component="a" href={`#/${n.path}`} padding="md">
            <Group wrap="nowrap" gap="sm">
              <ThemeIcon variant="light" size={40} radius="md"><n.icon size={22} stroke={1.8} /></ThemeIcon>
              <Text fw={700} lh={1.2}>{n.label}</Text>
            </Group>
          </Card>
        ))}
      </SimpleGrid>
    </>
  );
}
