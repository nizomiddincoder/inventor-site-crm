// unpdf is ESM-only and this package resolves types the CommonJS way; at run time
// Node 22 loads it fine. Only what pdf.ts uses is declared.
declare module 'unpdf' {
  export function getDocumentProxy(data: Uint8Array): Promise<unknown>;
  export function extractText(pdf: unknown, options: { mergePages: true }): Promise<{ text: string; totalPages: number }>;
}
