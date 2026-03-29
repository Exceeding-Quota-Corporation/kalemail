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
    const cached = await commands.listMessages(folderId, 0, 50);
    setState("envelopes", cached);

    // Sync in background — sync events drive the status indicator
    commands.syncFolder(folderId).then(async () => {
      const fresh = await commands.listMessages(folderId, 0, 50);
      if (state.selectedFolderId === folderId) {
        setState("envelopes", fresh);
      }
    });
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

export async function archiveSelected() {
  const envelopeId = state.selectedEnvelopeId;
  if (envelopeId === null) return;

  const idx = state.envelopes.findIndex((e) => e.id === envelopeId);
  const nextIdx = idx < state.envelopes.length - 1 ? idx + 1 : idx - 1;
  const nextId = nextIdx >= 0 ? state.envelopes[nextIdx]?.id ?? null : null;

  setState("envelopes", (prev) => prev.filter((e) => e.id !== envelopeId));
  setState("selectedEnvelopeId", nextId);
  setState("currentMessage", null);

  await commands.archiveMessage(envelopeId);
  await loadFolders();
}

export function clearEnvelopeSelection() {
  setState("selectedEnvelopeId", null);
  setState("currentMessage", null);
}

export async function refreshCurrentFolder() {
  if (state.selectedFolderId !== null) {
    await commands.syncFolder(state.selectedFolderId);
    await selectFolder(state.selectedFolderId);
  }
  await loadFolders();
}
