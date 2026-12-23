import type { Row } from "./repository";

/** Drops internal columns. */
export const toStudents = (rows: Row[]) => rows.map((row) => ({ studentId: row.id, fullName: row.full_name, school: { id: row.school_id, name: row.school_name } }));
