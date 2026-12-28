"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";

/** UI preferences that outlive a page: panel and details box open or closed. Saved in localStorage. */
interface UiPrefs {
  sideOpen: boolean;
  /** null: decide by screen size (closed on phones). */
  dockOpen: boolean | null;
  /** Landing page: show every line label, not only those of the selected box. */
  showLabels: boolean;
  /** Diagram lock: boxes and the diagram cannot be dragged by accident. Zoom, fit and selecting still work. */
  locked: boolean;
  /** Side cards the user expanded, by key. Not saved: they reset on reload. */
  expanded: Record<string, true>;
  toggleSide: () => void;
  setDock: (open: boolean) => void;
  setShowLabels: (show: boolean) => void;
  setLocked: (locked: boolean) => void;
  toggleCard: (key: string) => void;
}

export const useUi = create<UiPrefs>()(
  persist(
    (set) => ({
      sideOpen: true,
      dockOpen: null,
      showLabels: false,
      locked: false,
      expanded: {},
      toggleSide: () => set((s) => ({ sideOpen: !s.sideOpen })),
      setDock: (dockOpen) => set({ dockOpen }),
      setShowLabels: (showLabels) => set({ showLabels }),
      setLocked: (locked) => set({ locked }),
      toggleCard: (key) =>
        set((s) => {
          const expanded = { ...s.expanded };
          if (expanded[key]) delete expanded[key];
          else expanded[key] = true;
          return { expanded };
        }),
    }),
    {
      name: "platform-registry-ui",
      partialize: (s) => ({ sideOpen: s.sideOpen, dockOpen: s.dockOpen, showLabels: s.showLabels, locked: s.locked }),
      // Hydrated after mount (see <Explorer>), so the first client render matches the server's.
      skipHydration: true,
    },
  ),
);
