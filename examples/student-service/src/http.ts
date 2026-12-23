export type Reply = { status: number; body: unknown };

/** Stops a request with this status. */
export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Runs a feature, and turns an HttpError into its reply. Anything else is a bug and goes on up. */
export async function reply(run: () => Promise<Reply>): Promise<Reply> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HttpError) return { status: error.status, body: { error: error.message } };
    throw error;
  }
}
