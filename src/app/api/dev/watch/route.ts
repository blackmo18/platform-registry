import { existsSync, watch } from "node:fs";
import path from "node:path";
import { connection } from "next/server";
import { MAP_DIR } from "@/core/code-map";

/**
 * Dev only: a server-sent event each time a file under architecture/ or code-map/ changes.
 * The page then calls the reloadArchitecture action, which re-parses only the changed files.
 */
export async function GET(request: Request) {
  await connection();
  if (process.env.NODE_ENV !== "development") return new Response("Not found", { status: 404 });
  const root = process.env.ARCHITECTURE_DIR ? path.resolve(/* turbopackIgnore: true */ process.env.ARCHITECTURE_DIR) : path.join(process.cwd(), "architecture");
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(": watching\n\n"));
      const changed = (_event: string, file: string | null) => {
        clearTimeout(timer);
        timer = setTimeout(() => controller.enqueue(encoder.encode(`data: ${JSON.stringify({ file })}\n\n`)), 120);
      };
      const watchers = [root, path.join(/* turbopackIgnore: true */ root, MAP_DIR)].filter((d) => existsSync(d)).map((d) => watch(d, { recursive: true }, changed));
      request.signal.addEventListener("abort", () => {
        clearTimeout(timer);
        for (const w of watchers) w.close();
        controller.close();
      });
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" } });
}
