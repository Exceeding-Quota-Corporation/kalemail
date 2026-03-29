import { createStore } from "solid-js/store";
import { log } from "../lib/debug";

export type Pane = "folders" | "list" | "message";
export type View = "mail" | "settings";

interface UiState {
  activePane: Pane;
  paletteOpen: boolean;
  currentView: View;
  /** Folder names currently syncing */
  syncingFolders: string[];
  /** Latest sync status text to display */
  syncText: string;
}

const [state, setState] = createStore<UiState>({
  activePane: "list",
  paletteOpen: false,
  currentView: "mail",
  syncingFolders: [],
  syncText: "",
});

export const uiState = state;

export function setActivePane(pane: Pane) {
  log("ui", `setActivePane: ${pane}`);
  setState("activePane", pane);
}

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
      if (!state.syncingFolders.includes(event.folder)) {
        setState("syncingFolders", [...state.syncingFolders, event.folder]);
      }
      setState("syncText", `Syncing ${event.folder}...`);
      break;
    case "progress":
      setState("syncText", `Fetching ${event.folder}... ${event.fetched}/${event.total}`);
      break;
    case "done": {
      const remaining = state.syncingFolders.filter((f) => f !== event.folder);
      setState("syncingFolders", remaining);
      setState("syncText", remaining.length > 0 ? `Syncing ${remaining[0]}...` : "");
      break;
    }
    case "error": {
      const remaining = state.syncingFolders.filter((f) => f !== event.folder);
      setState("syncingFolders", remaining);
      setState("syncText", remaining.length > 0 ? `Syncing ${remaining[0]}...` : "");
      break;
    }
  }
}

export const isSyncing = () => state.syncingFolders.length > 0;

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
