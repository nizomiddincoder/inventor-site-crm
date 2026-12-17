'use client';

import { useRouter } from 'next/navigation';
import { LeadWindow } from '@/components/leads/lead-window';

/** Links from search and the dashboard land here; closing goes back to the board. */
export default function LeadDetailPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  return <LeadWindow key={params.id} id={params.id} onClose={() => router.push('/leads')} />;
}
