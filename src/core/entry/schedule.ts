import { z } from "zod";
import type { EntryKind } from "./types";

const RANGES: [number, number][] = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];
const NAMES = /^(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|SUN|MON|TUE|WED|THU|FRI|SAT)$/i;
const MACROS = new Set(["@yearly", "@annually", "@monthly", "@weekly", "@daily", "@midnight", "@hourly"]);
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Five-field cron, with lists, ranges, steps and month or day names. Returns what is wrong, or null. */
export function cronProblem(cron: string): string | null {
  if (MACROS.has(cron.trim())) return null;
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return `has ${fields.length} field(s); cron needs 5: minute hour day-of-month month day-of-week`;
  const names = ["minute", "hour", "day-of-month", "month", "day-of-week"];
  for (const [i, f] of fields.entries()) {
    for (const part of f.split(",")) {
      const [range, step] = part.split("/");
      if (step !== undefined && !/^\d+$/.test(step)) return `${names[i]} "${f}" has a bad step`;
      if (range === "*" || (i >= 2 && range === "?")) continue;
      for (const v of range.split("-")) {
        if (NAMES.test(v) && (i === 3 || i === 4)) continue;
        const n = Number(v);
        if (!/^\d+$/.test(v) || n < RANGES[i][0] || n > RANGES[i][1]) return `${names[i]} "${f}" is out of range ${RANGES[i][0]}–${RANGES[i][1]}`;
      }
    }
  }
  return null;
}

/** A plain-words reading of the common shapes; anything else is shown as written. */
export function describeCron(cron: string): string {
  const macros: Record<string, string> = { "@hourly": "Every hour", "@daily": "Every day at 00:00", "@midnight": "Every day at 00:00", "@weekly": "Every Sunday at 00:00", "@monthly": "On day 1 of every month at 00:00", "@yearly": "Every 1 January at 00:00", "@annually": "Every 1 January at 00:00" };
  if (macros[cron.trim()]) return macros[cron.trim()];
  const [mi, h, dom, mo, dow] = cron.trim().split(/\s+/);
  const at = /^\d+$/.test(mi) && /^\d+$/.test(h) ? ` at ${h.padStart(2, "0")}:${mi.padStart(2, "0")}` : "";
  if (/^\*\/\d+$/.test(mi) && h === "*" && dom === "*" && mo === "*" && dow === "*") return `Every ${mi.slice(2)} minutes`;
  if (/^\d+$/.test(mi) && h === "*" && dom === "*" && mo === "*" && dow === "*") return `Every hour at minute ${mi}`;
  if (!at || mo !== "*") return cron;
  if (dom === "*" && dow === "*") return `Every day${at}`;
  if (dom === "*" && dow === "1-5") return `Every weekday${at}`;
  if (dom === "*" && /^\d$/.test(dow)) return `Every ${DAYS[Number(dow)]}${at}`;
  if (/^\d+$/.test(dom) && dow === "*") return `On day ${dom} of every month${at}`;
  return cron;
}

const every = z.string().regex(/^\d+(?:s|m|h|d)$/, "must be a number and a unit: 30s, 15m, 2h or 1d");
const zone = z.string().refine((tz) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, "is not a known IANA time zone, e.g. UTC or Europe/London");

const value = z
  .strictObject({
    cron: z.string().superRefine((c, ctx) => {
      const problem = cronProblem(c);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    }).optional().describe("Five-field cron: minute hour day-of-month month day-of-week"),
    every: every.optional().describe("A fixed interval instead of cron: a number and s, m, h or d, e.g. 15m"),
    timezone: zone.optional().describe("IANA time zone the cron is read in, e.g. Europe/London. Default UTC"),
  })
  .refine((v) => Boolean(v.cron) !== Boolean(v.every), { message: "needs exactly one of `cron` or `every`" })
  .describe("Started by the clock: exactly one of cron or every");

const UNITS: Record<string, string> = { s: "second", m: "minute", h: "hour", d: "day" };

/** `entry: { schedule: { cron | every, timezone? } }`: started by a clock, with no request. */
export const schedule: EntryKind<z.infer<typeof value>, "schedule"> = {
  protocol: "schedule",
  schema: value,
  example: 'schedule: { cron: "0 2 * * *", timezone: UTC }',
  resolve(v) {
    const n = v.every ? Number(v.every.slice(0, -1)) : 0;
    const unit = v.every ? UNITS[v.every.slice(-1)] : "";
    const when = v.cron ? describeCron(v.cron) : `Every ${n === 1 ? unit : `${n} ${unit}s`}`;
    return {
      protocol: "schedule", ref: v.cron ?? v.every ?? "", badge: "Schedule", label: v.cron ? `cron ${v.cron}` : `every ${v.every}`,
      rows: [[v.cron ? "Cron" : "Every", v.cron ?? v.every ?? ""], ["Runs", when], ["Time zone", v.timezone ?? "UTC"]],
      input: [], output: [], errors: [], inputTitle: "No input", outputTitle: "No reply",
      contractNote: "A scheduled job has no request: the clock starts it.",
      reply: "none", repeats: false, outcome: [],
    };
  },
};
