import { describe, expect, it } from 'vitest';
import { pdfText } from '../src/modules/ai-assistant/pdf';

/** A one-page PDF showing `text` (or nothing). */
function pdf(text: string): Buffer {
  const stream = text ? `BT /F1 12 Tf 20 100 Td (${text}) Tj ET` : '';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

describe('PDF knowledge files', () => {
  it('reads the text', async () => {
    expect(await pdfText(pdf('Sinov darsi bepul'))).toContain('Sinov darsi bepul');
  });

  it('rejects a PDF without text and a file that is not a PDF', async () => {
    await expect(pdfText(pdf(''))).rejects.toThrow('matn topilmadi');
    await expect(pdfText(Buffer.from('salom'))).rejects.toThrow('o‘qib bo‘lmadi');
  });
});
