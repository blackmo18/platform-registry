import { HttpError } from "../http";

export type Query = { id: string } | { lastName: string };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Needs id or lastName; with both, id wins. */
export function validateQuery({ id, lastName }: { id?: string; lastName?: string }): Query {
  if (id) {
    if (!UUID.test(id)) throw new HttpError(400, "INVALID_ID");
    return { id };
  }
  if (lastName) return { lastName };
  throw new HttpError(400, "id or lastName is required");
}
