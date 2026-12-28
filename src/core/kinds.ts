/**
 * The kind registry: one entry per kind of node. Labels, icons and colours come from here,
 * so adding a kind (or changing how one looks) is a single entry. Colours are CSS custom properties.
 */
export const KINDS = {
  platform: { label: "Platform", icon: "layers", color: "--c-platform" },
  client: { label: "Client", icon: "monitor", color: "--c-client" },
  service: { label: "Service", icon: "server", color: "--c-service" },
  /** A service of another platform in this landscape. */
  neighbour: { label: "Other platform", icon: "layers", color: "--c-external" },
  /** A system outside every platform. */
  external: { label: "External system", icon: "globe", color: "--c-outside" },
  database: { label: "Database", icon: "database", color: "--c-database" },
  queue: { label: "Queue", icon: "queue", color: "--c-queue" },
  topic: { label: "Topic", icon: "topic", color: "--c-queue" },
  cache: { label: "Cache", icon: "bolt", color: "--c-cache" },
  event: { label: "Event", icon: "bell", color: "--c-queue" },
  library: { label: "Library", icon: "package", color: "--c-function" },
  function: { label: "Function", icon: "function", color: "--c-function" },
  feature: { label: "Feature", icon: "grid", color: "--c-feature" },
  endpoint: { label: "Endpoint", icon: "code", color: "--c-service" },
  grpc: { label: "gRPC", icon: "grpc", color: "--c-service" },
  schedule: { label: "Schedule", icon: "clock", color: "--c-schedule" },
  input: { label: "Input", icon: "in", color: "--c-validation" },
  output: { label: "Output", icon: "out", color: "--c-response" },
  errors: { label: "Errors", icon: "alert", color: "--c-missing" },
  outcome: { label: "Outcome", icon: "check", color: "--c-validation" },
  emits: { label: "Side effects", icon: "out", color: "--c-messaging" },
  webhook: { label: "Webhook", icon: "hook", color: "--c-external" },
  branch: { label: "", icon: "folder", color: "--c-branch" },
  missing: { label: "Missing", icon: "alert", color: "--c-missing" },
  validation: { label: "Validation", icon: "check", color: "--c-validation" },
  transform: { label: "Data manipulation", icon: "shuffle", color: "--c-transform" },
  processing: { label: "Processing", icon: "cog", color: "--c-processing" },
  integration: { label: "Integration", icon: "link", color: "--c-integration" },
  persistence: { label: "Persistence", icon: "database", color: "--c-persistence" },
  messaging: { label: "Messaging", icon: "queue", color: "--c-messaging" },
  response: { label: "Response", icon: "reply", color: "--c-response" },
} as const satisfies Record<string, { label: string; icon: string; color: string }>;

export type Variant = keyof typeof KINDS;

export const LEGENDS: Record<"home" | "homeFiltered" | "platform" | "service" | "feature" | "function", Variant[]> = {
  home: ["client", "platform", "library"],
  homeFiltered: ["client", "service", "queue", "topic", "library"],
  platform: ["client", "platform", "service", "feature", "neighbour", "external", "database", "queue", "topic", "cache", "function"],
  service: ["client", "platform", "service", "feature", "neighbour", "external", "database", "queue", "topic", "cache", "function"],
  feature: ["validation", "transform", "processing", "integration", "persistence", "messaging", "response", "function"],
  function: ["feature", "function", "service", "library"],
};
