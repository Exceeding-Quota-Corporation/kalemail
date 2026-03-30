import { createStore } from "solid-js/store";
import type { Folder, Envelope, Message } from "../types";
import { commands } from "../lib/commands";
import { composeState, saveDraftAndClose } from "./composeStore";

const primaryOrder: Record<string, number> = { inbox: 0, drafts: 1, sent: 2, starred: 3 };
const dangerSet = new Set(["spam", "trash"]);

function isPrimary(f: Folder) { return f.special_use !== null && f.special_use in primaryOrder; }
function isDanger(f: Folder) { return dangerSet.has(f.special_use ?? ""); }

export function orderedFolders(folders: Folder[]): Folder[] {
  const primary = folders.filter(isPrimary).sort((a, b) => primaryOrder[a.special_use!] - primaryOrder[b.special_use!]);
  const secondary = folders.filter((f) => !isPrimary(f) && !isDanger(f));
  const danger = folders.filter(isDanger);
  return [...primary, ...secondary, ...danger];
}

export { isPrimary, isDanger };

export function deduplicatedEnvelopes(): Envelope[] {
  const seen = new Set<string>();
  return state.envelopes.filter((env) => {
    const key = env.thread_id ?? `__${env.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

interface MailState {
  folders: Folder[];
  selectedFolderId: number | null;
  envelopes: Envelope[];
  selectedEnvelopeId: number | null;
  currentMessage: Message | null;
  threadMessages: Message[];
  focusedThreadIndex: number;
  expandedThreadIds: Set<number>;
  isLoadingEnvelopes: boolean;
  isLoadingMessage: boolean;
}

const [state, setState] = createStore<MailState>({
  folders: [],
  selectedFolderId: null,
  envelopes: [],
  selectedEnvelopeId: null,
  currentMessage: null,
  threadMessages: [],
  focusedThreadIndex: -1,
  expandedThreadIds: new Set(),
  isLoadingEnvelopes: false,
  isLoadingMessage: false,
});

export const mailState = state;

const KEY_FOLDER_USES = new Set(["sent", "drafts", "archive"]);

// Sync key folders (Sent, Drafts) in the background for thread completeness
function syncKeyFolders() {
  const keyFolders = state.folders.filter(
    (f) => f.special_use && KEY_FOLDER_USES.has(f.special_use)
  );
  for (const folder of keyFolders) {
    const now = Date.now();
    if (lastSynced[folder.id] && (now - lastSynced[folder.id]) < SYNC_COOLDOWN_MS) continue;
    commands.syncFolder(folder.id).then(() => {
      lastSynced[folder.id] = Date.now();
    });
  }
}

export async function loadFolders() {
  const folders = await commands.listFolders();
  setState("folders", folders);

  if (!state.selectedFolderId && folders.length > 0) {
    const inbox = folders.find((f) => f.special_use === "inbox") ?? folders[0];
    await selectFolder(inbox.id);
  }

  syncKeyFolders();
}

// Track when each folder was last synced (in-memory, resets on page reload)
const lastSynced: Record<number, number> = {};
const SYNC_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes

export async function selectFolder(folderId: number) {
  setState("selectedFolderId", folderId);
  setState("selectedEnvelopeId", null);
  setState("currentMessage", null);
  setState("threadMessages", []);
  setState("isLoadingEnvelopes", true);

  try {
    const cached = await commands.listMessages(folderId, 0, 50);
    setState("envelopes", cached);

    // Only sync from IMAP if we haven't recently, or if folder has no cached messages
    const now = Date.now();
    const needsSync = !lastSynced[folderId] || (now - lastSynced[folderId]) > SYNC_COOLDOWN_MS || cached.length === 0;

    if (needsSync) {
      commands.syncFolder(folderId).then(async () => {
        lastSynced[folderId] = Date.now();
        const fresh = await commands.listMessages(folderId, 0, 50);
        if (state.selectedFolderId === folderId) {
          setState("envelopes", fresh);
        }
        // Refresh folder list so sidebar badges update
        const folders = await commands.listFolders();
        setState("folders", folders);
      });
    }
  } finally {
    setState("isLoadingEnvelopes", false);
  }
}

let markReadTimer: ReturnType<typeof setTimeout> | null = null;

export async function selectEnvelope(envelopeId: number) {
  if (envelopeId === state.selectedEnvelopeId) return;

  // Save draft and close compose if switching threads
  if (composeState.isComposing) {
    saveDraftAndClose();
  }

  // Cancel pending mark-as-read from previous selection
  if (markReadTimer) {
    clearTimeout(markReadTimer);
    markReadTimer = null;
  }

  setState("selectedEnvelopeId", envelopeId);
  setState("isLoadingMessage", true);

  try {
    const thread = await commands.getThread(envelopeId);
    setState("threadMessages", thread);
    const selected = thread.find((m) => m.envelope.id === envelopeId) ?? thread[thread.length - 1] ?? null;
    setState("currentMessage", selected);

    // Auto-expand only the most recent message, focus it
    const lastIdx = thread.length - 1;
    const expanded = new Set<number>();
    if (lastIdx >= 0) expanded.add(thread[lastIdx].envelope.id);
    setState("expandedThreadIds", expanded);
    setState("focusedThreadIndex", lastIdx);

    const env = state.envelopes.find((e) => e.id === envelopeId);
    if (env && !env.is_read) {
      markReadTimer = setTimeout(async () => {
        markReadTimer = null;
        if (state.selectedEnvelopeId !== envelopeId) return;
        await commands.markRead(envelopeId, true);
        const idx = state.envelopes.findIndex((e) => e.id === envelopeId);
        if (idx !== -1) {
          setState("envelopes", idx, "is_read", true);
        }
        // Decrement unread count in sidebar
        const fi = state.folders.findIndex((f) => f.id === state.selectedFolderId);
        if (fi !== -1 && state.folders[fi].unread_count > 0) {
          setState("folders", fi, "unread_count", state.folders[fi].unread_count - 1);
        }
      }, 2000);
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
  setState("threadMessages", []);

  // Load the thread for the next selected message
  if (nextId !== null) {
    const thread = await commands.getThread(nextId);
    if (state.selectedEnvelopeId === nextId) {
      setState("threadMessages", thread);
      const selected = thread.find((m) => m.envelope.id === nextId) ?? thread[thread.length - 1] ?? null;
      setState("currentMessage", selected);
      const lastIdx = thread.length - 1;
      const expanded = new Set<number>();
      if (lastIdx >= 0) expanded.add(thread[lastIdx].envelope.id);
      setState("expandedThreadIds", expanded);
      setState("focusedThreadIndex", lastIdx);
    }
  }

  await commands.archiveMessage(envelopeId);
  await loadFolders();
}

export async function markUnread() {
  const envelopeId = state.selectedEnvelopeId;
  if (envelopeId === null) return;

  await commands.markRead(envelopeId, false);
  const idx = state.envelopes.findIndex((e) => e.id === envelopeId);
  if (idx !== -1) {
    setState("envelopes", idx, "is_read", false);
  }
  // Increment unread count in sidebar
  const fi = state.folders.findIndex((f) => f.id === state.selectedFolderId);
  if (fi !== -1) {
    setState("folders", fi, "unread_count", state.folders[fi].unread_count + 1);
  }
}

export function clearEnvelopeSelection() {
  setState("selectedEnvelopeId", null);
  setState("currentMessage", null);
  setState("threadMessages", []);
}

export function setThreadFocus(index: number) {
  setState("focusedThreadIndex", index);
}

export function moveThreadFocus(delta: number) {
  const len = state.threadMessages.length;
  if (len === 0) return;
  const next = Math.max(0, Math.min(state.focusedThreadIndex + delta, len - 1));
  setState("focusedThreadIndex", next);
}

export function toggleThreadExpand() {
  const msg = state.threadMessages[state.focusedThreadIndex];
  if (!msg) return;
  const id = msg.envelope.id;
  const next = new Set(state.expandedThreadIds);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
    // Trigger lazy body load if needed
    if (!msg.text_body && !msg.html_body) {
      loadMessageBody(id);
    }
  }
  setState("expandedThreadIds", next);
}

export function appendOptimisticMessage(message: Message) {
  setState("threadMessages", (prev) => [...prev, message]);
  // Expand and focus the new message
  const newIdx = state.threadMessages.length - 1;
  const expanded = new Set(state.expandedThreadIds);
  expanded.add(message.envelope.id);
  setState("expandedThreadIds", expanded);
  setState("focusedThreadIndex", newIdx);
}

export async function loadMessageBody(envelopeId: number) {
  const message = await commands.getMessage(envelopeId);
  if (message) {
    setState("threadMessages", (prev) =>
      prev.map((m) => (m.envelope.id === envelopeId ? message : m))
    );
  }
}

export async function refreshCurrentFolder() {
  const folderId = state.selectedFolderId;
  if (folderId !== null) {
    // Force sync, bypass cooldown — but preserve current selection
    delete lastSynced[folderId];
    await commands.syncFolder(folderId);
    lastSynced[folderId] = Date.now();
    const fresh = await commands.listMessages(folderId, 0, 50);
    if (state.selectedFolderId === folderId) {
      setState("envelopes", fresh);
    }
  }
  await loadFolders();
  syncKeyFolders();
}
