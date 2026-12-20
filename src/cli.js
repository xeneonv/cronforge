#!/usr/bin/env node
// CronForge CLI: cronforge "<expr>" [--tz Zone] [--fold both|first|second]
//                [--count N] [--from ISO] [--explain]
import { nextRuns, explain, CronError } from "./cron.js";

const args = process.argv.slice(2);
const opts = { timeZone: "UTC", fold: "both", count: 5 };
let expression = null;
let explainOnly = false;

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  const take = (name) => {
    if (i + 1 >= args.length) throw new CronError(`${name} needs a value`);
    return args[++i];
  };
  if (arg === "--tz") opts.timeZone = take("--tz");
  else if (arg === "--fold") opts.fold = take("--fold");
  else if (arg === "--count") opts.count = Number(take("--count"));
  else if (arg === "--from") opts.from = take("--from");
  else if (arg === "--explain") explainOnly = true;
  else if (arg === "--help" || arg === "-h") {
    console.log(
      'Usage: cronforge "<minute hour day-of-month month day-of-week>"\n' +
      "  --tz <IANA zone>     default UTC\n" +
      "  --fold both|first|second   DST fold policy, default both\n" +
      "  --count <n>          number of runs, default 5\n" +
      "  --from <ISO date>    start instant, default now\n" +
      "  --explain            print only the plain-words explanation");
    process.exit(0);
  } else if (expression === null) expression = arg;
  else throw new CronError(`unexpected argument "${arg}"`);
}

try {
  if (expression === null) {
    throw new CronError('missing cron expression; try --help');
  }
  console.log(explain(expression, opts));
  if (!explainOnly) {
    for (const run of nextRuns(expression, opts)) {
      console.log(run.toISOString());
    }
  }
} catch (err) {
  if (err instanceof CronError) {
    console.error(`error: ${err.message}`);
    process.exit(1);
  }
  throw err;
}
