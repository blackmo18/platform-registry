import { reply, type Reply } from "../http";
import { getAdditionalData } from "./additional";
import { checkDuplicate, rejectDuplicate, withRegistrationLock } from "./duplicate";
import { publishEvent } from "./notify";
import { respondCreated, saveStudent } from "./save";
import type { Deps } from "./types";
import { validateInput } from "./validate";

/** POST /students (registerStudent). */
export function registerStudent(request: unknown, deps: Deps): Promise<Reply> {
  return reply(async () => {
    const valid = validateInput(request, deps.now());
    return withRegistrationLock(valid.idNumber, deps, async () => {
      if (!(await checkDuplicate(valid, deps))) return rejectDuplicate(valid.idNumber);
      const saved = await saveStudent(await getAdditionalData(valid, deps), deps);
      publishEvent(saved, deps);
      return respondCreated(saved);
    });
  });
}
