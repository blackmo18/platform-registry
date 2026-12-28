import { reply, type Reply } from "../../http";
import { getAdditionalData } from "../additional";
import { checkDuplicate, rejectDuplicate, withRegistrationLock } from "../duplicate";
import { respondCreated } from "../save";
import { validateInput } from "../validate";
import { saveStudentAndEvents, type OutboxRegisterDeps } from "./save";

/** POST /students (registerStudent), line v4. Until it replaces v3, ../handler.ts serves the endpoint. */
export function registerStudent(request: unknown, deps: OutboxRegisterDeps): Promise<Reply> {
  return reply(async () => {
    const valid = validateInput(request, deps.now());
    return withRegistrationLock(valid.idNumber, deps, async () => {
      if (!(await checkDuplicate(valid, deps))) return rejectDuplicate(valid.idNumber);
      return respondCreated(await saveStudentAndEvents(await getAdditionalData(valid, deps), deps));
    });
  });
}
