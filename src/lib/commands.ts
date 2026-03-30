import { invoke } from "@tauri-apps/api/core";
import type { Account, Folder, Envelope, Message, Address } from "../types";
import { log } from "./debug";

async function traced<T>(name: string, args: unknown, fn: () => Promise<T>): Promise<T> {
  log("cmd", `${name} ->`, args);
  try {
    const result = await fn();
    log("cmd", `${name} <-`, result);
    return result;
  } catch (e) {
    log("cmd", `${name} ERROR`, e);
    throw e;
  }
}

export const commands = {
  listFolders: () =>
    traced("list_folders", {}, () => invoke<Folder[]>("list_folders")),

  listMessages: (folderId: number, page: number, pageSize: number) =>
    traced("list_messages", { folderId, page, pageSize }, () =>
      invoke<Envelope[]>("list_messages", { folderId, page, pageSize })
    ),

  getMessage: (envelopeId: number) =>
    traced("get_message", { envelopeId }, () =>
      invoke<Message | null>("get_message", { envelopeId })
    ),

  getThread: (envelopeId: number) =>
    traced("get_thread", { envelopeId }, () =>
      invoke<Message[]>("get_thread", { envelopeId })
    ),

  markRead: (envelopeId: number, isRead: boolean) =>
    traced("mark_read", { envelopeId, isRead }, () =>
      invoke<void>("mark_read", { envelopeId, isRead })
    ),

  archiveMessage: (envelopeId: number) =>
    traced("archive_message", { envelopeId }, () =>
      invoke<void>("archive_message", { envelopeId })
    ),

  getAttachmentData: (envelopeId: number, contentId: string) =>
    traced("get_attachment_data", { envelopeId, contentId }, () =>
      invoke<string | null>("get_attachment_data", { envelopeId, contentId })
    ),

  searchContacts: (query: string, limit?: number) =>
    traced("search_contacts", { query, limit }, () =>
      invoke<Address[]>("search_contacts", { query, limit })
    ),

  listAccounts: () =>
    traced("list_accounts", {}, () =>
      invoke<Account[]>("list_accounts")
    ),

  sendMessage: (params: {
    accountId: string;
    to: Address[];
    cc: Address[];
    bcc: Address[];
    subject: string;
    body: string;
    htmlBody?: string;
    inReplyTo?: string;
    references: string[];
  }) => traced("send_message", params, () => invoke<void>("send_message", params)),

  syncFolder: (folderId: number) =>
    traced("sync_folder", { folderId }, () =>
      invoke<void>("sync_folder", { folderId })
    ),

  searchMessages: (query: string) =>
    traced("search_messages", { query }, () =>
      invoke<Envelope[]>("search_messages", { query })
    ),

  searchMessagesRemote: (query: string) =>
    traced("search_messages_remote", { query }, () =>
      invoke<Envelope[]>("search_messages_remote", { query })
    ),

  getSetting: (key: string) =>
    traced("get_setting", { key }, () =>
      invoke<string | null>("get_setting", { key })
    ),

  setSetting: (key: string, value: string) =>
    traced("set_setting", { key, value }, () =>
      invoke<void>("set_setting", { key, value })
    ),

  addAccount: (params: {
    displayName: string;
    email: string;
    imapHost: string;
    imapPort: number;
    smtpHost: string;
    smtpPort: number;
    username: string;
    password: string;
  }) => traced("add_account", { ...params, password: "***" }, () =>
    invoke<string>("add_account", params)
  ),

  testConnection: (params: {
    imapHost: string;
    imapPort: number;
    username: string;
    password: string;
  }) => traced("test_connection", { ...params, password: "***" }, () =>
    invoke<boolean>("test_connection", params)
  ),
};
