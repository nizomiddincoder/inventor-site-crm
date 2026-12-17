'use client';

import clsx from 'clsx';
import { Users } from 'lucide-react';
import { groupColorOf } from '@edu-crm/shared';
import { Avatar } from '@/components/ui';
import type { ChatGroup, ChatUser } from './types';

/** Avatar of a conversation: the person, or the study group (its colour + a people icon). */
export function ChatAvatar({
  group,
  user,
  custom,
  className,
}: {
  group?: ChatGroup | null;
  user?: Pick<ChatUser, 'fullName' | 'avatarUrl'> | null;
  /** Admin-made group (no study group behind it). */
  custom?: boolean;
  className?: string;
}) {
  if (custom) {
    return (
      <span className={clsx('flex shrink-0 items-center justify-center rounded-xl bg-brand-500 text-white', className ?? 'h-9 w-9')} aria-hidden>
        <Users className="h-1/2 w-1/2" />
      </span>
    );
  }
  if (group) {
    return (
      <span
        className={clsx('flex shrink-0 items-center justify-center rounded-xl text-white', className ?? 'h-9 w-9')}
        style={{ backgroundColor: groupColorOf(group) }}
        aria-hidden
      >
        <Users className="h-1/2 w-1/2" />
      </span>
    );
  }
  return <Avatar name={user?.fullName ?? '?'} src={user?.avatarUrl} className={className} />;
}
