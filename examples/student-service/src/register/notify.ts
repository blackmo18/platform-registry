import type { Deps, SavedStudent } from "./types";

type Channels = Pick<Deps, "studentEvents" | "notificationsTopic" | "registrationNotice" | "logError">;

/** Starts telling other systems and goes on: the reply doesn't wait for it. */
export function publishEvent(saved: SavedStudent, deps: Channels): void {
  void notifyAll(saved, deps);
}

/** Side by side, so one failing doesn't stop the others. The design doesn't say what a failure does; here it is logged. */
export async function notifyAll(saved: SavedStudent, deps: Channels): Promise<void> {
  const send = (name: string, run: () => Promise<void>) =>
    Promise.resolve()
      .then(run)
      .catch((error: unknown) => deps.logError(`${name} failed for student ${saved.studentId}`, error));
  await Promise.all([
    send("student-events", () => publishStudentEvent(saved, deps)),
    send("notifications-topic", () => publishStudentChanged(saved, deps)),
    send("registration-notice", () => postRegistrationNotice(saved, deps)),
  ]);
}

export function publishStudentEvent(saved: SavedStudent, { studentEvents }: Pick<Deps, "studentEvents">): Promise<void> {
  return studentEvents.publish({ type: "student.registered", studentId: saved.studentId, schoolId: saved.school.id, occurredAt: saved.createdAt });
}

export function publishStudentChanged(saved: SavedStudent, { notificationsTopic }: Pick<Deps, "notificationsTopic">): Promise<void> {
  return notificationsTopic.publish({ studentId: saved.studentId, schoolId: saved.school.id, change: "registered" });
}

export function postRegistrationNotice(saved: SavedStudent, { registrationNotice }: Pick<Deps, "registrationNotice">): Promise<void> {
  return registrationNotice.post({ studentId: saved.studentId, schoolId: saved.school.id });
}
