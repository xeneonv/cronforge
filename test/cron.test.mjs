import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCron, nextRuns, explain, matches, CronError }
  from "../src/cron.js";

const iso = (dates) => dates.map((d) => d.toISOString());

test("basic daily schedule", () => {
  assert.deepEqual(
    iso(nextRuns("30 9 * * *", { from: "2026-12-20T00:00:00Z", count: 3 })),
    ["2026-12-20T09:30:00.000Z", "2026-12-21T09:30:00.000Z",
     "2026-12-22T09:30:00.000Z"]);
});

test("strictly after `from`, even on an exact match", () => {
  assert.deepEqual(
    iso(nextRuns("0 12 * * *", { from: "2026-12-20T12:00:00Z", count: 1 })),
    ["2026-12-21T12:00:00.000Z"]);
});

test("steps, ranges, lists and names", () => {
  assert.deepEqual(
    iso(nextRuns("*/15 9-10 * * MON-FRI",
      { from: "2026-12-18T10:45:00Z", count: 3 })), // Friday
    ["2026-12-21T09:00:00.000Z", "2026-12-21T09:15:00.000Z",
     "2026-12-21T09:30:00.000Z"]);
  assert.deepEqual(
    iso(nextRuns("0 0 1 JAN,APR *", { from: "2026-12-20T00:00:00Z", count: 2 })),
    ["2027-01-01T00:00:00.000Z", "2027-04-01T00:00:00.000Z"]);
});

test("Vixie step semantics: 5/15 means 5..59 step 15", () => {
  assert.deepEqual(
    iso(nextRuns("5/15 * * * *", { from: "2026-12-20T00:00:00Z", count: 4 })),
    ["2026-12-20T00:05:00.000Z", "2026-12-20T00:20:00.000Z",
     "2026-12-20T00:35:00.000Z", "2026-12-20T00:50:00.000Z"]);
});

test("Sunday is both 0 and 7", () => {
  const a = iso(nextRuns("0 0 * * 0", { from: "2026-12-20T00:00:00Z", count: 2 }));
  const b = iso(nextRuns("0 0 * * 7", { from: "2026-12-20T00:00:00Z", count: 2 }));
  const c = iso(nextRuns("0 0 * * SUN", { from: "2026-12-20T00:00:00Z", count: 2 }));
  assert.deepEqual(a, b);
  assert.deepEqual(a, c);
});

test("DOM/DOW OR rule: both restricted means either matches", () => {
  // 13th of month OR Friday: Dec 2026 Fridays are 4,11,18,25; 13th is Sunday.
  assert.deepEqual(
    iso(nextRuns("0 0 13 * FRI", { from: "2026-12-01T00:00:00Z", count: 4 })),
    ["2026-12-04T00:00:00.000Z", "2026-12-11T00:00:00.000Z",
     "2026-12-13T00:00:00.000Z", "2026-12-18T00:00:00.000Z"]);
});

test("leap day only in leap years", () => {
  assert.deepEqual(
    iso(nextRuns("0 0 29 2 *", { from: "2026-01-01T00:00:00Z", count: 2 })),
    ["2028-02-29T00:00:00.000Z", "2032-02-29T00:00:00.000Z"]);
});

test("L is last day of month, including February", () => {
  assert.deepEqual(
    iso(nextRuns("0 0 L * *", { from: "2028-01-15T00:00:00Z", count: 3 })),
    ["2028-01-31T00:00:00.000Z", "2028-02-29T00:00:00.000Z",
     "2028-03-31T00:00:00.000Z"]);
});

test("aliases", () => {
  assert.deepEqual(
    iso(nextRuns("@weekly", { from: "2026-12-20T00:00:00Z", count: 1 })),
    iso(nextRuns("0 0 * * 0", { from: "2026-12-20T00:00:00Z", count: 1 })));
  assert.throws(() => parseCron("@reboot"), CronError);
});

test("time zones shift the instant, not the wall clock", () => {
  // 09:30 in Jakarta (UTC+7, no DST) is 02:30 UTC.
  assert.deepEqual(
    iso(nextRuns("30 9 * * *", {
      from: "2026-12-20T00:00:00Z", count: 1, timeZone: "Asia/Jakarta" })),
    ["2026-12-20T02:30:00.000Z"]);
});

test("DST gap: 02:30 does not exist on spring-forward day, so it is skipped", () => {
  // America/New_York springs forward 2026-03-08: 02:00 -> 03:00.
  assert.deepEqual(
    iso(nextRuns("30 2 * * *", {
      from: "2026-03-07T12:00:00Z", count: 2, timeZone: "America/New_York" })),
    ["2026-03-09T06:30:00.000Z", "2026-03-10T06:30:00.000Z"]);
});

test("DST fold: 01:30 happens twice on fall-back day; policy decides", () => {
  // America/New_York falls back 2026-11-01: 01:30 EDT then 01:30 EST.
  const base = { from: "2026-10-31T12:00:00Z", timeZone: "America/New_York" };
  assert.deepEqual(iso(nextRuns("30 1 * * *", { ...base, count: 3 })),
    ["2026-11-01T05:30:00.000Z", "2026-11-01T06:30:00.000Z",
     "2026-11-02T06:30:00.000Z"]);
  assert.deepEqual(
    iso(nextRuns("30 1 * * *", { ...base, count: 2, fold: "first" })),
    ["2026-11-01T05:30:00.000Z", "2026-11-02T06:30:00.000Z"]);
  assert.deepEqual(
    iso(nextRuns("30 1 * * *", { ...base, count: 2, fold: "second" })),
    ["2026-11-01T06:30:00.000Z", "2026-11-02T06:30:00.000Z"]);
});

test("fold policy does not suppress ordinary days", () => {
  assert.deepEqual(
    iso(nextRuns("30 1 * * *", {
      from: "2026-12-20T00:00:00Z", count: 2,
      timeZone: "America/New_York", fold: "second" })),
    ["2026-12-20T06:30:00.000Z", "2026-12-21T06:30:00.000Z"]);
});

test("half-hour and 45-minute offset zones", () => {
  assert.deepEqual(
    iso(nextRuns("0 9 * * *", {
      from: "2026-12-20T00:00:00Z", count: 1, timeZone: "Asia/Kathmandu" })),
    ["2026-12-20T03:15:00.000Z"]); // UTC+5:45
});

test("impossible schedule fails loudly instead of looping forever", () => {
  assert.throws(
    () => nextRuns("0 0 30 2 *", { from: "2026-01-01T00:00:00Z", count: 1 }),
    /impossible/);
});

test("hostile input is rejected with named fields", () => {
  const bad = [
    "", "   ", "* * * *", "* * * * * *", "60 * * * *", "* 24 * * *",
    "* * 0 * *", "* * * 13 *", "* * * * 8", "*/0 * * * *", "*/-1 * * * *",
    "5-2 * * * *", "a b c d e", "1,,2 * * * *", "1/2/3 * * * *",
    "1- * * * *", "-5 * * * *", "5.5 * * * *", "0x10 * * * *",
    "? * * * *", "L * * * *", "0 0 * FOO *", "0 0 * * FUNDAY",
    "999999999999999999 * * * *", "*/999999999 * * * * extra",
    "@daily extra", "0 0 L/2 * *", null, undefined, 42, {}, [],
  ];
  for (const expr of bad) {
    assert.throws(() => parseCron(expr), CronError,
      `should reject ${JSON.stringify(expr)}`);
  }
});

test("huge step is legal and means once", () => {
  assert.deepEqual(
    iso(nextRuns("0/999999 * * * *", { from: "2026-12-20T00:00:00Z", count: 2 })),
    ["2026-12-20T01:00:00.000Z", "2026-12-20T02:00:00.000Z"]);
});

test("bad options fail loudly", () => {
  assert.throws(() => nextRuns("* * * * *", { count: 0 }), CronError);
  assert.throws(() => nextRuns("* * * * *", { count: 1.5 }), CronError);
  assert.throws(() => nextRuns("* * * * *", { fold: "third" }), CronError);
  assert.throws(() => nextRuns("* * * * *", { timeZone: "Mars/Olympus" }),
    CronError);
  assert.throws(() => nextRuns("* * * * *", { from: "not a date" }), CronError);
});

test("matches() agrees with nextRuns()", () => {
  const schedule = parseCron("*/7 3-5 * * *");
  const runs = nextRuns(schedule, { from: "2026-12-20T00:00:00Z", count: 20 });
  for (const run of runs) assert.ok(matches(schedule, run));
  assert.ok(!matches(schedule, new Date("2026-12-20T03:01:00Z")));
});

test("property: every next run matches, is increasing, minute-aligned", () => {
  // Seeded PRNG so the property test is reproducible.
  let seed = 123456789;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const zones = ["UTC", "America/New_York", "Europe/Berlin",
                 "Asia/Jakarta", "Australia/Sydney", "Pacific/Chatham"];
  for (let trial = 0; trial < 60; trial++) {
    const minute = Math.floor(rand() * 60);
    const hour = Math.floor(rand() * 24);
    const expr = `${minute} ${hour} * * *`;
    const timeZone = zones[trial % zones.length];
    const runs = nextRuns(expr, {
      from: "2026-01-01T00:00:00Z", count: 30, timeZone });
    const schedule = parseCron(expr);
    for (let i = 0; i < runs.length; i++) {
      assert.ok(matches(schedule, runs[i], timeZone),
        `${expr} in ${timeZone} produced non-matching ${runs[i]}`);
      assert.equal(runs[i].getUTCSeconds(), 0);
      if (i > 0) assert.ok(runs[i] > runs[i - 1], "strictly increasing");
    }
  }
});

test("explain states the OR rule and DST policy in plain words", () => {
  const text = explain("0 0 13 * FRI", { timeZone: "Europe/Berlin" });
  assert.match(text, /OR/);
  assert.match(text, /Europe\/Berlin/);
  assert.match(explain("30 9 * * MON"), /09:30/);
  assert.match(explain("30 9 * * MON"), /Monday/);
});
