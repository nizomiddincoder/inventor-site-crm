'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

/** Fired by the chat page after messages were read, so badges refresh at once. */
export const CHAT_READ_EVENT = 'app:chat-read';

/** Total unread chat messages, polled every 20 s (only when `enabled`). */
export function useChatUnread(enabled: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = () =>
      api
        .get<{ count: number }>('/chat/unread-count')
        .then((r) => alive && setCount(r.data.count))
        .catch(() => undefined);
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 20_000);
    window.addEventListener(CHAT_READ_EVENT, load);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener(CHAT_READ_EVENT, load);
    };
  }, [enabled]);
  return count;
}
