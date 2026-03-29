import { createSignal } from "solid-js";
import { createStore } from "solid-js/store";
import { log } from "../lib/debug";

export type Pane = "folders" | "list" | "message";
export type View = "mail" | "settings";

interface UiState {
  activePane: Pane;
  paletteOpen: boolean;
  currentView: View;
}

const [state, setState] = createStore<UiState>({
  activePane: "list",
  paletteOpen: false,
  currentView: "mail",
});

export const uiState = state;

// Sync state uses signals for reliable reactivity
const [syncText, setSyncTextSignal] = createSignal("");
const [activeSyncCount, setActiveSyncCount] = createSignal(0);

export const getSyncText = syncText;
export const isSyncing = () => activeSyncCount() > 0;

export interface SyncEvent {
  type: "start" | "progress" | "done" | "error";
  folder: string;
  fetched?: number;
  total?: number;
  count?: number;
  message?: string;
}

export function handleSyncEvent(event: SyncEvent) {
  log("ui", `syncEvent: ${event.type} ${event.folder}`, event);

  switch (event.type) {
    case "start":
      setActiveSyncCount((n) => n + 1);
      setSyncTextSignal(`Syncing ${event.folder}...`);
      break;
    case "progress":
      setSyncTextSignal(`Fetching ${event.folder}... ${event.fetched}/${event.total}`);
      break;
    case "done":
      setActiveSyncCount((n) => Math.max(0, n - 1));
      if (activeSyncCount() <= 0) {
        setSyncTextSignal("");
      }
      break;
    case "error":
      setActiveSyncCount((n) => Math.max(0, n - 1));
      if (activeSyncCount() <= 0) {
        setSyncTextSignal("");
      }
      break;
  }
}

export function setActivePane(pane: Pane) {
  log("ui", `setActivePane: ${pane}`);
  setState("activePane", pane);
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
