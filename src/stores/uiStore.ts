import { createSignal } from "solid-js";
import { createStore } from "solid-js/store";
import { log } from "../lib/debug";

export type Pane = "folders" | "list" | "message";
export type View = "mail" | "settings";

interface UiState {
  activePane: Pane;
  paletteOpen: boolean;
  searchOpen: boolean;
  currentView: View;
}

const [state, setState] = createStore<UiState>({
  activePane: "list",
  paletteOpen: false,
  searchOpen: false,
  currentView: "mail",
});

export const uiState = state;

// Flash message (e.g. "Message sent")
const [flashText, setFlashTextSignal] = createSignal("");
const [flashType, setFlashType] = createSignal<"success" | "error" | "sending">("success");
let flashTimer: ReturnType<typeof setTimeout> | null = null;

export const getFlashText = flashText;
export const getFlashType = flashType;

export function showFlash(text: string, type: "success" | "error" | "sending" = "success", durationMs = 5000) {
  if (flashTimer) clearTimeout(flashTimer);
  flashTimer = null;
  setFlashTextSignal(text);
  setFlashType(type);
  if (durationMs > 0) {
    flashTimer = setTimeout(() => {
      setFlashTextSignal("");
      flashTimer = null;
    }, durationMs);
  }
}

export function clearFlash() {
  if (flashTimer) { clearTimeout(flashTimer); flashTimer = null; }
  setFlashTextSignal("");
}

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
  clearFlash();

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
  setState("searchOpen", false);
}

export function closePalette() {
  log("ui", "closePalette");
  setState("paletteOpen", false);
}

export function openSearch() {
  log("ui", "openSearch");
  setState("searchOpen", true);
  setState("paletteOpen", false);
}

export function closeSearch() {
  log("ui", "closeSearch");
  setState("searchOpen", false);
}

export function setView(view: View) {
  log("ui", `setView: ${view}`);
  setState("currentView", view);
}
