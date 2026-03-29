import { listen } from "@tauri-apps/api/event";
import type { SyncEvent } from "../stores/uiStore";

export function onNewMail(callback: (folderPath: string) => void) {
  return listen<string>("new-mail", (event) => {
    callback(event.payload);
  });
}

export function onSyncEvent(callback: (event: SyncEvent) => void) {
  return listen<SyncEvent>("sync-event", (event) => {
    callback(event.payload);
  });
}
