import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBot } from '../src/create-bot';
import { aiIdle, setAiClientFactory, setAiDebounce } from '../src/ai/assistant';
import { env } from '../src/config';
import { resetPersonalChats } from '../src/ai/personal';

/** The whole path business message → CRM inbox → AI → Telegram, with a fake database, Telegram and Claude. */
const db = vi.hoisted(() => (process.env.BOT_TOKEN_KEY = 'test-key-for-ai-assistant-settings-0123456789') && ({
  settings: null as Record<string, unknown> | null,
  account: null as Record<string, unknown> | null,
  conversations: new Map<string, Record<string, any>>(),
  messages: [] as Record<string, any>[],
  notifications: [] as Record<string, any>[],
  owner: null as Record<string, any> | null,
  leads: [] as Record<string, any>[],
}));

vi.mock('../src/db', () => {
  const find = (id: string) => [...db.conversations.values()].find((c) => c.id === id)!;
  const patch = (row: Record<string, any>, data: Record<string, any>) => {
    for (const [k, v] of Object.entries(data)) {
      if (v === undefined) continue;
      row[k] = v && typeof v === 'object' && 'increment' in v ? (row[k] ?? 0) + v.increment : v;
    }
    return row;
  };
  return {
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    prisma: {
      aiAssistantSettings: { findUnique: async () => db.settings },
      telegramAccount: { findUnique: async () => db.account },
      knowledgeDocument: {
        findMany: async ({ where }: any) =>
          [
            { title: 'faq.md', content: 'Sinov darsi bepul.', scope: '' },
            { title: 'rahbar.md', content: 'Faqat shu akkaunt biladi.', scope: 'acc1' },
            { title: 'boshqa.md', content: 'Boshqa akkaunt siri.', scope: 'acc2' },
          ].filter((d) => where.scope.in.includes(d.scope)),
      },
      course: {
        findMany: async () => [{ name: 'Frontend', price: 900000, showPrice: false, durationWeeks: 24, shortDescription: null }],
      },
      group: { findMany: async () => [] },
      user: { findMany: async () => [{ id: 'admin' }] },
      notification: { createMany: async ({ data }: any) => db.notifications.push(...data) },
      lead: {
        updateMany: async () => ({}),
        update: async () => ({}),
        findFirst: async () => db.leads[0] ?? null,
        create: async ({ data }: any) => {
          const lead = { id: 'lead' + (db.leads.length + 1), ...data };
          db.leads.push(lead);
          return lead;
        },
      },
      businessAccount: {
        findUnique: async () => db.owner,
        count: async () => 0,
        create: async ({ data }: any) => (db.owner = { id: 'acc1', mode: 'OFF', instructions: '', usageDay: '', usageCount: 0, ...data }),
        update: async ({ data }: any) => Object.assign(db.owner!, data),
      },
      conversation: {
        upsert: async ({ where, create, update }: any) => {
          const key = where.organizationId_channel_externalId.externalId;
          const row = db.conversations.get(key);
          if (row) return patch(row, update);
          const created = patch({ id: `c${db.conversations.size + 1}` }, create);
          db.conversations.set(key, created);
          return created;
        },
        findUnique: async ({ where }: any) => find(where.id),
        update: async ({ where, data }: any) => patch(find(where.id), data),
      },
      conversationMessage: {
        upsert: async ({ create }: any) => {
          if (!db.messages.some((m) => m.conversationId === create.conversationId && m.externalId === create.externalId)) db.messages.push(create);
        },
        create: async ({ data }: any) => db.messages.push(data),
        findMany: async ({ where }: any) => db.messages.filter((m) => m.conversationId === where.conversationId).reverse(),
        count: async ({ where }: any) =>
          db.messages.filter((m) => m.ai && (!where.conversationId || m.conversationId === where.conversationId)).length,
      },
    },
  };
});
vi.mock('../src/plan', () => ({ botFeature: async () => true }));


function encrypt(plain: string): string {
  const key = createHash('sha256').update(`edu-crm:system-setting:v1:${env.BOT_TOKEN_KEY}`).digest();
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${ct.toString('base64')}`;
}

const requests: any[] = [];
let answer: { stop_reason: string; reply: string; handoff: boolean; interested?: boolean; course?: string; phone?: string; note?: string };
setAiClientFactory(
  () =>
    ({
      beta: {
        messages: {
          create: async (params: any) => {
            requests.push(params);
            const { stop_reason, ...body } = answer;
            return { stop_reason, content: [{ type: 'text', text: JSON.stringify(body) }] };
          },
        },
      },
    }) as never
);
setAiDebounce(0);

const OWNER = 500;
const CLIENT = 900;
const sent: { method: string; payload: any }[] = [];

function makeBot() {
  const org = { id: 'org1', name: 'Inventor', phone: null, address: null, telegram: null, instagram: null, website: null, timezone: 'Asia/Tashkent', currency: 'UZS' };
  const bot = createBot('1:token', async () => org, { limiter: {} as never });
  bot.botInfo = { id: 1, is_bot: true, first_name: 'Bot', username: 'inventor_bot' } as never;
  bot.api.config.use(async (_prev, method, payload) => {
    sent.push({ method, payload });
    if (method === 'getBusinessConnection') {
      return { ok: true, result: { id: 'bc1', user: { id: OWNER }, is_enabled: true, rights: { can_reply: true } } } as never;
    }
    return { ok: true, result: { message_id: 1000 + sent.length } } as never;
  });
  return bot;
}

let updateId = 0;
function business(from: number, text: string) {
  updateId += 1;
  return {
    update_id: updateId,
    business_message: {
      business_connection_id: 'bc1',
      message_id: updateId,
      date: Math.floor(Date.now() / 1000),
      chat: { id: CLIENT, type: 'private', first_name: 'Ali' },
      from: { id: from, is_bot: false, first_name: 'X' },
      text,
    },
  } as never;
}

const replies = () => sent.filter((s) => s.method === 'sendMessage');

beforeEach(() => {
  db.settings = { organizationId: 'org1', enabled: true, businessEnabled: true, model: 'claude-opus-5-6', dailyLimit: 300, apiKey: encrypt('sk-ant-test-key-000000') };
  db.account = null;
  db.owner = { id: 'acc1', name: 'Markaz', mode: 'CENTRE', instructions: '', usageDay: '', usageCount: 0 };
  db.leads.length = 0;
  resetPersonalChats();
  db.conversations.clear();
  db.messages.length = 0;
  db.notifications.length = 0;
  requests.length = 0;
  sent.length = 0;
  answer = { stop_reason: 'end_turn', reply: 'Sinov darsi bepul.', handoff: false };
});

describe('AI answers on the business account', () => {
  it('replies through the connection, links the bot once, and keeps both messages', async () => {
    const bot = makeBot();
    await bot.handleUpdate(business(CLIENT, 'Sinov darsi pullikmi?'));
    await aiIdle();
    await bot.handleUpdate(business(CLIENT, 'Rahmat, yana savol bor'));
    await aiIdle();

    expect(replies()).toHaveLength(2);
    expect(replies()[0]!.payload).toMatchObject({ chat_id: CLIENT, business_connection_id: 'bc1', text: 'Sinov darsi bepul.' });
    expect(JSON.stringify(replies()[0]!.payload.reply_markup)).toContain('https://t.me/inventor_bot');
    expect(replies()[1]!.payload.reply_markup).toBeUndefined();
    expect([...db.conversations.keys()]).toEqual([`business:${OWNER}:${CLIENT}`]);
    expect(db.messages.map((m) => m.direction)).toEqual(['IN', 'OUT', 'IN', 'OUT']);

    const system = requests[0].system[0].text as string;
    expect(system).toContain('Sinov darsi bepul.'); // knowledge base
    expect(system).toContain('Frontend');
    expect(system).toContain('Faqat shu akkaunt biladi.');
    expect(system).not.toContain('Boshqa akkaunt siri.');
  });

  it('stays silent after a person writes from the account', async () => {
    const bot = makeBot();
    await bot.handleUpdate(business(OWNER, 'Men operatorman'));
    await bot.handleUpdate(business(CLIENT, 'Yaxshi'));
    await aiIdle();
    expect(requests).toHaveLength(0);
    expect(replies()).toHaveLength(0);
    expect(db.messages.map((m) => m.direction)).toEqual(['OUT', 'IN']);
  });

  it('hands over to staff: tells them and stops answering', async () => {
    answer = { stop_reason: 'end_turn', reply: 'Operator tez orada javob beradi.', handoff: true };
    const bot = makeBot();
    await bot.handleUpdate(business(CLIENT, 'Operator kerak'));
    await aiIdle();
    await bot.handleUpdate(business(CLIENT, 'Alo?'));
    await aiIdle();
    expect(replies()).toHaveLength(1);
    expect(db.notifications).toHaveLength(1);
  });

  it('sends nothing when the answer is refused or business replies are off', async () => {
    const bot = makeBot();
    answer = { stop_reason: 'refusal', reply: 'x', handoff: false };
    await bot.handleUpdate(business(CLIENT, 'Salom'));
    await aiIdle();
    db.settings = { ...db.settings!, businessEnabled: false };
    await bot.handleUpdate(business(CLIENT, 'Salom'));
    await aiIdle();
    expect(replies()).toHaveLength(0);
    expect(requests).toHaveLength(1);
    expect(db.messages.filter((m) => m.direction === 'IN')).toHaveLength(2);
  });

  it('never answers staff or teachers', async () => {
    db.account = { role: 'MENTOR' };
    const bot = makeBot();
    await bot.handleUpdate(business(CLIENT, 'Salom'));
    await aiIdle();
    expect(requests).toHaveLength(0);
    expect(db.messages).toHaveLength(0);
  });

  it('does nothing on an account the admin has not approved', async () => {
    db.owner = null;
    const bot = makeBot();
    await bot.handleUpdate(business(CLIENT, 'Salom'));
    await aiIdle();
    expect(db.owner).toMatchObject({ mode: 'OFF', telegramUserId: BigInt(OWNER) });
    expect(db.notifications).toHaveLength(1);
    expect(requests).toHaveLength(0);
    expect(replies()).toHaveLength(0);
    expect(db.messages).toHaveLength(0);
  });

  it('turns an interested client into one lead', async () => {
    answer = { stop_reason: 'end_turn', reply: 'Frontend 24 hafta.', handoff: false, interested: true, course: 'Frontend', phone: '+998 90 123 45 67', note: 'Narxni so‘radi' };
    const bot = makeBot();
    await bot.handleUpdate(business(CLIENT, 'Frontend kursi qancha?'));
    await aiIdle();
    await bot.handleUpdate(business(CLIENT, 'Yozilsam bo‘ladimi?'));
    await aiIdle();
    expect(db.leads).toHaveLength(1);
    expect(db.leads[0]).toMatchObject({ fullName: 'Ali', phone: '+998 90 123 45 67', source: 'TELEGRAM' });
    expect([...db.conversations.values()][0]!.leadId).toBe('lead1');
  });
});

describe('personal assistant mode', () => {
  beforeEach(() => {
    db.owner = { ...db.owner!, mode: 'PERSONAL', name: 'Nizom', instructions: 'Kechqurun javob beraman deb ayt.' };
  });

  it('answers any message without storing the chat', async () => {
    const bot = makeBot();
    await bot.handleUpdate(business(CLIENT, 'Bugun uchrashamizmi?'));
    await aiIdle();
    expect(replies()[0]!.payload).toMatchObject({ chat_id: CLIENT, business_connection_id: 'bc1' });
    expect(replies()[0]!.payload.reply_markup).toBeUndefined();
    const system = requests[0].system[0].text as string;
    expect(system).toContain('shaxsiy AI yordamchisisiz');
    expect(system).toContain('Kechqurun javob beraman deb ayt.');
    expect(db.messages).toHaveLength(0);
    expect(db.conversations.size).toBe(0);
    expect(db.leads).toHaveLength(0);
    expect(db.owner!.usageCount).toBe(1);
  });

  it('saves only a lead when the person asks about a course', async () => {
    answer = { stop_reason: 'end_turn', reply: 'Ha, bor.', handoff: false, interested: true, course: 'Frontend', phone: '', note: 'Kursga qiziqdi' };
    const bot = makeBot();
    await bot.handleUpdate(business(CLIENT, 'Sizda dasturlash kursi bormi?'));
    await aiIdle();
    expect(db.leads).toHaveLength(1);
    expect(db.messages).toHaveLength(0);
  });

  it('stays silent after the owner writes', async () => {
    const bot = makeBot();
    await bot.handleUpdate(business(OWNER, 'O‘zim yozyapman'));
    await bot.handleUpdate(business(CLIENT, 'Yaxshi'));
    await aiIdle();
    expect(requests).toHaveLength(0);
    expect(replies()).toHaveLength(0);
  });
});
