import { HttpError, type Reply } from "../http";
import { DuplicateIdNumber, type Deps, type SavedStudent, type StudentRecord } from "./types";

export async function saveStudent(record: StudentRecord, { db }: Pick<Deps, "db">): Promise<SavedStudent> {
  try {
    await db.insert(record);
  } catch (error) {
    // Two requests passed the check at the same time; the unique index let one through.
    if (error instanceof DuplicateIdNumber) throw new HttpError(409, `idNumber ${record.idNumber} is already registered`);
    throw error;
  }
  return record;
}

export function respondCreated(saved: SavedStudent): Reply {
  const { studentId, fullName, idNumber, school, dateOfBirth, createdAt } = saved;
  return { status: 201, body: { studentId, fullName, idNumber, school, dateOfBirth, createdAt } };
}
