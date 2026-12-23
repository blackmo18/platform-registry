import { HttpError, reply, type Reply } from "../http";
import { StudentRepository, type Sql } from "./repository";
import { toStudents } from "./shape";
import { validateQuery } from "./validate";

/** GET /students/{id} (findStudent). */
export function findStudent(request: { id?: string; lastName?: string }, sql: Sql): Promise<Reply> {
  return reply(async () => {
    const query = validateQuery(request);
    const students = toStudents(await new StudentRepository(sql).search(query));
    if (!("id" in query)) return { status: 200, body: students };
    if (!students.length) throw new HttpError(404, "No student with that id");
    return { status: 200, body: students[0] };
  });
}
