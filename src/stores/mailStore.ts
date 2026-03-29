import { createStore } from "solid-js/store";
import type { Folder, Envelope, Message } from "../types";
import { commands } from "../lib/commands";

interface MailState {
  folders: Folder[];
  selectedFolderId: number | null;
  envelopes: Envelope[];
  selectedEnvelopeId: number | null;
  currentMessage: Message | null;
  isLoadingEnvelopes: boolean;
  isLoadingMessage: boolean;
}

const [state, setState] = createStore<MailState>({
  folders: [],
  selectedFolderId: null,
  envelopes: [],
  selectedEnvelopeId: null,
  currentMessage: null,
  isLoadingEnvelopes: false,
  isLoadingMessage: false,
});

export const mailState = state;

export async function loadFolders() {
  const folders = await commands.listFolders();
  setState("folders", folders);

  // Auto-select inbox if nothing selected
  if (!state.selectedFolderId && folders.length > 0) {
    const inbox = folders.find((f) => f.special_use === "inbox") ?? folders[0];
    await selectFolder(inbox.id);
  }
}

export async function selectFolder(folderId: number) {
  setState("selectedFolderId", folderId);
  setState("selectedEnvelopeId", null);
  setState("currentMessage", null);
  setState("isLoadingEnvelopes", true);

  try {
    const envelopes = await commands.listMessages(folderId, 0, 50);
    setState("envelopes", envelopes);
  } finally {
    setState("isLoadingEnvelopes", false);
  }
}

export async function selectEnvelope(envelopeId: number) {
  setState("selectedEnvelopeId", envelopeId);
  setState("isLoadingMessage", true);

  try {
    const message = await commands.getMessage(envelopeId);
    setState("currentMessage", message);

    // Mark as read
    const env = state.envelopes.find((e) => e.id === envelopeId);
    if (env && !env.is_read) {
      await commands.markRead(envelopeId, true);
      const idx = state.envelopes.findIndex((e) => e.id === envelopeId);
      if (idx !== -1) {
        setState("envelopes", idx, "is_read", true);
      }
    }
  } finally {
    setState("isLoadingMessage", false);
  }
}

export function clearEnvelopeSelection() {
  setState("selectedEnvelopeId", null);
  setState("currentMessage", null);
}

export async function refreshCurrentFolder() {
  if (state.selectedFolderId !== null) {
    await selectFolder(state.selectedFolderId);
  }
  await loadFolders(); // refresh counts
}
