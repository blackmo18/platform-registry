import { HttpError, type Reply } from "../http";
import type { Deps, ValidRequest } from "./types";

/** False when the idNumber is already registered. The lock is not released: it expires after 30 s. */
export async function checkDuplicate(request: ValidRequest, { locks, db }: Pick<Deps, "locks" | "db">): Promise<boolean> {
  if (!(await locks.acquire(`lock:${request.idNumber}`, 30))) throw new HttpError(409, `idNumber ${request.idNumber} is being registered`);
  return !(await db.existsIdNumber(request.idNumber));
}

export function rejectDuplicate(idNumber: string): Reply {
  return { status: 409, body: { error: `idNumber ${idNumber} is already registered` } };
}
