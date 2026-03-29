import { createStore } from "solid-js/store";
import { log } from "../lib/debug";

export type Pane = "folders" | "list" | "message";
export type View = "mail" | "settings";

interface UiState {
  activePane: Pane;
  syncStatus: string;
  paletteOpen: boolean;
  currentView: View;
}

const [state, setState] = createStore<UiState>({
  activePane: "list",
  syncStatus: "idle",
  paletteOpen: false,
  currentView: "mail",
});

export const uiState = state;

export function setActivePane(pane: Pane) {
  log("ui", `setActivePane: ${pane}`);
  setState("activePane", pane);
}

export function setSyncStatus(status: string) {
  log("ui", `setSyncStatus: ${status}`);
  setState("syncStatus", status);
}

export function openPalette() {
  log("ui", "openPalette");
  setState("paletteOpen", true);
}

export function closePalette() {
  log("ui", "closePalette");
  setState("paletteOpen", false);
}

export function setView(view: View) {
  log("ui", `setView: ${view}`);
  setState("currentView", view);
}
