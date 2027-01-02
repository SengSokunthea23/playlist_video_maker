import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { APP_FONTS, hasFont, ownFonts } from "../video/templates/PlayCard";

const GAP = 4;
const TALLEST = 340;

/** How the sample beside a name in the list is drawn. */
const sampleOf = (font: string): React.CSSProperties => {
  const own = ownFonts.get(font.toLowerCase());
  const italic = /\s(italic|oblique)$/i.test(font);
  const names = own
    ? [own.family]
    : [APP_FONTS[font.toLowerCase()] ?? font, ...(italic ? [font.replace(/\s\S+$/, "")] : [])];
  return {
    fontFamily: `${names.map((n) => JSON.stringify(n)).join(", ")}, sans-serif`,
    fontStyle: italic ? "italic" : undefined,
  };
};

/**
 * A font box, as a text row with a list of fonts. Opening it shows every font, whatever is in the
 * box; typing narrows the list. A name that is not in the list can still be typed.
 */
export const FontRow = ({
  id,
  label,
  icon,
  value,
  placeholder,
  fonts,
  onOpen,
  onMore,
  onChange,
}: {
  id: string;
  label: string;
  icon: string;
  value: string;
  /** What is used while the box is empty; also the first choice in the list, which empties it. */
  placeholder: string;
  fonts: string[];
  onOpen: () => void;
  /** Asks for the fonts of this computer; left out once they are in the list. */
  onMore?: () => void;
  onChange: (font: string) => void;
}) => {
  const row = useRef<HTMLLabelElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  /** Only what is typed while the list is open narrows it, not the font already set. */
  const [typed, setTyped] = useState("");
  const [active, setActive] = useState(-1);
  const [place, setPlace] = useState<React.CSSProperties>({});

  const wanted = typed.trim().toLowerCase();
  const shown = wanted ? fonts.filter((f) => f.toLowerCase().includes(wanted)) : ["", ...fonts];

  const show = () => {
    if (open) return;
    onOpen();
    setTyped("");
    setOpen(true);
    input.current?.select();
  };
  const choose = (font: string) => {
    onChange(font);
    setOpen(false);
  };

  // The font in use is marked, also when the fonts of the computer arrive while the list is open.
  useEffect(() => {
    if (!open || typed) return;
    const now = value.trim().toLowerCase();
    setActive(
      Math.max(
        0,
        ["", ...fonts].findIndex((f) => f.toLowerCase() === now),
      ),
    );
  }, [open, fonts]);
  // Under the box, or over it when there is more room there.
  useLayoutEffect(() => {
    if (!open) return;
    const box = row.current!.getBoundingClientRect();
    const under = window.innerHeight - box.bottom - GAP - 8;
    const over = box.top - GAP - 8;
    const down = under >= Math.min(TALLEST, over);
    setPlace({
      left: box.left,
      width: box.width,
      maxHeight: Math.min(TALLEST, down ? under : over),
      ...(down ? { top: box.bottom + GAP } : { bottom: window.innerHeight - box.top + GAP }),
    });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      // A long name scrolls inside the box itself; only the panel moving closes the list.
      const at = event.target as Node;
      if (at !== input.current && !menu.current?.contains(at)) setOpen(false);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);
  useEffect(() => {
    if (open) menu.current?.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  }, [open, active, place]);

  return (
    <>
      <label className="textrow fontrow" htmlFor={id} title={label} ref={row}>
        <span className="chip" aria-hidden="true">
          {icon}
        </span>
        <span className="stack">
          <small>{label}</small>
          <input
            ref={input}
            id={id}
            type="text"
            role="combobox"
            aria-label={label}
            aria-expanded={open}
            aria-controls={`${id}-fonts`}
            aria-activedescendant={open && shown[active] !== undefined ? `${id}-font-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder={placeholder}
            value={value}
            onClick={show}
            onBlur={() => setOpen(false)}
            onChange={(event) => {
              onChange(event.target.value);
              setTyped(event.target.value);
              setActive(-1);
              setOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (!open) return show();
                if (!shown.length) return;
                const by = event.key === "ArrowDown" ? 1 : -1;
                setActive((now) =>
                  now < 0 ? (by > 0 ? 0 : shown.length - 1) : (now + by + shown.length) % shown.length,
                );
              } else if (event.key === "Enter" && open) {
                event.preventDefault();
                if (shown[active] !== undefined) choose(shown[active]);
                else setOpen(false);
              } else if (event.key === "Escape" && open) {
                event.stopPropagation();
                setOpen(false);
              }
            }}
          />
        </span>
        <svg className="caret" viewBox="0 0 10 6" aria-hidden="true">
          <path d="M1 1l4 4 4-4" />
        </svg>
      </label>
      {!open && !hasFont(value) && (
        <p className="fontmissing" role="status">
          {onMore ? "The browser does not show this font yet." : "No font on this computer has this name."}
          {onMore && (
            <button type="button" className="link" onClick={onMore}>
              Use my fonts
            </button>
          )}
        </p>
      )}
      {open &&
        createPortal(
          // The box keeps the focus while the list is clicked or scrolled.
          <ul
            className="fontmenu"
            id={`${id}-fonts`}
            role="listbox"
            aria-label={label}
            style={place}
            ref={menu}
            onMouseDown={(event) => event.preventDefault()}
          >
            {shown.map((font, i) => {
              const on = font.toLowerCase() === value.trim().toLowerCase();
              return (
                <li
                  key={font || "default"}
                  id={`${id}-font-${i}`}
                  role="option"
                  aria-selected={on}
                  className={`${i === active ? "active" : ""}${on ? " on" : ""}`}
                  onClick={() => choose(font)}
                >
                  <span>{font || `Default: ${placeholder}`}</span>
                  {font && (
                    <i aria-hidden="true" style={sampleOf(font)}>
                      កខ Aa
                    </i>
                  )}
                </li>
              );
            })}
            {!shown.length && <li className="none">No font in the list has this name.</li>}
            {onMore && (
              <li className="more" role="option" aria-selected={false} onClick={onMore}>
                + All fonts on this computer
              </li>
            )}
          </ul>,
          document.body,
        )}
    </>
  );
};
