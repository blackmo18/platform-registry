import type { CodeRef } from "./code-ref";
import { closest } from "./text";

/**
 * How the code behind a design is arranged: a pattern on a step or group, and a style on a service. Neither
 * changes what happens, so nothing here touches the flow. Each definition below is the one source of what
 * `check` accepts and what the brief tells the builder. To add one, add it here. Whether the code follows it is for
 * the project that owns the code: its review, its tests and its own tools. The registry never judges that.
 */

export const PATTERN_IDS = ["adapter", "facade", "strategy", "factory", "template-method", "decorator"] as const;
export type PatternId = (typeof PATTERN_IDS)[number];
export const STYLE_IDS = ["mvc", "ports-and-adapters"] as const;
export type StyleId = (typeof STYLE_IDS)[number];

/** `host` is the code of the step or group that carries the pattern. A guide for the builder, in any language. */
export type Rule = [from: string, rule: "uses" | "avoids", to: string];

export interface RoleDef {
  /**
   * part: something only the code has, named here and linked as `<step>/<part>`. call: a call of the step.
   * variant: one of several ways to do the job. On a group, its steps; on a step, parts.
   */
  is: "part" | "call" | "variant";
  /** At least this many, written as a list. Left out: exactly one. */
  min?: number;
  what: string;
}

export interface PatternDef {
  name: string;
  on: ("step" | "group")[];
  problem: string;
  roles: Record<string, RoleDef>;
  rules: Rule[];
  /** What to test, in the brief. */
  test: string;
}

export const PATTERNS: Record<PatternId, PatternDef> = {
  adapter: {
    name: "Adapter", on: ["step"], problem: "The format and errors of another system spread through our code",
    roles: { port: { is: "part", what: "the interface our code calls" }, adapter: { is: "part", what: "the only code that knows the other system" }, wraps: { is: "call", what: "the call of this step it hides" } },
    rules: [["host", "uses", "port"], ["adapter", "uses", "port"], ["host", "avoids", "adapter"]],
    test: "test the adapter against the other system's real format, each of its answers and a timeout; test the step with a stand-in for the port",
  },
  facade: {
    name: "Facade", on: ["step", "group"], problem: "A caller must know several parts to get one answer",
    roles: { facade: { is: "part", what: "the one thing the step asks" }, hides: { is: "part", min: 2, what: "the parts behind it" } },
    rules: [["host", "uses", "facade"], ["facade", "uses", "hides"], ["host", "avoids", "hides"]],
    test: "test the facade with each part giving its own reason, and with several at once",
  },
  strategy: {
    name: "Strategy", on: ["step", "group"], problem: "The same job is done in one of several ways",
    roles: { strategy: { is: "part", what: "what every way has in common" }, variant: { is: "variant", min: 2, what: "the ways" } },
    rules: [["host", "uses", "strategy"], ["variant", "uses", "strategy"], ["host", "avoids", "variant"]],
    test: "run the same tests against every variant, and cover a case that no variant takes",
  },
  factory: {
    name: "Factory", on: ["step"], problem: "The input decides which kind of thing is made",
    roles: { creator: { is: "part", what: "the only code that picks and makes one" }, product: { is: "part", what: "what every kind has in common" }, variant: { is: "variant", min: 2, what: "the kinds" } },
    rules: [["host", "uses", "creator"], ["creator", "uses", "variant"], ["variant", "uses", "product"], ["host", "avoids", "variant"]],
    test: "test that each input gives its kind, and what an unknown one gives",
  },
  "template-method": {
    name: "Template method", on: ["step", "group"], problem: "The order of work is fixed, and one or two steps in it differ (inheritance)",
    roles: { skeleton: { is: "part", what: "the parent that fixes the order" }, variant: { is: "variant", min: 2, what: "the children that fill in the steps" } },
    rules: [["variant", "uses", "skeleton"], ["skeleton", "avoids", "variant"], ["host", "avoids", "variant"]],
    test: "run the same tests against every child, and check that the order of work is the parent's",
  },
  decorator: {
    name: "Decorator", on: ["step"], problem: "Caching, logging or retrying is mixed into the main work",
    roles: { component: { is: "part", what: "the interface both sides share" }, decorator: { is: "part", what: "adds the extra work around another one" } },
    rules: [["host", "uses", "component"], ["decorator", "uses", "component"], ["host", "avoids", "decorator"]],
    test: "test the decorator around a stand-in, and that the step works the same without it",
  },
};

export interface StyleDef {
  name: string;
  when: string;
  layers: Record<string, string>;
  /** Which layer should not use which. */
  avoids: [from: string, to: string][];
}

export const STYLES: Record<StyleId, StyleDef> = {
  mvc: {
    name: "MVC", when: "Little to decide: mostly reading and saving one's own data",
    layers: { controller: "takes requests and answers them", service: "does the work", repository: "reads and writes the data" },
    avoids: [["controller", "repository"], ["service", "controller"], ["repository", "controller"], ["repository", "service"]],
  },
  "ports-and-adapters": {
    name: "Ports and adapters", when: "The rules are the value, or several outside systems are involved",
    layers: { domain: "the business rules", application: "the use cases, and the ports they need", adapters: "HTTP, databases, other systems and the wiring" },
    avoids: [["domain", "application"], ["domain", "adapters"], ["application", "adapters"]],
  },
};

/** One role of a pattern as written: the names that play it. */
export interface PatternRole {
  role: string;
  is: "part" | "call" | "step";
  names: string[];
}
/** Something only the code has. Linked in code-map/ as `<owner>#<step or group>/<name>`: `id` is what follows the #. */
export interface Part {
  id: string;
  name: string;
  role: string;
  code?: CodeRef[];
}
export interface Pattern {
  use: PatternId;
  why: string;
  roles: PatternRole[];
  parts: Part[];
}
/** A folder of the service's code, for its style. Linked as `<service>#<layer>`. */
export interface Layer {
  id: string;
  code?: CodeRef[];
}

export interface PatternDoc {
  use: PatternId;
  why: string;
  roles: Record<string, string | string[]>;
}
export interface PatternProblem {
  path: (string | number)[];
  message: string;
  hint: string;
}

/** Reads a `pattern:` against its definition. `steps` is set when it sits on a group. */
export function readPattern(d: PatternDoc, host: { id: string; steps?: string[]; calls?: string[] }): { pattern: Pattern; problems: PatternProblem[] } {
  const def = PATTERNS[d.use];
  const problems: PatternProblem[] = [];
  const bad = (path: (string | number)[], message: string, hint: string) => problems.push({ path, message, hint });
  const kind = host.steps ? "group" : "step";
  const known = Object.keys(def.roles);
  if (!def.on.includes(kind)) bad(["use"], `${def.name} is on group "${host.id}", but it goes on a step.`, "Put it on the step whose code uses it.");
  for (const role of known)
    if (!(role in d.roles)) bad(["roles"], `${def.name} at "${host.id}" does not say what its ${role} is.`, `Add ${role}: ${def.roles[role].what}.`);
  const roles: PatternRole[] = [];
  const parts: Part[] = [];
  for (const [role, value] of Object.entries(d.roles)) {
    const r = def.roles[role];
    if (!r) {
      const guess = closest(role, known);
      bad(["roles", role], `${def.name} at "${host.id}" has no role "${role}".`, `${guess ? `Did you mean ${guess}? ` : ""}Its roles are ${known.join(", ")}.`);
      continue;
    }
    const names = [value].flat();
    const is = r.is === "variant" ? (host.steps ? "step" : "part") : r.is;
    if (r.min && names.length < r.min) bad(["roles", role], `${def.name} at "${host.id}" has ${names.length} ${role}, and needs at least ${r.min}.`, "With only one there is nothing to choose or hide: leave the pattern out until there is a second.");
    if (!r.min && names.length > 1) bad(["roles", role], `${def.name} at "${host.id}" lists ${names.length} names as its ${role}, which is one thing.`, "Keep one name.");
    names.forEach((name, i) => {
      const at = ["roles", role, ...(Array.isArray(value) ? [i] : [])];
      const allowed = is === "step" ? host.steps! : is === "call" ? (host.calls ?? []) : null;
      if (allowed && !allowed.includes(name)) {
        const guess = closest(name, allowed);
        bad(at, `${def.name} at "${host.id}" names "${name}" as its ${role}, which is not a ${is} of it.`, `${guess ? `Did you mean ${guess}? ` : ""}${allowed.length ? `It has: ${allowed.join(", ")}.` : `It has no ${is}s.`}`);
      }
      if (is !== "part") return;
      if (parts.some((p) => p.name === name)) bad(at, `${def.name} at "${host.id}" names the part "${name}" twice.`, "Each part has one role: give it another name.");
      else parts.push({ id: `${host.id}/${name}`, name, role });
    });
    roles.push({ role, is, names });
  }
  return { pattern: { use: d.use, why: d.why, roles, parts }, problems };
}

const namesOfRole = (p: Pattern, role: string) => p.roles.find((r) => r.role === role)?.names ?? [];
/** A pattern's rules in words, for the brief: "its own code uses loan-period". */
export function rulesInWords(p: Pattern, host: string): string[] {
  const say = (role: string) => (role === "host" ? host : namesOfRole(p, role).join(", "));
  return PATTERNS[p.use].rules.map(([a, rule, b]) => {
    const from = say(a);
    const each = a !== "host" && namesOfRole(p, a).length > 1 ? `each of ${from}` : from;
    return `${each} ${rule === "avoids" ? "does not depend on" : b === "strategy" || b === "product" || b === "port" || b === "component" || b === "skeleton" ? (a === "host" ? "uses" : "implements") : "uses"} ${say(b)}`;
  });
}
