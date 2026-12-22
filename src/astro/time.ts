/** Europe/London wall-clock time, using the browser's own time zone data. */
const ZONE = 'Europe/London';

export interface WallTime { year: number; month: number; day: number; hour: number; minute: number }

const partsFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

function fields(date: Date): Record<string, number> {
  return Object.fromEntries(partsFormat.formatToParts(date).map((p) => [p.type, Number(p.value)]));
}

export function toLondon(date: Date): WallTime {
  const f = fields(date);
  return { year: f.year, month: f.month, day: f.day, hour: f.hour, minute: f.minute };
}

/** Minutes London is ahead of UTC at this instant: 0 for GMT, 60 for BST. */
export function londonOffset(date: Date): number {
  const f = fields(date);
  const asUtc = Date.UTC(f.year, f.month - 1, f.day, f.hour, f.minute, f.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

export const zoneName = (date: Date) => (londonOffset(date) === 60 ? 'BST' : 'GMT');

export interface Resolved {
  date: Date;
  /** `gap`: skipped when clocks go forward. `repeated`: happens twice when clocks go back. */
  kind: 'normal' | 'gap' | 'repeated';
  /** For a repeated time, the second (GMT) occurrence. */
  second?: Date;
}

export function fromLondon(w: WallTime): Resolved {
  const naive = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);
  // Try both offsets London uses and keep those that read back as the requested time.
  const hits = [60, 0]
    .map((offset) => ({ offset, date: new Date(naive - offset * 60000) }))
    .filter(({ offset, date }) => londonOffset(date) === offset)
    .map(({ date }) => date);
  if (hits.length === 2) return { date: hits[0], kind: 'repeated', second: hits[1] };
  if (hits.length === 1) return { date: hits[0], kind: 'normal' };
  // Skipped hour: carry on as if the clock had not moved, so 01:30 becomes 02:30 BST.
  return { date: new Date(naive), kind: 'gap' };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Value for <input type="datetime-local">. */
export function toInputValue(date: Date): string {
  const w = toLondon(date);
  return `${w.year}-${pad(w.month)}-${pad(w.day)}T${pad(w.hour)}:${pad(w.minute)}`;
}

export function parseInputValue(value: string): WallTime | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(value);
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1).map(Number);
  return { year, month, day, hour, minute };
}

const longFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const clockFormat = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const formatLondon = (date: Date) => `${longFormat.format(date)} ${zoneName(date)}`;
export const formatClock = (date: Date) => clockFormat.format(date);
