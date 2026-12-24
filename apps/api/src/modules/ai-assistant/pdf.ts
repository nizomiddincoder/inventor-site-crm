import { BadRequestError } from '../../lib/errors';

/** The text of an uploaded PDF (a scanned one has none). */
export async function pdfText(buffer: Buffer): Promise<string> {
  let text: string;
  try {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    ({ text } = await extractText(pdf, { mergePages: true }));
  } catch {
    throw new BadRequestError('PDF faylni o‘qib bo‘lmadi');
  }
  const clean = text.replace(/\u0000/g, '').trim();
  if (!clean) throw new BadRequestError('PDF ichida matn topilmadi (skaner qilingan rasm bo‘lishi mumkin)');
  return clean;
}
