import type { Query } from "./validate";

export type Row = { id: string; full_name: string; school_id: string; school_name: string; [internal: string]: unknown };
export type Sql = (text: string, values: string[]) => Promise<Row[]>;

export class StudentRepository {
  constructor(private readonly sql: Sql) {}

  search(query: Query): Promise<Row[]> {
    if ("id" in query) return this.sql("SELECT * FROM students WHERE id = $1", [query.id]);
    // % and _ in a name are letters to look for, not wildcards.
    return this.sql("SELECT * FROM students WHERE full_name ILIKE $1", [`${query.lastName.replace(/[\\%_]/g, "\\$&")}%`]);
  }
}
