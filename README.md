# CronForge

**Discipline: Precision** — Code Olympics Winter Championship 2026.

Cron schedules that survive daylight saving. A cron expression like
`30 2 * * *` names a wall-clock time, and wall clocks lie twice a year:
on spring-forward day 02:30 never happens, and on fall-back day 01:30
happens twice. Most cron libraries pick a behaviour silently, and jobs
run twice, or not at all, and nobody can say why. CronForge makes the
policy explicit, proves it with tests, and fails loudly on everything
else.

## Run it

No dependencies. Node 20+ (the timezone data comes from `Intl`).

```bash
node --test                                   # the whole test suite, one command
node src/cli.js "30 1 * * *" --tz America/New_York --from 2026-10-31T12:00:00Z
node src/cli.js "0 0 13 * FRI" --explain
python3 -m http.server 8000                   # then open index.html for the web UI
```

The CLI prints a plain-words explanation, then the next runs in UTC:

```
$ node src/cli.js "30 1 * * *" --tz America/New_York --from 2026-10-31T12:00:00Z
At 01:30 in America/New_York — during a DST fold, both occurrences run; times inside a DST gap are skipped.
2026-11-01T05:30:00.000Z
2026-11-01T06:30:00.000Z
2026-11-02T06:30:00.000Z
```

## The policy, stated once

- **Gap** (spring forward): the wall-clock time does not exist, so that
  day's run is skipped. `30 2 * * *` in New York does not run on
  8 March 2026; it runs again on 9 March.
- **Fold** (fall back): the wall-clock time exists twice. `--fold`
  decides: `both` (default), `first`, or `second`. Ordinary days are
  unaffected by the policy.
- **Day rule**: when both day-of-month and day-of-week are restricted,
  a day matches if *either* matches — the classic cron OR rule, named
  in `explain()` output so nobody is surprised by `0 0 13 * FRI`.
- **Impossible schedules** (February 30) throw a named error after a
  10-year search instead of looping forever or returning nothing.

## What is supported

Five fields (minute, hour, day-of-month, month, day-of-week), lists,
ranges, steps (`*/15`, `9-17/2`, and Vixie-style `5/15` meaning
5-to-max step 15), month and weekday names, `?` in day fields, `L` for
last day of month, Sunday as both 0 and 7, and the `@daily`-style
aliases. Any IANA time zone, including 30- and 45-minute offsets.

Not supported, on purpose and stated here rather than silently
mis-parsed: seconds fields, `W` (nearest weekday), `5#3` (nth weekday),
and `@reboot`. Each is rejected with a clear error.

## How correctness is argued

`node --test` runs 21 tests in under a second:

- Golden cases for every feature above, with expected instants computed
  by hand from the 2026 DST calendar.
- The two DST traps as first-class tests: gap skip, and all three fold
  policies on the same fall-back morning.
- A hostile-input table of 35 malformed expressions — empty, wrong field
  counts, out-of-range values, zero and negative steps, reversed ranges,
  hex and float impostors, misplaced `?`/`L`, unknown names, non-string
  input — each must throw `CronError`, none may crash or be accepted.
- A seeded property test: 60 random schedules across 6 zones (including
  Chatham's +12:45) × 30 runs, asserting every produced instant actually
  matches the schedule, is minute-aligned, and strictly increasing.

The engine walks local calendar days, not minutes, so even a leap-day
schedule resolves instantly; each wall-clock candidate is converted to
UTC by sampling the zone offset and validating the result back through
`Intl`, which is what makes gap = zero instants and fold = two instants
exact rather than approximate.

## Decisions

- **Zero dependencies.** Timezone rules change by legislation; the
  platform `Intl` data is the freshest source available, and a bundled
  tz database would only go stale. The same `src/cron.js` runs in Node,
  the CLI, and the browser page.
- **Errors name the field.** `minute value 60 out of range 0-59` beats a
  stack trace when a judge feeds hostile input.
- **Explain, don't just compute.** Every answer is preceded by the
  schedule in plain words, including the OR rule and the DST policy, so
  a human can check the machine's understanding before trusting it.

## AI tools

Built with an AI coding assistant (Muse) during the competition window:
the assistant wrote the code and tests from a brief, and every claim in
this README is backed by a test in the suite. The design decisions
above — explicit fold policy, loud failure, zero dependencies — were
the brief, not an afterthought.
