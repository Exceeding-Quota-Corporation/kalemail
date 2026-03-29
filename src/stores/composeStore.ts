import { createStore } from "solid-js/store";
import type { Address, Message } from "../types";
import { commands } from "../lib/commands";
import { mailState } from "./mailStore";
import { showFlash } from "./uiStore";

export type ComposeMode = "new" | "reply" | "reply-all" | "forward";

interface ComposeState {
  isComposing: boolean;
  mode: ComposeMode;
  accountId: string;
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  body: string;
  quotedBody: string | null;
  inReplyTo: string | null;
  references: string[];
  isSending: boolean;
}

const emptyState: ComposeState = {
  isComposing: false,
  mode: "new",
  accountId: "",
  to: [],
  cc: [],
  bcc: [],
  subject: "",
  body: "",
  quotedBody: null,
  inReplyTo: null,
  references: [],
  isSending: false,
};

const [state, setState] = createStore<ComposeState>({ ...emptyState });

export const composeState = state;

// In-memory drafts keyed by inReplyTo message ID
const drafts = new Map<string, string>();

function reset() {
  setState({ ...emptyState });
}

export function saveDraftAndClose() {
  if (state.isComposing && state.body.trim() && state.inReplyTo) {
    drafts.set(state.inReplyTo, state.body);
  }
  reset();
}

export function getDraft(inReplyTo: string | null): string {
  if (!inReplyTo) return "";
  return drafts.get(inReplyTo) ?? "";
}

export function clearDraft(inReplyTo: string | null) {
  if (inReplyTo) drafts.delete(inReplyTo);
}

function deriveAccountId(): string {
  const folder = mailState.folders.find((f) => f.id === mailState.selectedFolderId);
  return folder?.account_id ?? "";
}

export function startCompose() {
  const accountId = deriveAccountId();
  if (!accountId) return;
  reset();
  setState({
    isComposing: true,
    mode: "new",
    accountId,
  });
}

export function startReply(message: Message) {
  const env = message.envelope;
  const draft = getDraft(env.message_id);
  reset();
  setState({
    isComposing: true,
    mode: "reply",
    accountId: env.account_id,
    to: env.from ? [{ name: env.from.name, addr: env.from.addr }] : [],
    subject: env.subject?.startsWith("Re: ") ? env.subject : `Re: ${env.subject ?? ""}`,
    body: draft,
    quotedBody: quoteText(message),
    inReplyTo: env.message_id,
    references: env.message_id ? [env.message_id] : [],
  });
}

export async function startReplyAll(message: Message) {
  const env = message.envelope;

  // Get current user's email to exclude from CC
  let selfEmail = "";
  try {
    const accounts = await commands.listAccounts();
    const account = accounts.find((a) => a.id === env.account_id);
    if (account) selfEmail = account.email.toLowerCase();
  } catch {
    // Fall back: don't exclude self
  }

  const isNotSelf = (a: Address) => a.addr.toLowerCase() !== selfEmail;

  // TO = original sender
  const to: Address[] = env.from ? [{ name: env.from.name, addr: env.from.addr }] : [];

  // CC = original TO + CC, minus self and original sender
  const originalSenderAddr = env.from?.addr.toLowerCase() ?? "";
  const cc: Address[] = [...env.to, ...env.cc].filter(
    (a) => isNotSelf(a) && a.addr.toLowerCase() !== originalSenderAddr
  );

  const draft = getDraft(env.message_id);
  reset();
  setState({
    isComposing: true,
    mode: "reply-all",
    accountId: env.account_id,
    to,
    cc,
    subject: env.subject?.startsWith("Re: ") ? env.subject : `Re: ${env.subject ?? ""}`,
    body: draft,
    quotedBody: quoteText(message),
    inReplyTo: env.message_id,
    references: env.message_id ? [env.message_id] : [],
  });
}

export function startForward(message: Message) {
  const env = message.envelope;
  reset();
  setState({
    isComposing: true,
    mode: "forward",
    accountId: env.account_id,
    subject: env.subject?.startsWith("Fwd: ") ? env.subject : `Fwd: ${env.subject ?? ""}`,
    body: forwardBlock(message),
  });
}

export function addRecipient(field: "to" | "cc" | "bcc", address: Address) {
  // Avoid duplicates
  if (state[field].some((a) => a.addr.toLowerCase() === address.addr.toLowerCase())) return;
  setState(field, (prev) => [...prev, address]);
}

export function removeRecipient(field: "to" | "cc" | "bcc", index: number) {
  setState(field, (prev) => prev.filter((_, i) => i !== index));
}

export function updateField(field: "subject" | "body", value: string) {
  setState(field, value);
}

export async function sendCompose() {
  if (state.isSending) return;
  setState("isSending", true);
  showFlash("Sending...", "sending", 0);

  try {
    const fullBody = state.quotedBody
      ? state.body + "\n" + state.quotedBody
      : state.body;

    await commands.sendMessage({
      accountId: state.accountId,
      to: state.to,
      cc: state.cc,
      bcc: state.bcc,
      subject: state.subject,
      body: fullBody,
      inReplyTo: state.inReplyTo ?? undefined,
      references: state.references,
    });
    clearDraft(state.inReplyTo);
    reset();
    showFlash("Message sent", "success");
  } catch (e) {
    setState("isSending", false);
    showFlash(String(e), "error", 10000);
  }
}

export function cancelCompose() {
  clearDraft(state.inReplyTo);
  reset();
}

function quoteText(message: Message): string {
  const from = message.envelope.from;
  const name = from?.name ?? from?.addr ?? "Unknown";
  const addr = from?.addr ?? "";
  const date = new Date(message.envelope.date).toLocaleString();
  const quoted = (message.text_body ?? "")
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
  return `\n\nOn ${date}, ${name} <${addr}> wrote:\n${quoted}`;
}

function forwardBlock(message: Message): string {
  const env = message.envelope;
  const from = env.from
    ? `${env.from.name ?? ""} <${env.from.addr}>`
    : "Unknown";
  const to = env.to.map((a) => a.addr).join(", ");
  const date = new Date(env.date).toLocaleString();
  return `\n\n---------- Forwarded message ----------\nFrom: ${from}\nDate: ${date}\nSubject: ${env.subject ?? ""}\nTo: ${to}\n\n${message.text_body ?? ""}`;
}
