/** RFC 4180 CSV with UTF-8 BOM so Excel opens it correctly. */
export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const escape = (value: string | number | null | undefined): string => {
    const s = value === null || value === undefined ? '' : String(value);
    if (/[",;\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))];
  return '\uFEFF' + lines.join('\r\n');
}

export function sendCsv(
  res: import('express').Response,
  filename: string,
  headers: string[],
  rows: (string | number | null | undefined)[][]
) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename.replace(/[^a-z0-9_.-]/gi, '_')}.csv"`
  );
  res.send(toCsv(headers, rows));
}
