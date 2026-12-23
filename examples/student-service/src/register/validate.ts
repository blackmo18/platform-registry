import { HttpError } from "../http";
import { checkAge } from "../rules/check-age";
import type { ValidRequest } from "./types";

/** A real calendar day written as YYYY-MM-DD: 2020-02-30 isn't one. */
function isDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

function ageOn(day: string, dateOfBirth: string): number {
  const years = Number(day.slice(0, 4)) - Number(dateOfBirth.slice(0, 4));
  return day.slice(5) < dateOfBirth.slice(5) ? years - 1 : years;
}

export function validateInput(request: unknown, now: Date): ValidRequest {
  const body = (request ?? {}) as Record<string, unknown>;
  const text = (field: keyof ValidRequest): string => {
    const value = body[field];
    if (typeof value !== "string" || !value.trim()) throw new HttpError(400, `${field} is required`);
    return value;
  };
  const valid = { fullName: text("fullName"), idNumber: text("idNumber"), schoolId: text("schoolId"), dateOfBirth: text("dateOfBirth") };
  if (valid.fullName.length > 120) throw new HttpError(400, "fullName is longer than 120 characters");
  if (!isDate(valid.dateOfBirth)) throw new HttpError(400, "dateOfBirth is not a date");
  try {
    checkAge(ageOn(now.toISOString().slice(0, 10), valid.dateOfBirth));
  } catch (error) {
    throw new HttpError(400, (error as Error).message);
  }
  return valid;
}
