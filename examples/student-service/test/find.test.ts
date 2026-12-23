import { expect, it, vi } from "vitest";
import { findStudent } from "../src/find/handler";

const ID = "3f2b1c4d-0000-4000-8000-000000000001";
const ROW = { id: ID, full_name: "Cruz Ana", school_id: "sch-1", school_name: "North High", internal_note: "x" };
const STUDENT = { studentId: ID, fullName: "Cruz Ana", school: { id: "sch-1", name: "North High" } };

it("finds one student by id, which wins over lastName, without internal columns", async () => {
  const sql = vi.fn(async () => [ROW]);
  expect(await findStudent({ id: ID, lastName: "Cruz" }, sql)).toEqual({ status: 200, body: STUDENT });
  expect(sql).toHaveBeenCalledWith(expect.stringContaining("id = $1"), [ID]);
});
it("lists students by the start of the last name", async () => {
  const sql = vi.fn(async () => [ROW]);
  expect(await findStudent({ lastName: "Cr_" }, sql)).toEqual({ status: 200, body: [STUDENT] });
  expect(sql).toHaveBeenCalledWith(expect.stringContaining("ILIKE"), ["Cr\\_%"]);
});
it("replies 404 for an unknown id, but an empty list for an unknown name", async () => {
  expect((await findStudent({ id: ID }, async () => [])).status).toBe(404);
  expect(await findStudent({ lastName: "Zed" }, async () => [])).toEqual({ status: 200, body: [] });
});
it.each([[{}], [{ id: "42" }]])("replies 400 for %j", async (query) => {
  expect((await findStudent(query, async () => [])).status).toBe(400);
});
