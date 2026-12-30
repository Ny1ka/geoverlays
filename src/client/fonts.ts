import library from '../../data/fonts.json';
import type { FontChoice } from '../shared/types';

export const LIBRARY_FONTS = library as { id: string; family: string; category: string; weight: number }[];
const OVERLAY_FAMILY = 'Overlay font';

export function fontFile(choice: FontChoice) {
  if (choice.source === 'imported') return { url: `/fonts/${encodeURIComponent(choice.id)}`, weight: 900 };
  const font = LIBRARY_FONTS.find(({ id }) => id === choice.id);
  return font && font.id !== 'geist' ? { url: `/fonts/library/${font.id}.woff2`, weight: font.weight } : null;
}

export async function applyFont(host: HTMLElement, choice: FontChoice, isCurrent = () => true) {
  const file = fontFile(choice);
  const face = file && new FontFace(OVERLAY_FAMILY, `url(${JSON.stringify(file.url)})`, { weight: '100 900' });
  if (face) {
    await Promise.race([face.load(), new Promise((_, reject) => setTimeout(() => reject(new Error('Font load timed out')), 10000))]);
  }
  if (!isCurrent()) return;
  for (const previous of [...document.fonts]) {
    if (previous.family.replaceAll('"', '') === OVERLAY_FAMILY) document.fonts.delete(previous);
  }
  if (!file || !face) {
    for (const property of ['--overlay-font', '--overlay-weight', '--overlay-weight-soft']) host.style.removeProperty(property);
    return;
  }
  document.fonts.add(face);
  host.style.setProperty('--overlay-font', `"${OVERLAY_FAMILY}"`);
  host.style.setProperty('--overlay-weight', String(file.weight));
  host.style.setProperty('--overlay-weight-soft', String(Math.min(file.weight, 700)));
}
