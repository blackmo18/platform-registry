import { HttpError } from "../http";
import type { Deps, School, StudentRecord, ValidRequest } from "./types";

const TIMEOUT_MS = 2_000;
const CACHE_SECONDS = 600;

export async function getAdditionalData(request: ValidRequest, deps: Pick<Deps, "now" | "uuid" | "schoolDay" | "schoolCache" | "schools">): Promise<StudentRecord> {
  return buildRecord(request, await resolveSchool(request.schoolId, deps), deps);
}

export async function resolveSchool(schoolId: string, { schoolCache, schools }: Pick<Deps, "schoolCache" | "schools">): Promise<School> {
  const key = `school:${schoolId}`;
  const cached = await schoolCache.get(key);
  if (cached) return cached;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
  });
  const found = await Promise.race([schools.get(schoolId), timeout])
    .catch(() => {
      throw new HttpError(503, "School Directory is not available");
    })
    .finally(() => clearTimeout(timer));
  if (!found) throw new HttpError(422, `schoolId ${schoolId} not found`);
  const school = { id: found.id, name: found.name };
  await schoolCache.set(key, school, CACHE_SECONDS);
  return school;
}

export function buildRecord(request: ValidRequest, school: School, deps: Pick<Deps, "now" | "uuid" | "schoolDay">): StudentRecord {
  const at = deps.now();
  return { ...buildStudentRecord(request, school, deps.uuid(), at), registeredDay: deps.schoolDay(at, school.id) };
}

export function buildStudentRecord(request: ValidRequest, school: School, studentId: string, at: Date): Omit<StudentRecord, "registeredDay"> {
  const { fullName, idNumber, dateOfBirth } = request;
  return { studentId, fullName, idNumber, school: { id: school.id, name: school.name }, dateOfBirth, createdAt: at.toISOString() };
}
