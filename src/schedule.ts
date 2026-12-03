/**
 * Pocket money in words, weekly or monthly, the same way the Money service says it
 * ("every Friday", "on the 1st of every month"). Older services send only a weekday.
 */
import type { Allowance, AllowanceSchedule } from "./api";

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const ordinal = (n: number): string => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

/** The allowance's schedule, whatever shape the service sent. */
export function scheduleOf(a: Pick<Allowance, "cadence" | "dayOfWeek" | "dayOfMonth">): AllowanceSchedule {
  return a.cadence === "monthly" ? { cadence: "monthly", dayOfMonth: a.dayOfMonth ?? 1 } : { cadence: "weekly", dayOfWeek: a.dayOfWeek ?? 5 };
}

/** "every Friday" / "on the 1st of every month". */
export function whenWords(s: AllowanceSchedule): string {
  return s.cadence === "monthly" ? `on the ${ordinal(s.dayOfMonth)} of every month` : `every ${WEEKDAYS[s.dayOfWeek] ?? "week"}`;
}

/** The service's own words when it sent them, else ours. */
export const allowanceWhen = (a: Allowance): string => a.schedule ?? whenWords(scheduleOf(a));

/** The 28 dates a monthly allowance can fall on (every month has them). */
export const MONTH_DATES = Array.from({ length: 28 }, (_, i) => i + 1);
