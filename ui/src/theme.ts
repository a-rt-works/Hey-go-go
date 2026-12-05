import { createTheme, rem } from "@mantine/core";

export const theme = createTheme({
  primaryColor: "orange",
  primaryShade: { light: 6, dark: 5 },
  defaultRadius: "md",
  fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, "Segoe UI", Roboto, sans-serif',
  headings: {
    fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, "Segoe UI", Roboto, sans-serif',
    fontWeight: "800",
  },
  cursorType: "pointer",
  colors: {
    // Warm stone greys instead of cool blue-greys.
    dark: ["#f5f3f0", "#d6d3d1", "#a8a29e", "#78716c", "#57534e", "#3a3633", "#262321", "#1c1a17", "#12100e", "#0c0a09"],
  },
  components: {
    Card: { defaultProps: { withBorder: true, shadow: "sm", radius: "lg", padding: "lg" } },
    Paper: { defaultProps: { radius: "lg" } },
    Button: { defaultProps: { radius: "md" }, styles: { root: { fontWeight: 650 } } },
    Modal: { defaultProps: { radius: "xl", centered: true, overlayProps: { blur: 3, backgroundOpacity: 0.45 } } },
    Badge: { defaultProps: { radius: "xl", variant: "light" } },
    TextInput: { defaultProps: { radius: "md" } },
    NumberInput: { defaultProps: { radius: "md" } },
    Select: { defaultProps: { radius: "md" } },
    SegmentedControl: { defaultProps: { radius: "md" } },
  },
  other: { sidebar: rem(244) },
});
