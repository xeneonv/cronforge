// CronForge core: a cron parser and next-run engine that treats
// daylight-saving gaps and folds as first-class, explicit policy
// instead of silent surprises. Zero dependencies; timezone math
// comes from the platform Intl implementation.

export class CronError extends Error {
  constructor(message, field = null, position = null) {
    super(message);
    this.name = "CronError";
    this.field = field;
    this.position = position;
  }
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
                 jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const DAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

const FIELDS = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "day-of-month", min: 1, max: 31 },
  { name: "month", min: 1, max: 12, names: MONTHS },
  { name: "day-of-week", min: 0, max: 7, names: DAYS },
];

const ALIASES = {
  "@yearly": "0 0 1 1 *", "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *", "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *", "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
};

function valueOf(token, spec) {
  const lower = token.toLowerCase();
  if (spec.names && lower in spec.names) return spec.names[lower];
  if (!/^\d+$/.test(token)) {
    throw new CronError(
      `invalid value "${token}" in ${spec.name} field`, spec.name);
  }
  const n = Number(token);
  if (n < spec.min || n > spec.max) {
    throw new CronError(
      `${spec.name} value ${n} out of range ${spec.min}-${spec.max}`,
      spec.name);
  }
  return n;
}

// Parse one field into a Set of allowed values plus flags the
// matcher needs (restricted = not "*"; lastDay = "L" in day-of-month).
function parseField(text, spec) {
  const values = new Set();
  let lastDay = false;
  if (text === "") throw new CronError(`empty ${spec.name} field`, spec.name);
  for (const part of text.split(",")) {
    if (part === "") {
      throw new CronError(`empty list item in ${spec.name} field`, spec.name);
    }
    const [rangePart, stepPart, ...extra] = part.split("/");
    if (extra.length > 0) {
      throw new CronError(`too many "/" in "${part}"`, spec.name);
    }
    let step = 1;
    if (stepPart !== undefined) {
      if (!/^\d+$/.test(stepPart) || Number(stepPart) === 0) {
        throw new CronError(
          `step must be a positive integer in "${part}"`, spec.name);
      }
      step = Number(stepPart);
    }
    let lo, hi;
    if (rangePart === "*") {
      lo = spec.min; hi = spec.max;
    } else if (rangePart === "?") {
      if (spec.name !== "day-of-month" && spec.name !== "day-of-week") {
        throw new CronError(`"?" is only allowed in day fields`, spec.name);
      }
      lo = spec.min; hi = spec.max;
    } else if (rangePart.toUpperCase() === "L" &&
               spec.name === "day-of-month") {
      if (stepPart !== undefined) {
        throw new CronError(`"L" does not take a step`, spec.name);
      }
      lastDay = true;
      continue;
    } else if (rangePart.includes("-")) {
      const [a, b, ...rest] = rangePart.split("-");
      if (rest.length > 0 || a === "" || b === "") {
        throw new CronError(`malformed range "${rangePart}"`, spec.name);
      }
      lo = valueOf(a, spec); hi = valueOf(b, spec);
      if (lo > hi) {
        throw new CronError(
          `range start ${lo} is after range end ${hi} in ${spec.name}`,
          spec.name);
      }
    } else {
      lo = valueOf(rangePart, spec);
      // "5/15" means 5..max step 15 in Vixie cron; keep that meaning.
      hi = stepPart !== undefined ? spec.max : lo;
    }
    for (let v = lo; v <= hi; v += step) {
      // Sunday is both 0 and 7; normalise to 0.
      values.add(spec.name === "day-of-week" && v === 7 ? 0 : v);
    }
  }
  return { values, restricted: text !== "*" && text !== "?", lastDay };
}

export function parseCron(expression) {
  if (typeof expression !== "string") {
    throw new CronError("cron expression must be a string");
  }
  let text = expression.trim().replace(/\s+/g, " ");
  if (text === "") throw new CronError("cron expression is empty");
  if (text.startsWith("@")) {
    const alias = ALIASES[text.toLowerCase()];
    if (!alias) throw new CronError(`unknown alias "${text}"`);
    text = alias;
  }
  const parts = text.split(" ");
  if (parts.length !== 5) {
    throw new CronError(
      `expected 5 fields (minute hour day-of-month month day-of-week), ` +
      `got ${parts.length}`);
  }
  const parsed = parts.map((p, i) => parseField(p, FIELDS[i]));
  return {
    expression: text,
    minute: parsed[0], hour: parsed[1], dayOfMonth: parsed[2],
    month: parsed[3], dayOfWeek: parsed[4],
  };
}

const formatters = new Map();
function formatterFor(timeZone) {
  if (!formatters.has(timeZone)) {
    try {
      formatters.set(timeZone, new Intl.DateTimeFormat("en-US", {
        timeZone, hourCycle: "h23", weekday: "short",
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit",
      }));
    } catch {
      throw new CronError(`unknown time zone "${timeZone}"`);
    }
  }
  return formatters.get(timeZone);
}

const WEEKDAY_NUM = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function localParts(date, timeZone = "UTC") {
  const out = {};
  for (const part of formatterFor(timeZone).formatToParts(date)) {
    if (part.type !== "literal") out[part.type] = part.value;
  }
  return {
    year: Number(out.year), month: Number(out.month),
    day: Number(out.day), hour: Number(out.hour) % 24,
    minute: Number(out.minute), second: Number(out.second),
    weekday: WEEKDAY_NUM[out.weekday],
  };
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function matches(schedule, date, timeZone = "UTC") {
  const p = localParts(date, timeZone);
  if (!schedule.minute.values.has(p.minute)) return false;
  if (!schedule.hour.values.has(p.hour)) return false;
  if (!schedule.month.values.has(p.month)) return false;
  const domMatch = schedule.dayOfMonth.values.has(p.day) ||
    (schedule.dayOfMonth.lastDay &&
     p.day === daysInMonth(p.year, p.month));
  const dowMatch = schedule.dayOfWeek.values.has(p.weekday);
  // The classic cron rule everyone gets wrong: when BOTH day fields
  // are restricted, a day matches if EITHER matches (OR, not AND).
  if (schedule.dayOfMonth.restricted && schedule.dayOfWeek.restricted) {
    return domMatch || dowMatch;
  }
  if (schedule.dayOfMonth.restricted) return domMatch;
  if (schedule.dayOfWeek.restricted) return dowMatch;
  return true;
}

// Convert a local wall-clock minute to the UTC instant(s) it
// denotes in a zone: zero inside a DST gap, two inside a fold,
// one otherwise. Sampling the zone offset around the target and
// validating each candidate against Intl keeps this exact.
function offsetMs(date, timeZone) {
  const p = localParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return asUtc - Math.floor(date.getTime() / 60000) * 60000;
}

function wallClockInstants(year, month, day, hour, minute, timeZone) {
  const target = Date.UTC(year, month - 1, day, hour, minute);
  const found = new Set();
  for (const sampleShift of [-12 * 3600000, 0, 12 * 3600000]) {
    const offset = offsetMs(new Date(target + sampleShift), timeZone);
    const candidate = target - offset;
    const p = localParts(new Date(candidate), timeZone);
    if (p.year === year && p.month === month && p.day === day &&
        p.hour === hour && p.minute === minute) {
      found.add(candidate);
    }
  }
  return [...found].sort((a, b) => a - b);
}

export function nextRuns(expression, options = {}) {
  const {
    from = new Date(), count = 5, timeZone = "UTC", fold = "both",
  } = options;
  if (!["both", "first", "second"].includes(fold)) {
    throw new CronError(`fold policy must be "both", "first" or "second"`);
  }
  if (!Number.isInteger(count) || count < 1 || count > 1000) {
    throw new CronError("count must be an integer between 1 and 1000");
  }
  const start = from instanceof Date ? from : new Date(from);
  if (Number.isNaN(start.getTime())) {
    throw new CronError("`from` is not a valid date");
  }
  formatterFor(timeZone); // validate zone eagerly, fail loudly
  const schedule = typeof expression === "string"
    ? parseCron(expression) : expression;

  const hours = [...schedule.hour.values].sort((a, b) => a - b);
  const minutes = [...schedule.minute.values].sort((a, b) => a - b);
  const startLocal = localParts(start, timeZone);
  // Walk local calendar days; start one day early so a fold's
  // second occurrence near midnight is never missed.
  let dayCursor = Date.UTC(startLocal.year, startLocal.month - 1,
                           startLocal.day) - 86400000;
  const dayLimit = dayCursor + 10 * 366 * 86400000;
  const results = [];

  while (dayCursor <= dayLimit) {
    const d = new Date(dayCursor);
    const year = d.getUTCFullYear(), month = d.getUTCMonth() + 1;
    const day = d.getUTCDate(), weekday = d.getUTCDay();
    dayCursor += 86400000;
    if (!schedule.month.values.has(month)) continue;
    const domMatch = schedule.dayOfMonth.values.has(day) ||
      (schedule.dayOfMonth.lastDay && day === daysInMonth(year, month));
    const dowMatch = schedule.dayOfWeek.values.has(weekday);
    const dayMatches =
      schedule.dayOfMonth.restricted && schedule.dayOfWeek.restricted
        ? domMatch || dowMatch
        : schedule.dayOfMonth.restricted ? domMatch
        : schedule.dayOfWeek.restricted ? dowMatch : true;
    if (!dayMatches) continue;
    for (const hour of hours) {
      for (const minute of minutes) {
        const instants = wallClockInstants(
          year, month, day, hour, minute, timeZone);
        const kept = fold === "both" ? instants
          : fold === "first" ? instants.slice(0, 1)
          : instants.slice(-1);
        for (const t of kept) {
          if (t > start.getTime()) results.push(new Date(t));
        }
      }
    }
    // One extra day of buffer guarantees ordering across zones
    // whose offset shifts at midnight.
    if (results.length >= count &&
        dayCursor > results[count - 1].getTime() + 86400000) break;
  }
  results.sort((a, b) => a - b);
  const unique = results.filter(
    (d, i) => i === 0 || d.getTime() !== results[i - 1].getTime());
  if (unique.length < count) {
    throw new CronError(
      `only ${unique.length} run(s) found in the next 10 years; ` +
      `the schedule may be impossible (e.g. February 30)`);
  }
  return unique.slice(0, count);
}

const MONTH_NAMES = ["January", "February", "March", "April", "May",
  "June", "July", "August", "September", "October", "November", "December"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday",
  "Thursday", "Friday", "Saturday"];

function describeSet(field, names = null, pad = false) {
  const vals = [...field.values].sort((a, b) => a - b);
  const fmt = (v) => names ? names[v] : (pad ? String(v).padStart(2, "0") : v);
  if (vals.length === 1) return fmt(vals[0]);
  return vals.map(fmt).join(", ");
}

export function explain(expression, options = {}) {
  const { timeZone = "UTC", fold = "both" } = options;
  const s = typeof expression === "string" ? parseCron(expression) : expression;
  const bits = [];
  const everyMinute = s.minute.values.size === 60;
  const everyHour = s.hour.values.size === 24;
  if (everyMinute && everyHour) bits.push("Every minute");
  else if (everyMinute) bits.push(`Every minute of hour ${describeSet(s.hour)}`);
  else if (everyHour) bits.push(`At minute ${describeSet(s.minute)} of every hour`);
  else {
    const times = [];
    for (const h of [...s.hour.values].sort((a, b) => a - b)) {
      for (const m of [...s.minute.values].sort((a, b) => a - b)) {
        times.push(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
      }
    }
    bits.push(times.length <= 6
      ? `At ${times.join(", ")}`
      : `At ${times.length} times a day (first ${times[0]}, last ${times.at(-1)})`);
  }
  if (s.dayOfMonth.lastDay) bits.push("on the last day of the month");
  else if (s.dayOfMonth.restricted) {
    bits.push(`on day ${describeSet(s.dayOfMonth)} of the month`);
  }
  if (s.month.restricted) {
    bits.push(`in ${describeSet(s.month, [null, ...MONTH_NAMES])}`);
  }
  if (s.dayOfWeek.restricted) {
    bits.push(`on ${describeSet(s.dayOfWeek, DAY_NAMES)}`);
  }
  if (s.dayOfMonth.restricted && s.dayOfWeek.restricted) {
    bits.push("(day-of-month OR day-of-week, per the classic cron rule)");
  }
  bits.push(`in ${timeZone}`);
  if (fold === "first") {
    bits.push("— during a DST fold, only the first occurrence runs");
  } else if (fold === "second") {
    bits.push("— during a DST fold, only the second occurrence runs");
  } else {
    bits.push("— during a DST fold, both occurrences run; " +
              "times inside a DST gap are skipped");
  }
  return bits.join(" ") + ".";
}
