export interface Account {
  id: string;
  display_name: string;
  email: string;
  provider: string;
  imap_host: string | null;
  imap_port: number | null;
  smtp_host: string | null;
  smtp_port: number | null;
  username: string | null;
}

export interface Address {
  name: string | null;
  addr: string;
}

export interface Folder {
  id: number;
  account_id: string;
  name: string;
  path: string;
  special_use: string | null;
  total_count: number;
  unread_count: number;
}

export interface Envelope {
  id: number;
  account_id: string;
  folder_id: number;
  uid: number;
  message_id: string | null;
  in_reply_to: string | null;
  thread_id: string | null;
  subject: string | null;
  from: Address | null;
  to: Address[];
  cc: Address[];
  date: string;
  is_read: boolean;
  is_flagged: boolean;
  is_answered: boolean;
  has_attachments: boolean;
  preview: string | null;
  size_bytes: number | null;
}

export interface Attachment {
  id: number;
  filename: string | null;
  content_type: string;
  size_bytes: number | null;
  content_id: string | null;
}

export interface Message {
  envelope: Envelope;
  text_body: string | null;
  html_body: string | null;
  attachments: Attachment[];
}
