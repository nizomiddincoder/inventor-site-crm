export interface ChatUser {
  id: string;
  fullName: string;
  role: string;
  avatarUrl: string | null;
  active?: boolean;
}

export interface ChatFile {
  name: string;
  size: number | null;
  mimeType: string | null;
  image: boolean;
}

export interface ChatGroup {
  id: string;
  name: string;
  color: string | null;
}

/** A study group whose chat the user may open (New chat → Groups). */
export interface ChatGroupOption extends ChatGroup {
  conversationId: string | null;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  sender: Pick<ChatUser, 'id' | 'fullName' | 'avatarUrl' | 'role'> | null;
  text: string | null;
  file: ChatFile | null;
  deleted: boolean;
  createdAt: string;
}

/** DIRECT = person to person, GROUP = a study group's chat, CUSTOM = a group the Admin made of students / teachers. */
export type ChatType = 'DIRECT' | 'GROUP' | 'CUSTOM';

export interface ConversationRow {
  id: string;
  type: ChatType;
  title?: string | null;
  participants?: number;
  group: ChatGroup | null;
  other: ChatUser | null;
  lastMessage: (ChatMessage & { mine: boolean }) | null;
  lastMessageAt: string;
  unread: number;
}

export interface ThreadData {
  conversation: {
    id: string;
    type: ChatType;
    title?: string | null;
    members?: ChatUser[];
    canManage?: boolean;
    group: ChatGroup | null;
    other: ChatUser | null;
    participants: number;
    canWrite: boolean;
    otherLastReadAt: string | null;
  };
  messages: ChatMessage[];
  hasMore: boolean;
}

/** Accepted attachments — the server checks the file content too. */
export const CHAT_ACCEPT =
  'image/jpeg,image/png,image/gif,image/webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/zip,.zip,text/plain,video/mp4,audio/mpeg,audio/ogg,audio/mp4,.m4a';

export function sizeLabel(bytes: number | null): string {
  if (!bytes) return '';
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function timeLabel(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
