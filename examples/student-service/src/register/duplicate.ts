import { HttpError, type Reply } from "../http";
import type { Deps, ValidRequest } from "./types";

const LOCK_SECONDS = 30;

/**
 * Runs the rest of a registration while nobody else can register this idNumber. When it fails, by throwing or with
 * an error reply, the lock is released, so the person can try again at once. After a success it is left to expire.
 */
export async function withRegistrationLock(idNumber: string, { locks, uuid, logError }: Pick<Deps, "locks" | "uuid" | "logError">, run: () => Promise<Reply>): Promise<Reply> {
  const key = `lock:${idNumber}`;
  const token = uuid();
  if (!(await locks.acquire(key, token, LOCK_SECONDS))) throw new HttpError(409, `idNumber ${idNumber} is being registered`);
  let done = false;
  try {
    const result = await run();
    done = result.status < 400;
    return result;
  } finally {
    // A release that fails must not hide the reply; the lock then expires by itself.
    if (!done) await locks.release(key, token).catch((error: unknown) => logError(`could not release ${key}`, error));
  }
}

/** False when the idNumber is already registered. */
export async function checkDuplicate(request: ValidRequest, { db }: { db: Pick<Deps["db"], "existsIdNumber"> }): Promise<boolean> {
  return !(await db.existsIdNumber(request.idNumber));
}

export function rejectDuplicate(idNumber: string): Reply {
  return { status: 409, body: { error: `idNumber ${idNumber} is already registered` } };
}
