import { search as other } from "./other";

export class Cache {
  search(key: string) {
    return key;
  }
}

/** Uses search in a comment. */
export class StudentRepository {
  constructor(private readonly db: Db) {}

  async search(
    plan: LookupPlan,
    limit = 10,
  ): Promise<Row[]> {
    return this.db.query(other(plan), () => { limit });
  }
}

export const toStudent = (row: Row) => ({ id: row.id });
