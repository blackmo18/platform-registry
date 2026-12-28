import { HttpError } from "../../http";
import type { NewRow } from "../../outbox/types";
import { DuplicateIdNumber, type Deps, type SavedStudent, type StudentRecord } from "../types";

/** Register v4 tells nobody itself: it saves the messages, and the Publish outbox feature sends them. */
export type OutboxRegisterDeps = Omit<Deps, "db" | "studentEvents" | "notificationsTopic" | "registrationNotice"> & {
  db: Pick<Deps["db"], "existsIdNumber"> & {
    /** Student and outbox rows in one transaction: all or nothing. Throws DuplicateIdNumber when the idNumber is taken. */
    insertWithEvents(student: StudentRecord, events: NewRow[]): Promise<void>;
  };
};

export async function saveStudentAndEvents(record: StudentRecord, { db, uuid }: Pick<OutboxRegisterDeps, "db" | "uuid">): Promise<SavedStudent> {
  try {
    await db.insertWithEvents(record, eventsFor(record, uuid));
  } catch (error) {
    // Two requests passed the check at the same time; the unique index let one through.
    if (error instanceof DuplicateIdNumber) throw new HttpError(409, `idNumber ${record.idNumber} is already registered`);
    throw error;
  }
  return record;
}

/** One row per channel, so a retry on one doesn't send on the others again. */
function eventsFor({ studentId, school, createdAt }: StudentRecord, uuid: () => string): NewRow[] {
  const schoolId = school.id;
  return [
    { id: uuid(), channel: "student-events", payload: { type: "student.registered", studentId, schoolId, occurredAt: createdAt } },
    { id: uuid(), channel: "student-changed", payload: { studentId, schoolId, change: "registered" } },
    { id: uuid(), channel: "registration-notice", payload: { studentId, schoolId } },
  ];
}
