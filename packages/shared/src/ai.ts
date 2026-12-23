/** The AI assistant of the centre's Telegram bot (CRM → Settings → AI yordamchi). */

export const AI_MODELS = [
  { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', price: '$4 / $20' },
  { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', price: '$2 / $10' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', price: '$0.10 / $0.50' },
] as const;

export const AI_DEFAULT_MODEL = 'claude-opus-5-6';

/** Limits of the knowledge base (characters): everything is sent with each question. */
export const AI_DOCUMENT_MAX_CHARS = 100_000;
export const AI_KNOWLEDGE_MAX_CHARS = 200_000;
