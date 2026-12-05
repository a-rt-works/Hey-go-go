import { TextInput } from "@mantine/core";

/** Native date picker: looks right on macOS, iOS and Android without extra dependencies. */
export function DateInput({ label, value, onChange, size }: { label?: string; value: string; onChange: (v: string) => void; size?: "sm" | "md" }) {
  return <TextInput type="date" label={label} size={size} value={value} onChange={(e) => e.currentTarget.value && onChange(e.currentTarget.value)} />;
}
