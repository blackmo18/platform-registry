export type ValidRequest = { fullName: string; idNumber: string; schoolId: string; dateOfBirth: string };
export type School = { id: string; name: string };
export type StudentRecord = {
  studentId: string;
  fullName: string;
  idNumber: string;
  school: School;
  dateOfBirth: string;
  /** The calendar day at the school. Kept with the record, not part of the reply. */
  registeredDay: string;
  createdAt: string;
};
export type SavedStudent = StudentRecord;

/** The unique index on idNumber refused the insert. */
export class DuplicateIdNumber extends Error {}

/** Everything the feature calls outside its own code, one entry per resource, service or shared library in the diagram. */
export interface Deps {
  now(): Date;
  uuid(): string;
  /** student-shared/school-day */
  schoolDay(at: Date, schoolId: string): string;
  locks: {
    /** False when someone else holds the key. */
    acquire(key: string, token: string, seconds: number): Promise<boolean>;
    /** Frees the key only while it still holds this token: compare and delete in one step. */
    release(key: string, token: string): Promise<void>;
  };
  db: {
    existsIdNumber(idNumber: string): Promise<boolean>;
    /** One transaction. Throws DuplicateIdNumber when the idNumber is taken. */
    insert(student: StudentRecord): Promise<void>;
  };
  schoolCache: { get(key: string): Promise<School | null>; set(key: string, school: School, seconds: number): Promise<void> };
  /** null: the School Directory answered 404. */
  schools: { get(id: string): Promise<(School & { address?: string }) | null> };
  studentEvents: { publish(event: { type: "student.registered"; studentId: string; schoolId: string; occurredAt: string }): Promise<void> };
  notificationsTopic: { publish(message: { studentId: string; schoolId: string; change: "registered" }): Promise<void> };
  registrationNotice: { post(notice: { studentId: string; schoolId: string }): Promise<void> };
  logError(message: string, error: unknown): void;
}
