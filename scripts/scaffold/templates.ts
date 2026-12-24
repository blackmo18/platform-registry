import path from "node:path";
import { VERSIONED_KINDS, kindOf, libraryOf, type Address } from "../../src/core/address";
import { ENTRY_KINDS, functionNameFor } from "../../src/core/entry";
import { API_VERSION } from "../../src/core/model/schemas";
import { toYaml } from "./yaml";

export const words = (id: string) => id.split("-");
const capital = (w: string) => w[0].toUpperCase() + w.slice(1);
export const title = (id: string) => words(id).map(capital).join(" ");
export const pascal = (id: string) => words(id).map(capital).join("");
export const camel = (id: string) => pascal(id)[0].toLowerCase() + pascal(id).slice(1);

/** A new entity file: the editor's schema header, then the YAML. */
export function withHeader(root: string, rel: string, kind: string, body: string): string {
  const schema = path.relative(path.dirname(path.join(root, rel)), path.join(root, "..", "schema", `${kind}.schema.json`));
  return `# yaml-language-server: $schema=${schema.split(path.sep).join("/")}\n${body}`;
}

/** What a new file starts at: the 0.x line, before its first release. */
export const FIRST_VERSION = "0.1.0";
/** The first version of a new file in a contracts/v<n>/ folder: 0.1.0 in v0/, else n.0.0. */
export const lineVersion = (contractDir: string) => {
  const n = Number(/\/v(\d+)$/.exec(contractDir)?.[1] ?? 0);
  return n === 0 ? FIRST_VERSION : `${n}.0.0`;
};
const lineOfDir = (contractDir: string) => Number(/\/v(\d+)$/.exec(contractDir)?.[1] ?? 0);
/** A feature is versioned: its first file is the current version of line 0. */
export const headerOf = (kind: string, id: string, name = title(id)) => ({ apiVersion: API_VERSION, kind, id, version: FIRST_VERSION, ...(VERSIONED_KINDS.includes(kind as never) ? { status: "live" } : {}), name });

/** How the feature starts: one of these, from src/core/entry. */
const entryTemplate = (id: string) =>
  "entry:\n" +
  `  fn: { name: ${functionNameFor(id)} }   # the function that runs it, for code of this service\n` +
  "  http: TODO-operationId   # an operationId in the service's contracts/v<n>/api.openapi.yaml, or one of:\n" +
  Object.values(ENTRY_KINDS).filter((k) => k.protocol !== "http").map((k) => `  # ${k.example}\n`).join("") +
  "# For a one-way entry (message, schedule, webhook), say how it is answered:\n" +
  "# outcome:\n" +
  "#   ack: after <step-or-group-id> # or on-receive, on-success\n" +
  "#   retry: { attempts: 3, backoff: 30s }\n" +
  "#   dead-letter: res/<queue-id>\n" +
  "#   idempotency: <input field>\n";

/** The process: one step, with the optional flow keys shown as comments (see "Process flow" in the guide). */
const PROCESS_TEMPLATE =
  "processes:\n" +
  "  - id: validate-input\n" +
  "    kind: validation\n" +
  "    label: Validate input\n" +
  "    does: Checks the request.\n" +
  "    in: [request]          # payload names, checked against what comes before (text is a warning)\n" +
  "    out: [ValidRequest]\n" +
  "    # next:                     # leave out to go to the item below; `end`; or a branch:\n" +
  "    #   on: <call-id>           # optional: the call of this step whose answer decides\n" +
  "    #   when:                   # tried top to bottom; the first that holds wins\n" +
  "    #     - <condition> -> <step-id>\n" +
  "    #     - else -> <step-id>\n" +
  "    # calls:\n" +
  "    #   - to: get-additional-data  # a group below: it runs like a function, then this step goes on\n" +
  "    #     async: true              # optional: start it and go on without waiting (nothing comes back)\n" +
  "    #                              # async: true works on any call; parallel: true goes on a group\n" +
  "    #   - to: <platform>/<service>   # another service or an outside system: say what the call does there\n" +
  "    #     effect: read               # create · update · delete (listed in Side effects) · read\n" +
  "  # A group works like a function: in: is what it takes, out: what it returns to the step that calls it.\n" +
  "  # final: true lets npm run export copy it to a function.\n" +
  "  # - group: Get additional data\n" +
  "  #   id: get-additional-data\n" +
  "  #   in: [ValidRequest]\n" +
  "  #   out: [Record]\n" +
  "  #   steps: []\n";

/** The template for an entity, with TODOs for what only its author knows. */
export function body(address: Address): string {
  const kind = kindOf(address)!;
  const id = address.split("/").pop()!;
  const head = toYaml(headerOf(kind, id));
  switch (kind) {
    case "platform": return `${head}owner: TODO team\ndescription: What this platform is for.\nresources: {}\nlibraries: {}\n`;
    case "service": return `${head}facing: internal   # or platforms, client: who may call it\nowner: TODO team\nruntime: TODO\ndescription: What this service does.\nuses: []\nfeatures: {}\nresources: {}\nlibraries: {}\n`;
    case "feature":
      return `${head}summary: What this feature does.\n${entryTemplate(id)}${PROCESS_TEMPLATE}`;
    case "function":
      return `${head}type: util\n${libraryOf(address) ? "visibility: public\n" : ""}essential: false\ndescription: What this function does.\nsignature:\n  input:\n    - { name: value, type: string }\n  output:\n    - { name: ok, type: boolean }\n`;
    case "library": return `${head}module: "@example/${id}"\nowner: TODO team\ndescription: What this library holds.\n`;
    case "resource": return `${head}type: database\ndetail: TODO\nowner: TODO team\n`;
    case "client": return `${head}detail: TODO\nuses:\n  - to: TODO-platform/TODO-service\n    how: HTTPS\n`;
    default: throw new Error(`There is no file for a ${kind}.`);
  }
}

export const asyncApiSkeleton = (service: string, contractDir: string) => `# Message contracts of ${service} (AsyncAPI 3). Each channel is an event: ${service}/ev/<channel>.
asyncapi: 3.0.0
info:
  title: ${title(service.split("/")[1])} events
  version: ${lineVersion(contractDir)}
channels:
  todo-happened:
    address: todo.happened
    description: When this message is sent.
    messages:
      happened:
        $ref: "#/components/messages/TodoHappened"
    bindings:
      kafka: {}   # or sqs, sns, amqp, googlepubsub, nats, mqtt, ws…
operations:
  sendTodoHappened:
    action: send   # receive, when this service consumes it
    channel:
      $ref: "#/channels/todo-happened"
components:
  messages:
    TodoHappened:
      payload:
        type: object
        properties:
          id:
            type: string
`;

export const protoSkeleton = (name: string, contractDir: string) => `// gRPC contract. A feature starts from an rpc with entry: { grpc: ${pascal(name)}.TodoMethod }
syntax = "proto3";

package todo.v${lineOfDir(contractDir)};

service ${pascal(name)} {
  rpc TodoMethod (TodoRequest) returns (TodoResponse);
}

message TodoRequest {
  string id = 1;
}

message TodoResponse {
  string id = 1;
}
`;
