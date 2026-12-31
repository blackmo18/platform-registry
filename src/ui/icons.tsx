import type { Variant } from "@/core/kinds";

/** 16×16 line icons, one per node variant. */
const PATHS: Record<Variant, string> = {
  platform: "M8 1.5 14.5 5 8 8.5 1.5 5z M1.5 8 8 11.5 14.5 8 M1.5 11 8 14.5 14.5 11",
  client: "M2 3h12v8H2z M6 14h4 M8 11v3",
  service: "M2 3h12v10H2z M2 6h12",
  neighbour: "M2 3h12v10H2z M2 6h12 M5 10h6 M9 8l2 2-2 2",
  external: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z M1.5 8h13 M8 1.5c2.2 2 2.2 11 0 13 M8 1.5c-2.2 2-2.2 11 0 13",
  database: "M3 4c0-1.1 2.2-2 5-2s5 .9 5 2v8c0 1.1-2.2 2-5 2s-5-.9-5-2z M3 4c0 1.1 2.2 2 5 2s5-.9 5-2",
  queue: "M2 4h3v8H2z M6.5 4h3v8h-3z M11 4h3v8h-3z",
  cache: "M9 1 3 9h4l-1 6 6-8H8z",
  event: "M4 11V7a4 4 0 0 1 8 0v4l1.5 1.5h-11z M6.5 14h3",
  library: "M2 5 8 2l6 3v6l-6 3-6-3z M2 5l6 3 6-3 M8 8v6",
  function: "M10.5 2.5c-2 0-2.5 1-2.8 3L6.5 12c-.3 1.5-1 2-2.5 2 M4.5 6.5h6",
  feature: "M2 2h5v5H2z M9 2h5v5H9z M2 9h5v5H2z M9 9h5v5H9z",
  endpoint: "M5 4 1 8l4 4 M11 4l4 4-4 4",
  topic: "M8 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z M5 5a4.2 4.2 0 0 0 0 6 M11 5a4.2 4.2 0 0 1 0 6 M3 3a7 7 0 0 0 0 10 M13 3a7 7 0 0 1 0 10",
  grpc: "M2 4h5v3H2z M9 9h5v3H9z M7 5.5h2.5v3.5 M4.5 7v3.5H9",
  schedule: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z M8 4v4l3 2",
  input: "M1 8h9 M7 5l3 3-3 3 M12 2h2v12h-2",
  output: "M5 8h9 M11 5l3 3-3 3 M2 2h2v12H2",
  branch: "M1 4h5l1 2h8v7H1z",
  missing: "M8 1.5 15 14H1z M8 6v4 M8 12v.5",
  outcome: "M2.5 8.5 5.5 11.5 9 5 M9 11.5h4.5 M11 9l2.5 2.5L11 14",
  emits: "M2 8h7 M6 5l3 3-3 3 M11 3.5a6 6 0 0 1 0 9 M13 2a8 8 0 0 1 0 12",
  webhook: "M6 4.5a2.5 2.5 0 1 1 3.5 2.3L7.5 11 M4.5 9.5a2.5 2.5 0 1 0 3 3.7h5 M11.5 10.5a2.5 2.5 0 1 0-1.7 4.2",
  errors: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z M5.5 5.5l5 5 M10.5 5.5l-5 5",
  validation: "M3 8.5 6.5 12 13 4",
  transform: "M2 5h10 M9 2l3 3-3 3 M14 11H4 M7 8l-3 3 3 3",
  processing: "M8 3a5 5 0 1 0 0 10A5 5 0 0 0 8 3z M8 5.5V8l2 1.5",
  integration: "M6 3H3v10h10v-3 M9 2h5v5 M14 2 7 9",
  persistence: "M3 4c0-1.1 2.2-2 5-2s5 .9 5 2v8c0 1.1-2.2 2-5 2s-5-.9-5-2z M3 4c0 1.1 2.2 2 5 2s5-.9 5-2",
  messaging: "M2 4h12v8H2z M2 4l6 5 6-5",
  response: "M5 8h9 M11 5l3 3-3 3 M2 2h2v12H2",
};

export function KindIcon({ variant }: { variant: Variant }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="ki">
      <path d={PATHS[variant] ?? PATHS.processing} />
    </svg>
  );
}

const UI = {
  chevron: "M4 6l4 4 4-4",
  left: "M10 3 5 8l5 5",
  right: "M6 3l5 5-5 5",
  search: "M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z M10.3 10.3 14 14",
  link: "M7 9a3 3 0 0 0 4.2 0l2.3-2.3a3 3 0 0 0-4.2-4.2L8.5 3.3 M9 7a3 3 0 0 0-4.2 0L2.5 9.3a3 3 0 0 0 4.2 4.2l.8-.8",
  close: "M4 4l8 8 M12 4l-8 8",
  alert: "M8 1.5 15 14H1z M8 6v4 M8 12v.5",
  dot: "M8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  check: "M2.5 8.5 6 12l7.5-8",
  circle: "M8 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z",
  sun: "M8 5.25a2.75 2.75 0 1 0 0 5.5 2.75 2.75 0 0 0 0-5.5z M8 1.5v1.25M8 13.25v1.25M1.5 8h1.25M13.25 8h1.25M3.4 3.4l.9.9M11.7 11.7l.9.9M3.4 12.6l.9-.9M11.7 4.3l.9-.9",
  moon: "M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7Z",
  rearrange: "M2 8a6 6 0 0 1 10.5-4 M14 8a6 6 0 0 1-10.5 4 M12.5 1v3h-3 M3.5 15v-3h3",
} as const;

export function UiIcon({ name }: { name: keyof typeof UI }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="ui-i">
      <path d={UI[name]} />
    </svg>
  );
}

/** On anything designed but not served yet, so a plan never looks like production. */
export function DraftTag() {
  return <span className="dft" title="Draft: designed, not served yet">DRAFT</span>;
}
