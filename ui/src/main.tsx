import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MantineProvider } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import "@mantine/charts/styles.css";
import "./styles.css";
import { theme } from "./theme";
import App from "./App";
import { isTauri, setServerPassword } from "./api";
import { readPairing } from "./pages/Pairing";

// A phone that opens the pairing link of the server it is already on only needs the password stored.
const pair = readPairing(location.hash.match(/^#\/pair\/(.+)$/)?.[1] ?? "");
if (pair && !isTauri() && pair.u === location.origin) {
  setServerPassword(pair.p, "");
  location.hash = "#/";
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="auto">
      <Notifications position="bottom-center" />
      <App />
    </MantineProvider>
  </StrictMode>,
);
