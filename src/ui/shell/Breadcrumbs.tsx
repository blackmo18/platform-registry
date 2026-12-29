"use client";
import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { UiIcon } from "../icons";

/** The sides' padding of a link, and how far the line's top is above the link's bottom (see .crumbs in theme.css). */
const PAD = 8;
const RISE = 5;

/**
 * The path to this page. One green line marks the current page, slides to the link the pointer or the
 * keyboard is on, and slides back when it leaves. Until it is placed, the current link's own underline shows.
 */
export function Breadcrumbs({ crumbs }: { crumbs: { label: string; href: string }[] }) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const nav = useRef<HTMLElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  // A link that is gone after moving to another page counts for nothing.
  const at = [hovered, focused].map((href) => crumbs.findIndex((c) => c.href === href)).find((i) => i >= 0) ?? crumbs.length - 1;

  useLayoutEffect(() => {
    const el = nav.current!;
    const place = () => {
      const link = el.querySelectorAll("a")[at];
      if (!link || !line.current) return;
      line.current.style.width = `${link.offsetWidth - 2 * PAD}px`;
      line.current.style.transform = `translate(${link.offsetLeft + PAD}px, ${link.offsetTop + link.offsetHeight - RISE}px)`;
      el.dataset.line = "";
    };
    place();
    // The path wraps on narrow screens, and its width changes when the font arrives.
    const resized = new ResizeObserver(place);
    resized.observe(el);
    return () => resized.disconnect();
  }, [at, crumbs]);

  // Next.js keeps the page being left, hidden, with its state. Going back to it must not find the line where it was clicked.
  useLayoutEffect(() => () => {
    setHovered(null);
    setFocused(null);
  }, []);

  return (
    <nav ref={nav} className="crumbs" aria-label="Breadcrumbs" onPointerLeave={() => setHovered(null)} onBlur={() => setFocused(null)}>
      {crumbs.map((c, i) => (
        <span key={c.href} className="crumb">
          {i > 0 && <span className="sep"><UiIcon name="right" /></span>}
          <Link
            href={c.href}
            aria-current={i === crumbs.length - 1 ? "page" : undefined}
            onPointerEnter={() => setHovered(c.href)}
            // Only keyboard focus: a mouse click leaves focus behind, which would hold the line there.
            onFocus={(e) => e.currentTarget.matches(":focus-visible") && setFocused(c.href)}
          >
            {c.label}
          </Link>
        </span>
      ))}
      <span ref={line} className="cline" aria-hidden="true" />
    </nav>
  );
}
