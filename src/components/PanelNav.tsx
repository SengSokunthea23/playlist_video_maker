import { useCallback, useEffect, useState } from "react";

/** Shorter names, so that the shortcuts fit in a narrow panel. */
const shortName = (title: string) =>
  ({ "Glass colours": "Glass", "Movement and dust": "Movement", "Now playing row": "Now playing" })[title] ??
  title.replace(/ on the beat$/, "");

const sectionsOf = (panel: HTMLElement) => [...panel.querySelectorAll<HTMLDetailsElement>("details.group")];
const titleOf = (section: HTMLElement) => section.querySelector("summary")?.textContent?.trim() ?? "";

/** Opens the folded section an element is in, then brings the element into view. */
export const showPart = (id: string, block: ScrollLogicalPosition = "center") => {
  const part = document.getElementById(id);
  const section = part?.closest<HTMLDetailsElement>("details.group");
  if (section) section.open = true;
  part?.scrollIntoView({ block });
};

/**
 * Shortcuts to the sections of a panel, which stay in place while it scrolls, and a button that folds
 * or opens them all. It reads the sections from the panel itself, as each template has its own.
 */
export const PanelNav = ({ panelId }: { panelId: string }) => {
  const [names, setNames] = useState<string[]>([]);
  const [at, setAt] = useState(0);
  const [anyOpen, setAnyOpen] = useState(true);

  const look = useCallback(() => {
    const panel = document.getElementById(panelId);
    if (!panel) return;
    const sections = sectionsOf(panel);
    const now = sections.map(titleOf);
    setNames((old) => (old.length === now.length && old.every((name, i) => name === now[i]) ? old : now));
    setAnyOpen(sections.some((section) => section.open));
    // The section at the top of the panel is the current one; at the very end, the last.
    const top = panel.getBoundingClientRect().top + 24;
    const passed = sections.filter((section) => section.getBoundingClientRect().top <= top).length;
    const atEnd = panel.scrollTop > 0 && panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 2;
    setAt(atEnd ? sections.length - 1 : Math.max(0, passed - 1));
  }, [panelId]);

  useEffect(() => {
    const panel = document.getElementById(panelId);
    if (!panel) return;
    look();
    const watch = new MutationObserver(look);
    watch.observe(panel, { childList: true, subtree: true });
    panel.addEventListener("scroll", look, { passive: true });
    // "toggle" does not bubble, so it is caught on its way down.
    panel.addEventListener("toggle", look, true);
    return () => {
      watch.disconnect();
      panel.removeEventListener("scroll", look);
      panel.removeEventListener("toggle", look, true);
    };
  }, [panelId, look]);

  if (names.length < 2) return null;
  const go = (index: number) => {
    const panel = document.getElementById(panelId);
    const section = panel && sectionsOf(panel)[index];
    if (!section) return;
    section.open = true;
    panel.scrollTop += section.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    section.querySelector("summary")?.focus({ preventScroll: true });
    // Near the end the panel cannot scroll far enough: the one chosen is the current one all the same.
    requestAnimationFrame(() => requestAnimationFrame(() => setAt(index)));
  };
  const foldAll = () => {
    const panel = document.getElementById(panelId);
    if (panel) for (const section of sectionsOf(panel)) section.open = !anyOpen;
  };
  const foldText = anyOpen ? "Fold all sections" : "Open all sections";
  return (
    <>
      <button type="button" className="icon foldsections" aria-label={foldText} title={foldText} onClick={foldAll}>
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" aria-hidden="true">
          <path
            d={anyOpen ? "m4.5 2.5 3.5 3.5 3.5-3.5M4.5 13.5 8 10l3.5 3.5" : "M4.5 6 8 2.5 11.5 6M4.5 10 8 13.5l3.5-3.5"}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <nav className="panelnav" aria-label="Sections">
        {names.map((name, i) => (
          <button
            key={`${i}-${name}`}
            type="button"
            title={name}
            aria-current={at === i || undefined}
            onClick={() => go(i)}
          >
            {name === "Auto layout" && !names.includes("Layout") ? "Layout" : shortName(name)}
          </button>
        ))}
      </nav>
    </>
  );
};
