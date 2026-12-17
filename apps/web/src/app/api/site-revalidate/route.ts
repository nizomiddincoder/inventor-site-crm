import crypto from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';

/**
 * Called by the API after content is edited in the CRM (apps/api/src/lib/site-revalidate.ts)
 * to drop the cached site pages at once. Takes precedence over the /api/[...path] proxy.
 */
export const dynamic = 'force-dynamic';

function secret(): string | null {
  if (process.env.REVALIDATE_SECRET) return process.env.REVALIDATE_SECRET;
  if (process.env.JWT_SECRET) return crypto.createHash('sha256').update(`site-revalidate:${process.env.JWT_SECRET}`).digest('hex');
  return null;
}

function same(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

export async function POST(req: Request) {
  const expected = secret();
  const given = req.headers.get('x-revalidate-secret') ?? '';
  if (!expected || !same(given, expected)) return NextResponse.json({ success: false }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { tags?: unknown };
  const tags = Array.isArray(body.tags)
    ? body.tags.filter((t): t is string => typeof t === 'string' && /^[\w:.-]{1,120}$/.test(t)).slice(0, 20)
    : [];
  for (const tag of tags) revalidateTag(tag);
  return NextResponse.json({ success: true, revalidated: tags });
}
