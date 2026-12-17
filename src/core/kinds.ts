/**
 * The kind registry: one entry per kind of node. Labels, icons and colours come from here,
 * so adding a kind (or changing how one looks) is a single entry. Colours are CSS custom properties.
 */
export const KINDS = {
  platform: { label: "Platform", icon: "layers", color: "--c-platform" },
  client: { label: "Client", icon: "monitor", color: "--c-client" },
  service: { label: "Service", icon: "server", color: "--c-service" },
  external: { label: "External service", icon: "globe", color: "--c-external" },
  database: { label: "Database", icon: "database", color: "--c-database" },
  queue: { label: "Queue", icon: "queue", color: "--c-queue" },
  cache: { label: "Cache", icon: "bolt", color: "--c-cache" },
  event: { label: "Event", icon: "bell", color: "--c-queue" },
  library: { label: "Library", icon: "package", color: "--c-function" },
  function: { label: "Function", icon: "function", color: "--c-function" },
  feature: { label: "Feature", icon: "grid", color: "--c-feature" },
  endpoint: { label: "Endpoint", icon: "code", color: "--c-service" },
  input: { label: "Input", icon: "in", color: "--c-validation" },
  output: { label: "Output", icon: "out", color: "--c-response" },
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

export const LEGENDS: Record<"home" | "platform" | "service" | "feature" | "function", Variant[]> = {
  home: ["client", "platform", "library"],
  platform: ["client", "service", "external", "database", "queue", "cache", "function"],
  service: ["client", "service", "external", "database", "queue", "cache", "function"],
  feature: ["validation", "transform", "processing", "integration", "persistence", "messaging", "response", "function"],
  function: ["feature", "function", "service", "library"],
};
