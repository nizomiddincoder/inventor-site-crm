import type { BusinessAccount } from '@prisma/client';
import { prisma } from '../db';
import type { OrgInfo } from '../identity';
import { AI_CHAT_HOURLY_LIMIT, AI_PAUSE_MS, answerMessages, schedule, type AiConfig } from './assistant';
import { captureInterest, type Person } from './lead';

/**
 * Someone's own Telegram account: the chats are private, so nothing is written to the
 * database. The last messages are kept in memory (lost on restart); only a lead is saved
 * when a person is interested in a course.
 */
interface Chat {
  history: { role: 'user' | 'assistant'; content: string }[];
  pausedUntil: number;
  answered: number[];
  touched: number;
}

const HISTORY = 20;
const DAY = 24 * 60 * 60 * 1000;
const chats = new Map<string, Chat>();

export function resetPersonalChats(): void {
  chats.clear();
}

function chatOf(key: string): Chat {
  const now = Date.now();
  if (chats.size > 2000) for (const [k, c] of chats) if (now - c.touched > DAY) chats.delete(k);
  let chat = chats.get(key);
  if (!chat) chats.set(key, (chat = { history: [], pausedUntil: 0, answered: [], touched: now }));
  chat.touched = now;
  return chat;
}

function remember(chat: Chat, role: 'user' | 'assistant', text: string): void {
  chat.history.push({ role, content: text.slice(0, 4000) });
  if (chat.history.length > HISTORY) chat.history.splice(0, chat.history.length - HISTORY);
}

/** The owner wrote by hand: the assistant steps back. */
export function ownerWrote(account: BusinessAccount, chatId: number, text: string): void {
  const chat = chatOf(`${account.id}:${chatId}`);
  remember(chat, 'assistant', text);
  chat.pausedUntil = Date.now() + AI_PAUSE_MS;
}

export function personalMessage(job: {
  config: AiConfig;
  org: OrgInfo;
  account: BusinessAccount;
  chatId: number;
  text: string;
  person: Person;
  /** Already a lead or student: no new lead. */
  known: boolean;
  send: (text: string) => Promise<unknown>;
  typing: () => Promise<unknown>;
}): void {
  const key = `${job.account.id}:${job.chatId}`;
  const chat = chatOf(key);
  remember(chat, 'user', job.text);

  schedule(`personal:${key}`, async (stale) => {
    const { config, org, account } = job;
    const now = Date.now();
    chat.answered = chat.answered.filter((t) => now - t < 60 * 60 * 1000);
    const today = new Date().toISOString().slice(0, 10);
    const used = (await prisma.businessAccount.findUnique({ where: { id: account.id } }))!;
    const usedToday = used.usageDay === today ? used.usageCount : 0;
    if (stale() || chat.pausedUntil > now || chat.answered.length >= AI_CHAT_HOURLY_LIMIT || usedToday >= config.dailyLimit) return;

    await job.typing().catch(() => undefined);
    const first = chat.history.findIndex((m) => m.role === 'user');
    const answer = await answerMessages(config, org, chat.history.slice(first), {
      id: account.id,
      name: account.name,
      // read again: the owner may have just edited them in the CRM
      instructions: used.instructions,
      personal: true,
    });
    // no answer: stay silent, the owner sees the message in Telegram anyway
    if (!answer || stale() || chat.pausedUntil > Date.now()) return;

    await job.send(answer.reply);
    remember(chat, 'assistant', answer.reply);
    chat.answered.push(Date.now());
    if (answer.handoff) chat.pausedUntil = Date.now() + AI_PAUSE_MS;
    await prisma.businessAccount.update({ where: { id: account.id }, data: { usageDay: today, usageCount: usedToday + 1 } });
    if (answer.interested && !job.known) await captureInterest(org.id, job.person, answer);
  });
}
