import { listen } from "@tauri-apps/api/event";

export function onNewMail(callback: (folderPath: string) => void) {
  return listen<string>("new-mail", (event) => {
    callback(event.payload);
  });
}

export function onSyncStatus(callback: (status: string) => void) {
  return listen<string>("sync-status", (event) => {
    callback(event.payload);
  });
}
