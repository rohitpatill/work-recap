// Dates are entered and shown in the machine's local time. Transcripts store
// UTC, so every comparison happens on epoch milliseconds.

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HOUR_MS = 3600000;

export const WHEN_HELP =
  'Use YYYY-MM-DD, YYYY-MM-DDTHH:MM, today, yesterday, 7d (days ago), 12h (hours ago), ' +
  'week (this Monday), month (the 1st), a weekday (monday) or last-<weekday> (last-sunday).';

const pad = (n) => String(n).padStart(2, '0');
const atDay = (d, shift, end) =>
  end
    ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift, 23, 59, 59, 999)
    : new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift);

function weekdayIndex(name) {
  if (name.length < 3) return -1;
  return WEEKDAYS.findIndex((day) => day.startsWith(name));
}

/** Turns one --from or --to value into a Date. `end` picks the end of a whole day. */
export function parseWhen(text, now, end) {
  const value = String(text).trim().toLowerCase();
  if (value === 'now') return new Date(now);
  if (value === 'today') return atDay(now, 0, end);
  if (value === 'yesterday') return atDay(now, -1, end);
  if (value === 'week') return atDay(now, -((now.getDay() + 6) % 7), end);
  if (value === 'month') return end ? atDay(now, 0, true) : new Date(now.getFullYear(), now.getMonth(), 1);

  let match = /^(\d+)d$/.exec(value);
  if (match) return atDay(now, -Number(match[1]), end);
  match = /^(\d+)h$/.exec(value);
  if (match) return new Date(now.getTime() - Number(match[1]) * HOUR_MS);

  match = /^(last-)?([a-z]+)$/.exec(value);
  if (match && weekdayIndex(match[2]) !== -1) {
    let back = (now.getDay() - weekdayIndex(match[2]) + 7) % 7;
    if (match[1] && back === 0) back = 7;
    return atDay(now, -back, end);
  }

  match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) return atDay(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])), 0, end);

  if (/^\d{4}-\d{2}-\d{2}[t ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(z|[+-]\d{2}:?\d{2})?$/.test(value)) {
    const parsed = new Date(value.replace(' ', 't').toUpperCase());
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  throw new Error(`Cannot read the date "${text}". ${WHEN_HELP}`);
}

export function resolveRange(from, to, now = new Date()) {
  if (!from) throw new Error(`--from is required. ${WHEN_HELP}`);
  const start = parseWhen(from, now, false);
  const finish = to ? parseWhen(to, now, true) : new Date(now);
  if (start > finish) throw new Error(`The range starts (${fmtStamp(start)}) after it ends (${fmtStamp(finish)}).`);
  return { fromMs: start.getTime(), toMs: finish.getTime() };
}

export const dayKey = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const weekdayOf = (ms) => WEEKDAYS[new Date(ms).getDay()].slice(0, 3).replace(/^./, (c) => c.toUpperCase());

export const fmtDay = (ms) => {
  const d = new Date(ms);
  return `${weekdayOf(ms)} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

export const fmtStamp = (ms) => {
  const d = new Date(ms);
  return `${weekdayOf(ms)} ${d.getDate()} ${MONTHS[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const tzLabel = (ms) => {
  const minutes = -new Date(ms).getTimezoneOffset();
  const abs = Math.abs(minutes);
  return `UTC${minutes < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
};

export const fmtDuration = (ms) => {
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${pad(minutes % 60)}m`;
};

/** Every local day from the range start to its end, so quiet days show too. */
export function daysBetween(fromMs, toMs) {
  const keys = [];
  const cursor = new Date(fromMs);
  cursor.setHours(12, 0, 0, 0);
  while (dayKey(cursor.getTime()) <= dayKey(toMs)) {
    keys.push(dayKey(cursor.getTime()));
    cursor.setDate(cursor.getDate() + 1);
  }
  return keys;
}
