import { describe, expect, it } from 'vitest';
import { toCsv } from '../../src/lib/csv';

describe('CSV export', () => {
  it('joins rows with CRLF and starts with UTF-8 BOM', () => {
    const csv = toCsv(['a', 'b'], [['1', '2'], ['3', '4']]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('a,b\r\n1,2\r\n3,4');
  });

  it('escapes commas, quotes and newlines', () => {
    const csv = toCsv(['note'], [['has, comma'], ['has "quotes"'], ['line\nbreak']]);
    expect(csv).toContain('"has, comma"');
    expect(csv).toContain('"has ""quotes"""');
    expect(csv).toContain('"line\nbreak"');
  });

  it('renders null and undefined as empty cells', () => {
    const csv = toCsv(['x'], [[null, undefined]]);
    expect(csv).toContain('\uFEFFx\r\n,');
  });
});
