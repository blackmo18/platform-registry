import type { Workspace } from "../workspace";

export interface EntryContext {
  ws: Workspace;
  platform: string;
  service: string;
  feature: string;
  /** The service's folder, relative to the architecture folder. */
  dir: string;
  /** Where its contract files go: the newest contracts/v<n>/, or contracts/v0/ for a service with none. */
  contractDir: string;
  path?: string;
  from?: string;
}

export interface Step {
  id: string;
  kind: string;
  label: string;
  does: string;
  in?: string[];
  out?: string[];
}

/** What an entry type puts in the feature file. It writes any contract or resource itself. */
export interface EntryPlan {
  entry: Record<string, unknown>;
  outcome?: Record<string, unknown>;
  processes: Step[];
}

export const step = (id: string, kind: string, label: string, does: string): Step => ({ id, kind, label, does });
