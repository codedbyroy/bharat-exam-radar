import * as chrono from 'chrono-node';

export function parseFallbackDate(value: string): string {
  if (/^\s*\d{1,2}\/\d{4}\s*$/.test(value)) return '';
  const results = chrono.en.GB.parse(value);
  const certain = results.flatMap(result => [result.start, result.end].filter(component => component && component.isCertain('day') && component.isCertain('month') && component.isCertain('year')));
  const parsed = certain.at(-1)?.date();
  if (!parsed) return '';
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
}

export function deduplicateDates<T extends {label: string; date: string}>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter(row => {
    const key = JSON.stringify([row.label.toLowerCase().trim(), row.date.trim()]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
