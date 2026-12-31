"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { HomeFilter } from "@/core/home-filter";
import type { PageView } from "@/core/page";
import type { Shell } from "@/core/search";
import { UiIcon } from "../icons";
import { setTheme, useTheme } from "../state/theme";
import { Breadcrumbs } from "./Breadcrumbs";
import { PlatformFilter } from "./PlatformFilter";
import { ProblemsDrawer } from "./ProblemsDrawer";
import { SearchPalette } from "./SearchPalette";

/** Breadcrumbs, search, the function catalogue, the problems count and the theme button. Shared by every page. */
export function TopBar({ crumbs, hint, filter, onFilter, busy, shell }: { crumbs: { label: string; href: string }[]; hint?: string; filter?: PageView["filter"]; onFilter?: (next: HomeFilter | null) => void; busy?: boolean; shell: Shell }) {
  const [search, setSearch] = useState(false);
  const [problems, setProblems] = useState(false);
  const other = useTheme() === "dark" ? "light" : "dark";
  const errors = shell.problems.filter((p) => p.severity === "error").length;
  const warnings = shell.problems.length - errors;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearch(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <header className="top">
        <Breadcrumbs crumbs={crumbs} />
        {filter && onFilter && <PlatformFilter {...filter} onChange={onFilter} busy={!!busy} />}
        {hint && <span className="hint">{hint}</span>}
        <div className="tools">
          <Link className="tb" href="/functions">Functions</Link>
          <button type="button" className="tb" onClick={() => setSearch(true)}>
            <UiIcon name="search" /> Search <kbd>⌘K</kbd>
          </button>
          <button type="button" className={errors ? "tb bad" : warnings ? "tb warn" : "tb"} onClick={() => setProblems(true)}>
            <UiIcon name="alert" /> {errors ? `${errors} error${errors > 1 ? "s" : ""}` : warnings ? `${warnings} warning${warnings > 1 ? "s" : ""}` : "No problems"}
          </button>
          <button type="button" className="tb icon" aria-label={`Switch to ${other} theme`} title={`Switch to ${other} theme`} onClick={() => setTheme(other)}>
            <UiIcon name={other === "light" ? "sun" : "moon"} />
          </button>
        </div>
      </header>
      {(errors > 0 || shell.stale) && (
        <button type="button" className="banner" onClick={() => setProblems(true)}>
          {shell.stale ? "Files on disk have errors: showing the last good version. " : `${errors} problem${errors > 1 ? "s" : ""} in the architecture files: affected parts are drawn as red “missing” boxes. `}
          <u>Show problems</u>
        </button>
      )}
      <SearchPalette index={shell.search} open={search} onClose={() => setSearch(false)} />
      <ProblemsDrawer problems={shell.problems} open={problems} onClose={() => setProblems(false)} />
    </>
  );
}
