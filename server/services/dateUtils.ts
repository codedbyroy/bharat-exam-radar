import * as chrono from 'chrono-node';

export function parseFallbackDate(value: string): string {
  if (/^\s*\d{1,2}\/\d{4}\s*$/.test(value)) return '';
  const results = chrono.en.GB.parse(value);
  const certain = results.flatMap(result => [result.start, result.end].filter(component => component && component.isCertain('day') && component.isCertain('month') && component.isCertain('year')));
  const parsed = certain.at(-1)?.date();
  if (!parsed) return '';
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
}

export function parseFallbackDateTime(value: string): string {
  if (/^\s*\d{1,2}\/\d{4}\s*$/.test(value)) return '';
  const results = chrono.en.GB.parse(value);
  const certain = results.flatMap((result, resultIndex) =>
    [result.start, result.end]
      .filter((component): component is NonNullable<typeof component> => Boolean(component && component.isCertain('day') && component.isCertain('month') && component.isCertain('year')))
      .map(component => ({ result, resultIndex, component }))
  );
  const match = certain.at(-1);
  if (!match) return '';
  const { result, resultIndex, component } = match;
  const year = component.get('year');
  const month = component.get('month');
  const day = component.get('day');
  if (year == null || month == null || day == null) return '';
  const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const check = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(check.getTime()) || !check.toISOString().startsWith(isoDate)) return '';

  let timeComponent = component.isCertain('hour') ? component : null;
  if (!timeComponent) {
    const nextResult = results[resultIndex + 1];
    if (
      nextResult &&
      !nextResult.start.isCertain('day') &&
      nextResult.start.isCertain('hour') &&
      nextResult.index - (result.index + result.text.length) <= 18
    ) {
      timeComponent = nextResult.start;
    }
  }
  if (!timeComponent) return isoDate;
  const hour = timeComponent.get('hour') ?? 0;
  const minute = timeComponent.isCertain('minute') ? (timeComponent.get('minute') ?? 0) : 0;
  const second = timeComponent.isCertain('second') ? (timeComponent.get('second') ?? 0) : 0;
  let tz = '+05:30';
  if (timeComponent.isCertain('timezoneOffset')) {
    const offset = timeComponent.get('timezoneOffset') ?? 330;
    if (offset === 0) tz = 'Z';
    else {
      const sign = offset >= 0 ? '+' : '-';
      const abs = Math.abs(offset);
      tz = `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
    }
  }
  return `${isoDate}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}${tz}`;
}

export function deduplicateDates<T extends {label: string; date: string}>(rows: T[]): T[] {
  const bySlot = new Map<string, T[]>();
  const order: string[] = [];
  const hasTime = (value: string) => /T\d{2}:\d{2}/.test(value);
  for (const row of rows) {
    const label = row.label.toLowerCase().trim();
    const date = row.date.trim();
    const dayMatch = date.match(/^(\d{4}-\d{2}-\d{2})/);
    const slotKey = dayMatch ? JSON.stringify([label, dayMatch[1]]) : JSON.stringify([label, date]);
    let bucket = bySlot.get(slotKey);
    if (!bucket) {
      bucket = [];
      bySlot.set(slotKey, bucket);
      order.push(slotKey);
    }
    const existingExact = bucket.find(item => item.date.trim() === date);
    if (existingExact) continue;
    if (dayMatch) {
      if (hasTime(date)) {
        const filtered = bucket.filter(item => hasTime(item.date.trim()));
        filtered.push(row);
        bySlot.set(slotKey, filtered);
      } else if (bucket.length === 0) {
        bucket.push(row);
      }
    } else {
      bucket.push(row);
    }
  }
  return order.flatMap(slotKey => bySlot.get(slotKey) ?? []);
}
