"use client";
import type { SideCard, SideList } from "@/core/page";
import { cx } from "../cx";
import { DraftTag, UiIcon } from "../icons";
import { useUi } from "../state/ui";
import { Collapse } from "./Collapse";
import { Detail } from "./Detail";
import { HashLink } from "./HashLink";

interface Props {
  lists: SideList[];
  selected: string | null;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
}

/** The collapsible panel on the right: lists of cards that expand to show full details. */
export function SidePanel({ lists, selected, onSelect, onHover }: Props) {
  const open = useUi((s) => s.sideOpen);
  const toggle = useUi((s) => s.toggleSide);
  return (
    <aside className={cx("side", !open && "rail")} aria-label="Lists">
      <div className="sin" inert={!open}>
        <div className="stog">
          <button type="button" className="sbtn" onClick={toggle} title="Hide panel" aria-label="Hide panel">
            <UiIcon name="right" />
          </button>
        </div>
        {lists.map((l) => (
          <section key={l.title}>
            <h3>{l.title}</h3>
            {l.cards.length ? (
              <div className="fl" onMouseLeave={() => onHover(null)}>
                {l.cards.map((c) => <Card key={c.key} card={c} on={!!c.select && c.select === selected} onSelect={onSelect} onHover={onHover} />)}
              </div>
            ) : (
              <p className="mute">None.</p>
            )}
          </section>
        ))}
      </div>
      <button type="button" className="rbtn" onClick={toggle} title="Show panel" aria-label="Show panel" inert={open}>
        <UiIcon name="left" />
      </button>
    </aside>
  );
}

function Card({ card, on, onSelect, onHover }: { card: SideCard; on: boolean; onSelect: (id: string) => void; onHover: (id: string | null) => void }) {
  const expanded = useUi((s) => !!s.expanded[card.key]);
  const toggle = useUi((s) => s.toggleCard);
  const head = (
    <>
      <strong>
        {card.star && <span className="star">★ </span>}
        {card.title}
        {card.info.draft && <> <DraftTag /></>}
      </strong>
      {card.sub && <span className="mono">{card.sub}</span>}
    </>
  );
  const hover = card.hover ? { onMouseEnter: () => onHover(card.hover!), onFocus: () => onHover(card.hover!), onBlur: () => onHover(null) } : {};
  return (
    <div className={cx("fc", "xc", on && "on", card.star && "ess")}>
      <div className="xh">
        {card.href ? (
          <HashLink className="xm" href={card.href} {...hover}>{head}</HashLink>
        ) : (
          <button type="button" className="xm" onClick={() => card.select && onSelect(card.select)} {...hover}>{head}</button>
        )}
        <button type="button" className="xt" aria-expanded={expanded} aria-label={`${expanded ? "Hide" : "Show"} details of ${card.title}`} onClick={() => toggle(card.key)}>
          <UiIcon name="chevron" />
        </button>
      </div>
      <Collapse open={expanded}>
        <div className="xb">
          <Detail info={card.info} />
        </div>
      </Collapse>
    </div>
  );
}
