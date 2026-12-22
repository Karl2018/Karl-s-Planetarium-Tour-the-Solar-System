import { describe, expect, it } from 'vitest';
import { fromLondon, londonOffset, parseInputValue, toInputValue, zoneName } from '../src/astro/time';

const at = (s: string) => fromLondon(parseInputValue(s)!);

describe('Europe/London clock changes (2026: forward 29 March, back 25 October)', () => {
  it('uses GMT in winter and BST in summer', () => {
    expect(at('2026-12-22T20:00').date.toISOString()).toBe('2026-12-22T20:00:00.000Z');
    expect(at('2026-07-01T20:00').date.toISOString()).toBe('2026-07-01T19:00:00.000Z');
    expect(zoneName(new Date('2026-07-01T12:00:00Z'))).toBe('BST');
  });
  it('switches at exactly 01:00 UTC', () => {
    expect(londonOffset(new Date('2026-03-29T00:59:59Z'))).toBe(0);
    expect(londonOffset(new Date('2026-03-29T01:00:00Z'))).toBe(60);
    expect(londonOffset(new Date('2026-10-25T00:59:59Z'))).toBe(60);
    expect(londonOffset(new Date('2026-10-25T01:00:00Z'))).toBe(0);
  });
  it('moves a skipped time forward an hour', () => {
    const r = at('2026-03-29T01:30');
    expect(r.kind).toBe('gap');
    expect(toInputValue(r.date)).toBe('2026-03-29T02:30');
  });
  it('offers both versions of a repeated time', () => {
    const r = at('2026-10-25T01:30');
    expect(r.kind).toBe('repeated');
    expect(r.date.toISOString()).toBe('2026-10-25T00:30:00.000Z');
    expect(r.second!.toISOString()).toBe('2026-10-25T01:30:00.000Z');
  });
  it('round-trips every hour of a year', () => {
    for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += 3600000) {
      const r = at(toInputValue(new Date(t)));
      expect([r.date.getTime(), r.second?.getTime()]).toContain(t);
    }
  });
});
