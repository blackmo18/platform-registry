import { KINDS, type Variant } from "@/core/kinds";

export function Legend({ variants }: { variants: Variant[] }) {
  return (
    <div className="legend" aria-label="Legend">
      {variants.map((v) => (
        <span key={v} style={{ "--k": `var(${KINDS[v].color})` } as React.CSSProperties}>
          <i className={v === "function" ? "ess" : undefined} />
          {KINDS[v].label}
        </span>
      ))}
    </div>
  );
}
