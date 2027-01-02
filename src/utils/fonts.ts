import { hasFont, ownFonts } from "../video/templates/PlayCard";
import { loadFontFiles, saveFontFile } from "./storage";

/**
 * Fonts of this computer, drawn from their own files. Brave hides the fonts you installed from
 * pages that ask for them by name, and no browser finds every style by the name Figma shows. The
 * file of a font works in all of them. It is kept in this browser, so the font is there next time.
 */
type LocalFont = { family: string; fullName: string; style: string; blob: () => Promise<Blob> };
type FontWindow = { queryLocalFonts?: () => Promise<LocalFont[]> };

const installed = new Map<string, LocalFont>();
const keyOf = (name: string) => name.trim().toLowerCase();
/**
 * A name without what differs between Windows and Figma: hidden and double spaces, brackets, and a
 * style written twice ("RongDomrey Italic Italic").
 */
const plain = (name: string) =>
  keyOf(name)
    .replace(/[\u200b-\u200d\ufeff()]/g, "")
    .replace(/\s+/g, " ")
    .replace(/ (\S+)(?: \1)+$/, " $1")
    .trim();

export const canListFonts = () => Boolean((window as unknown as FontWindow).queryLocalFonts);

/** Reads which fonts this computer has; the browser asks the visitor the first time. Gives their names. */
export const readInstalled = async (): Promise<string[]> => {
  const fonts = (await (window as unknown as FontWindow).queryLocalFonts?.()) ?? [];
  const names = new Set<string>();
  for (const font of fonts) {
    const regular = /^(regular|normal|book|roman)?$/i.test(font.style.trim());
    const family = plain(font.family);
    if (regular || !installed.has(family)) installed.set(family, font);
    installed.set(plain(font.fullName), font);
    names.add(font.family.trim());
    // "Kh Baphnom 022 Champey Italic" has a line of its own, as in Figma.
    if (!regular) names.add(font.fullName.trim());
  }
  names.delete("");
  return [...names];
};

let count = 0;
const add = async (name: string, file: Blob) => {
  const style = /\s(italic|oblique)$/i.test(name.trim()) ? "italic" : "normal";
  const family = `Own font ${++count}`;
  const face = new FontFace(family, await file.arrayBuffer(), { style });
  document.fonts.add(await face.load());
  ownFonts.set(keyOf(name), { style, family });
};

/** Makes a font ready to draw with. True when that changed something, so the picture is drawn again. */
export const bringFont = async (name: string): Promise<boolean> => {
  if (hasFont(name)) return false;
  try {
    // The list is gone when the code of the page was updated while it was open.
    if (!installed.size) await readInstalled();
    const font = installed.get(plain(name));
    if (!font) return false;
    const file = await font.blob();
    await add(name, file);
    void saveFontFile(keyOf(name), file);
    return true;
  } catch (error) {
    console.warn(`Font ${name}:`, error);
    return false;
  }
};

/** The fonts used before, from this browser; they need no permission. */
export const bringSavedFonts = async () => {
  const files = await loadFontFiles();
  await Promise.all(files.map(([name, file]) => add(name, file).catch((e) => console.warn(`Font ${name}:`, e))));
};
