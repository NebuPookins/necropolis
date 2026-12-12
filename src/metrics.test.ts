import { describe, it, expect } from 'vitest';
import { computeDeadness, computeSparkPotential, fmtAgo, fmtDate, localDateString, parseManualDate, resolveLastActivity } from './metrics';

const MS_PER_DAY = 86400000;
const NOW = 1_700_000_000_000;
const msAgo = (days: number) => NOW - days * MS_PER_DAY;

function user(myMsgCount: number, myLastMsgDaysAgo: number) {
  return { myMsgCount, myLastMsg: msAgo(myLastMsgDaysAgo) };
}

describe('computeSparkPotential ranking', () => {
  it('longer silence ranks higher when volume and care are equal', () => {
    const recent = computeSparkPotential(user(5, 10), undefined, NOW);
    const distant = computeSparkPotential(user(5, 60), undefined, NOW);
    expect(distant.score).toBeGreaterThan(recent.score);
  });

  it('10 messages / 2mo silence ranks above a billion messages / 1mo silence', () => {
    const a = computeSparkPotential(user(1_000_000_000, 30), undefined, NOW);
    const b = computeSparkPotential(user(10, 60), undefined, NOW);
    expect(b.score).toBeGreaterThan(a.score);
  });

  it('234 messages / 61 days ranks above 810 messages / 53 days (longer silence despite lower volume)', () => {
    const a = computeSparkPotential(user(810, 53), undefined, NOW);
    const b = computeSparkPotential(user(234, 61), undefined, NOW);
    expect(b.score).toBeGreaterThan(a.score);
  });
});

describe('localDateString', () => {
  it('uses the local calendar date late in the evening', () => {
    expect(localDateString(new Date(2026, 9, 2, 23, 30).getTime())).toBe('2026-10-02');
  });

  it('uses the local calendar date early in the morning', () => {
    expect(localDateString(new Date(2026, 0, 5, 0, 30).getTime())).toBe('2026-01-05');
  });
});

describe('resolveLastActivity', () => {
  const isoDaysAgo = (days: number) => new Date(msAgo(days)).toISOString();

  it('uses the manual date when it is newer than the last exported message', () => {
    expect(resolveLastActivity(isoDaysAgo(5), msAgo(40))).toEqual({ at: msAgo(5), source: 'manual' });
  });

  it('uses the last exported message when it is newer than a stale manual date', () => {
    expect(resolveLastActivity(isoDaysAgo(200), msAgo(3))).toEqual({ at: msAgo(3), source: 'export' });
  });

  it('falls back to the exported message when the manual date is missing or invalid', () => {
    expect(resolveLastActivity(null, msAgo(3))).toEqual({ at: msAgo(3), source: 'export' });
    expect(resolveLastActivity('not a date', msAgo(3))).toEqual({ at: msAgo(3), source: 'export' });
  });

  it('uses the manual date when there are no exported messages', () => {
    expect(resolveLastActivity(isoDaysAgo(5), null)).toEqual({ at: msAgo(5), source: 'manual' });
  });

  it('is null with no activity at all', () => {
    expect(resolveLastActivity(undefined, null)).toBeNull();
  });
});

describe('stale manual activity dates', () => {
  const server = {
    id: '1', name: 's', myLastMsg: msAgo(3), myFirstMsg: msAgo(300), myMsgCount: 50, channelCount: 1,
  };
  const staleManual = { manualActivityAt: new Date(msAgo(200)).toISOString() };

  it('do not make a server with newer exported messages look deader', () => {
    expect(computeDeadness(server, staleManual, NOW)).toBe(computeDeadness(server, undefined, NOW));
  });

  it('do not inflate spark potential for a user with newer exported messages', () => {
    const u = user(5, 3);
    expect(computeSparkPotential(u, staleManual, NOW).score)
      .toBe(computeSparkPotential(u, undefined, NOW).score);
  });
});

describe('manual date-only values', () => {
  it('mean local midnight of that calendar day', () => {
    expect(parseManualDate('2026-12-05')).toBe(new Date(2026, 11, 5).getTime());
  });

  it('accept full timestamps and reject missing or invalid values', () => {
    expect(parseManualDate('2026-12-05T10:00:00.000Z')).toBe(Date.parse('2026-12-05T10:00:00.000Z'));
    expect(parseManualDate(null)).toBeNull();
    expect(parseManualDate('')).toBeNull();
    expect(parseManualDate('not a date')).toBeNull();
    expect(parseManualDate('2026-02-31')).toBeNull();
  });

  it('keep years before 100 literal', () => {
    expect(new Date(parseManualDate('0026-12-05') ?? NaN).getFullYear()).toBe(26);
  });

  it('set to today in the evening reads as today, displayed as the same date', () => {
    const evening = new Date(2026, 11, 5, 21, 0).getTime();
    const last = resolveLastActivity(localDateString(evening), null);
    expect(last).not.toBeNull();
    expect(fmtDate(last?.at)).toBe('2026-12-05');
    expect(fmtAgo(last?.at, evening)).toBe('today');
  });
});

describe('fmtDate', () => {
  it('shows the local calendar date of a late-evening message', () => {
    expect(fmtDate(new Date(2026, 9, 2, 23, 30).getTime())).toBe('2026-10-02');
  });

  it('shows a dash when there is no date', () => {
    expect(fmtDate(null)).toBe('—');
  });
});

describe('computeSparkPotential not-found penalty', () => {
  const day = (d: number, h = 0) => new Date(2026, 5, d, h).getTime();
  const now = day(20, 12);
  const isNotFound = (r: { factors: { label: string }[] }) => r.factors.some(f => f.label === 'not-found');

  it('zeroes the score for a recent failed search with no later activity', () => {
    const r = computeSparkPotential({ myMsgCount: 5, myLastMsg: day(1, 12) }, { lastSearchedNotFoundAt: '2026-06-10' }, now);
    expect(r.score).toBe(0);
    expect(isNotFound(r)).toBe(true);
  });

  it('is lifted by an exported message on a later day than the failed search', () => {
    const r = computeSparkPotential({ myMsgCount: 5, myLastMsg: day(11, 9) }, { lastSearchedNotFoundAt: '2026-06-10' }, now);
    const noSearch = computeSparkPotential({ myMsgCount: 5, myLastMsg: day(11, 9) }, undefined, now);
    expect(r.score).toBe(noSearch.score);
    expect(isNotFound(r)).toBe(false);
  });

  it('is lifted by a manual check-in on a later day than the failed search', () => {
    const r = computeSparkPotential(
      { myMsgCount: 5, myLastMsg: null },
      { lastSearchedNotFoundAt: '2026-06-10', manualActivityAt: '2026-06-11' },
      now,
    );
    expect(r.score).toBeGreaterThan(0);
    expect(isNotFound(r)).toBe(false);
  });

  it('stays in place for activity on the same day as the failed search', () => {
    const r = computeSparkPotential({ myMsgCount: 5, myLastMsg: day(10, 23) }, { lastSearchedNotFoundAt: '2026-06-10' }, now);
    expect(r.score).toBe(0);
  });
});
