import { describe, expect, it } from 'vitest';
import { deduplicateDates, parseFallbackDate, parseFallbackDateTime } from '../services/dateUtils.js';

describe('date helpers', () => {
  it.each([['15/09/2026', '2026-09-15'], ['06 Aug 2025', '2025-08-06'], ['Extended to 20 Sep 2026', '2026-09-20']])('parses %s', (input, expected) => {
    expect(parseFallbackDate(input)).toBe(expected);
  });
  it.each(['01/2026', '13/2026', ' 1/2026 '])('rejects incomplete numeric date %s', input => {
    expect(parseFallbackDate(input)).toBe('');
  });
  it.each(['December 2025', 'Deadline: December 2025'])('rejects dates without an explicit day: %s', input => {
    expect(parseFallbackDate(input)).toBe('');
  });
  it('uses the last explicit date in revised text', () => {
    expect(parseFallbackDate('Originally 5th September 2026, revised to 20th September 2026')).toBe('2026-09-20');
  });
  it('deduplicates normalized labels and dates', () => {
    expect(deduplicateDates([{label:' Last Date ', date:'2026-09-15'}, {label:'last date', date:' 2026-09-15 '}])).toHaveLength(1);
  });
  it('preserves time-of-day cutoffs in IST and retains timed entries over untimed ones', () => {
    expect(parseFallbackDateTime('31 Dec 2026 5:00 PM IST')).toBe('2026-12-31T17:00:00+05:30');
    expect(parseFallbackDateTime('31 Dec 2026 (11:59 PM)')).toBe('2026-12-31T23:59:00+05:30');
    expect(parseFallbackDateTime('31 Dec 2026 (up to 6:00 PM)')).toBe('2026-12-31T18:00:00+05:30');
    expect(parseFallbackDateTime('31 Dec 2026')).toBe('2026-12-31');
    expect(deduplicateDates([
      { label: 'Last Date', date: '2026-12-31' },
      { label: 'Last date', date: '2026-12-31T18:00:00+05:30' },
    ])).toEqual([{ label: 'Last date', date: '2026-12-31T18:00:00+05:30' }]);
  });
});
