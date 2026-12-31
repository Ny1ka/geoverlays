import { RANK_NAMES } from '../shared/ranks';
import { DEFAULT_SETTINGS, MAX_FONT_BYTES, MAX_FONTS_PER_OVERLAY, MAX_MANUAL_RATING, type CreatedOverlay, type ErrorCode, type FontChoice, type ImportedFont, type Layout, type OwnerOverlay, type Rank, type Settings, type ShowKey } from '../shared/types';
import { animateCard, rankRose } from './animate';
import { CANVAS_SCALES, escapeHtml, FULL_SIZES, SAMPLE_PLAYER, SHOW_OPTIONS } from './cards';
import { drawCard, type CardStats } from './compose';
import { applyFont, fontFile, LIBRARY_FONTS } from './fonts';

const STORAGE_KEY = 'rank-overlay-owner';
const SAMPLE_RATINGS = [1612, 1130, 1048, 975, 890, 812, 684, 645, 610, 566, 512, 455, 402, 330, 254, 186, 118];
const SAMPLE_STATS: CardStats = { sessionChange: SAMPLE_PLAYER.sessionChange, wins: SAMPLE_PLAYER.wins, losses: SAMPLE_PLAYER.losses, recentGames: SAMPLE_PLAYER.recentGames };
const ERROR_TEXT: Record<ErrorCode, string> = {
  invalid_profile: "That isn't a GeoGuessr profile link. It should look like geoguessr.com/user/ followed by 24 letters and numbers.",
  profile_not_found: "We couldn't find that profile. Check the link and try again.",
  geoguessr_unavailable: "GeoGuessr isn't responding right now. Try again in a minute.",
  invalid_settings: "Those settings couldn't be saved. Reload the page and try again.",
  invalid_request: "That couldn't be saved. Reload the page and try again.",
  unauthorized: "This edit link doesn't match the overlay. Use the private edit link you copied earlier, or paste your profile link to make a new overlay.",
  not_found: "This overlay no longer exists. Paste your profile link to make a new one.",
  rate_limited: 'Too many tries in a row. Wait a minute, then try again.',
  font_too_large: 'That font is over 2 MB. Try a .woff2 version.',
  font_invalid: "That file isn't a font we can use. Pick a .woff2, .woff, .ttf or .otf file.",
  font_limit: `You can import up to ${MAX_FONTS_PER_OVERLAY} fonts. Delete one to add another.`,
  server_error: "Couldn't reach the server. Check your connection and try again.",
};

const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const controls = document.querySelector<HTMLElement>('.controls')!;
const preview = element('preview');
const toggles = element('toggles');
const profileInput = element<HTMLInputElement>('profile');
const backgroundSlider = element<HTMLInputElement>('background');
const textSizeSlider = element<HTMLInputElement>('text-size');
const rankSelect = element<HTMLSelectElement>('rank');
const manualName = element<HTMLSelectElement>('manual-name');
const manualRating = element<HTMLInputElement>('manual-rating');
const statusLine = element('status');
const profileStatus = element('profile-status');
const fontStatus = element('font-status');
const fontSearch = element<HTMLInputElement>('font-search');
const fontList = element('font-list');
const fontFileInput = element<HTMLInputElement>('font-file');
const fontRights = element<HTMLInputElement>('font-rights');
const importConfirm = element<HTMLButtonElement>('import-confirm');

let settings: Settings = structuredClone(DEFAULT_SETTINGS);
let owner: { id: string; editKey: string } | null = null;
let overlay: OwnerOverlay | null = null;
let previewRank: Rank | null = { rankName: SAMPLE_PLAYER.rankName, rating: SAMPLE_PLAYER.rating as number };
let previewStats = SAMPLE_STATS;
let saveTimer: number | undefined;
let hasUnsavedChanges = false;
let activeSave: Promise<void> | null = null;
let fontRequest = 0;
let pendingFont: { file: File; bytes: ArrayBuffer } | null = null;
let renamingFontId = '';

async function api<T>(method: string, path: string, body?: unknown, keepalive = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (owner) headers.Authorization = `Bearer ${owner.editKey}`;
  if (body !== undefined && !(body instanceof ArrayBuffer)) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { method, headers, keepalive, body: body === undefined ? undefined : body instanceof ArrayBuffer ? body : JSON.stringify(body) }).catch(() => null);
  if (!response?.ok) {
    const result = (await response?.json().catch(() => null)) as { error?: ErrorCode } | null;
    throw new Error(result?.error && result.error in ERROR_TEXT ? result.error : 'server_error');
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

function say(line: HTMLElement, text: string, isProblem = false) {
  line.textContent = text;
  line.classList.toggle('problem', isProblem);
}

function errorText(error: unknown) {
  return ERROR_TEXT[(error as Error).message as ErrorCode] ?? ERROR_TEXT.server_error;
}

function fitPreview() {
  preview.style.zoom = '1';
  const regularZoom = matchMedia('(max-width: 700px)').matches ? 0.85 : 1.6;
  preview.style.zoom = String(Math.min(regularZoom, (preview.parentElement!.clientWidth - 32) / preview.offsetWidth));
}

function drawPreview() {
  drawCard(preview, settings, overlay?.player ?? SAMPLE_PLAYER, previewRank, previewStats);
  fitPreview();
}

function update(motion?: { newGames: number; rose: boolean }) {
  if (motion) animateCard(preview, () => drawCard(preview, settings, overlay?.player ?? SAMPLE_PLAYER, previewRank, previewStats), { ...motion, onFrame: fitPreview });
  else drawPreview();
  const background = Math.round(settings.background * 100);
  const textSize = Math.round(settings.textSize * 100);
  element('background-text').textContent = `${background}%`;
  backgroundSlider.value = String(background);
  element('text-size-text').textContent = `${textSize}%`;
  textSizeSlider.value = String(textSize);
  rankSelect.value = previewRank?.rankName ?? 'Unranked';
  for (const button of document.querySelectorAll<HTMLElement>('.layout')) button.setAttribute('aria-pressed', String(button.dataset.layout === settings.layout));
  for (const row of document.querySelectorAll<HTMLElement>('[data-size-for]')) row.classList.toggle('current', row.dataset.sizeFor === settings.layout);
  for (const button of toggles.querySelectorAll<HTMLElement>('.toggle')) button.setAttribute('aria-pressed', String(settings.show[button.dataset.show as ShowKey]));
  for (const button of fontList.querySelectorAll<HTMLElement>('.font-option')) button.setAttribute('aria-pressed', String(button.dataset.source === settings.font.source && button.dataset.font === settings.font.id));
  element('font-name').textContent = settings.font.source === 'library' ? LIBRARY_FONTS.find(({ id }) => id === settings.font.id)?.family ?? 'Geist' : overlay?.fonts.find(({ id }) => id === settings.font.id)?.name ?? 'Imported font';
}

async function saveNow(keepalive = false) {
  clearTimeout(saveTimer);
  while (activeSave && !keepalive) await activeSave;
  if (!hasUnsavedChanges || !owner || !overlay) return;
  hasUnsavedChanges = false;
  say(statusLine, 'Saving...');
  activeSave = api<OwnerOverlay>('PATCH', `/api/overlays/${owner.id}`, { settings }, keepalive).then(
    () => {
      if (!hasUnsavedChanges) say(statusLine, 'Saved');
    },
    (error) => {
      hasUnsavedChanges = true;
      say(statusLine, errorText(error), true);
    },
  );
  const thisSave = activeSave;
  await thisSave;
  if (activeSave === thisSave) activeSave = null;
}

function changeSettings(changes: Partial<Settings>) {
  settings = { ...settings, ...changes };
  hasUnsavedChanges = true;
  update();
  clearTimeout(saveTimer);
  if (overlay) saveTimer = window.setTimeout(saveNow, 500);
}

function showOverlay(next: OwnerOverlay) {
  overlay = next;
  previewRank = next.player.rank ?? settings.manualRank;
  previewStats = { ...SAMPLE_STATS, recentGames: next.player.latestGames };
  const { player } = next;
  const rankText = player.rank ? `${player.rank.rankName}${player.rank.rating === null ? '' : `, ${player.rank.rating.toLocaleString('en-US')} rating`}` : 'No current rank';
  const found = element('found');
  found.innerHTML = `<div class="avatar ${player.avatarUrl && player.avatarIsFullBody ? 'full-body' : ''}"><img src="${escapeHtml(player.avatarUrl || '/default-avatar.svg')}" alt=""></div><div><strong>${escapeHtml(player.name)}</strong><span class="note">${escapeHtml(rankText)}</span></div>`;
  found.hidden = false;
  profileInput.value = `geoguessr.com/user/${next.profileId}`;
  element('manual-rank').hidden = player.rank !== null;
  manualName.value = settings.manualRank?.rankName ?? '';
  manualRating.value = settings.manualRank?.rating?.toString() ?? '';
  manualRating.disabled = !settings.manualRank;
  element('owner').hidden = false;
  element<HTMLAnchorElement>('open-overlay').href = `/overlay?id=${next.id}`;
  element('open-overlay').hidden = false;
  say(profileStatus, next.isStale ? "GeoGuessr isn't responding right now, so this may be out of date. Your overlay keeps showing the last good stats." : 'Connected. Your overlay updates by itself.');
  drawFontList();
  update();
}

async function connectProfile() {
  const profile = profileInput.value.trim();
  if (!profile || profileInput.disabled) return;
  if (overlay && profile.toLowerCase().includes(overlay.profileId)) return;
  profileInput.disabled = true;
  controls.inert = true;
  say(profileStatus, 'Looking up your profile...');
  try {
    if (owner) {
      await saveNow();
      const switched = await api<OwnerOverlay>('PATCH', `/api/overlays/${owner.id}`, { profile, settings: { ...settings, manualRank: null } });
      settings = switched.settings;
      hasUnsavedChanges = false;
      showOverlay(switched);
      say(profileStatus, 'Switched to this profile. Your overlay link stays the same.');
    } else {
      const { editKey, ...created } = await api<CreatedOverlay>('POST', '/api/overlays', { profile });
      owner = { id: created.id, editKey };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(owner));
      showOverlay(created);
      await saveNow();
    }
  } catch (error) {
    say(profileStatus, errorText(error), true);
  }
  profileInput.disabled = false;
  controls.inert = false;
}

async function chooseFont(choice: FontChoice) {
  const request = ++fontRequest;
  const isCurrent = () => request === fontRequest;
  try {
    await applyFont(preview, choice, isCurrent);
    if (!isCurrent()) return;
    let textSize = 1;
    if (fontFile(choice)) {
      const context = document.createElement('canvas').getContext('2d')!;
      const sample = 'Champion 1,234 +56 (78%)';
      context.font = "900 40px 'Geist'";
      const regularWidth = context.measureText(sample).width;
      context.font = `900 40px 'Overlay font'`;
      const widthRatio = context.measureText(sample).width / regularWidth;
      if (widthRatio > 1.1) textSize = Math.max(0.7, Math.round(20 / widthRatio) / 20);
    }
    say(fontStatus, '');
    changeSettings({ font: choice, textSize });
  } catch {
    if (isCurrent()) say(fontStatus, "That font didn't load. Try again, or pick another.", true);
  }
}

const fontObserver = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    const button = entry.target as HTMLElement;
    fontObserver.unobserve(button);
    const file = fontFile({ source: button.dataset.source as FontChoice['source'], id: button.dataset.font! });
    if (!file) continue;
    const family = `Preview ${button.dataset.font}`;
    const isLoaded = [...document.fonts].some((face) => face.family.replaceAll('"', '') === family);
    const face = new FontFace(family, `url(${JSON.stringify(file.url)})`, { weight: '100 900' });
    (isLoaded ? Promise.resolve() : face.load().then(() => { document.fonts.add(face); })).then(() => { button.style.fontFamily = `"${family}", 'Geist'`; }, () => {});
  }
}, { root: fontList, rootMargin: '80px' });

function drawFontList() {
  const search = fontSearch.value.trim().toLowerCase();
  const option = (source: FontChoice['source'], id: string, name: string) => `<button type="button" class="font-option" data-source="${source}" data-font="${escapeHtml(id)}">${escapeHtml(name)}</button>`;
  const imported = (overlay?.fonts ?? []).filter(({ name }) => name.toLowerCase().includes(search)).map(({ id, name }) => id === renamingFontId
    ? `<form class="font-row" data-rename="${id}"><input type="text" maxlength="60" value="${escapeHtml(name)}" aria-label="Font name"><button class="font-action">Save</button></form>`
    : `<div class="font-row">${option('imported', id, name)}<button type="button" class="font-action" data-start-rename="${id}" aria-label="Rename ${escapeHtml(name)}">Rename</button><button type="button" class="font-action" data-delete="${id}" aria-label="Delete ${escapeHtml(name)}">Delete</button></div>`);
  const groups: [string, string[]][] = [['Imported', imported]];
  for (const category of new Set(LIBRARY_FONTS.map((font) => font.category))) {
    groups.push([category, LIBRARY_FONTS.filter((font) => font.category === category && font.family.toLowerCase().includes(search)).map((font) => option('library', font.id, font.family))]);
  }
  fontObserver.disconnect();
  fontList.innerHTML = groups.filter(([, rows]) => rows.length).map(([title, rows]) => `<h3>${title}</h3>${rows.join('')}`).join('') || '<p class="note empty">No fonts match that search.</p>';
  for (const button of fontList.querySelectorAll('.font-option')) fontObserver.observe(button);
  fontList.querySelector<HTMLInputElement>('[data-rename] input')?.select();
}

function closeImport() {
  pendingFont = null;
  fontFileInput.value = '';
  fontRights.checked = false;
  importConfirm.disabled = true;
  element('import-panel').hidden = true;
  element('font-import').hidden = false;
}

async function copyText(text: string, message: string) {
  try {
    await navigator.clipboard.writeText(text);
    say(statusLine, message);
  } catch {
    say(statusLine, text);
  }
}

toggles.innerHTML = SHOW_OPTIONS.map(([key, label]) => `<button type="button" class="toggle" data-show="${key}">${label}</button>`).join('');
rankSelect.innerHTML = [...RANK_NAMES, 'Unranked'].map((rankName) => `<option>${rankName}</option>`).join('');
manualName.innerHTML = `<option value="">Unranked</option>${RANK_NAMES.map((rankName) => `<option>${rankName}</option>`).join('')}`;

element('profile-form').addEventListener('submit', (event) => {
  event.preventDefault();
  connectProfile();
});
profileInput.addEventListener('input', () => {
  if (/(?:^|user\/)[0-9a-f]{24}(?:[/?#].*)?$/i.test(profileInput.value.trim())) connectProfile();
});
profileInput.addEventListener('change', connectProfile);

document.querySelector('.layouts')!.addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLElement>('.layout');
  if (button) changeSettings({ layout: button.dataset.layout as Layout });
});

toggles.addEventListener('click', (event) => {
  const key = (event.target as HTMLElement).dataset.show as ShowKey | undefined;
  if (key) changeSettings({ show: { ...settings.show, [key]: !settings.show[key] } });
});

backgroundSlider.addEventListener('input', () => changeSettings({ background: Number(backgroundSlider.value) / 100 }));
textSizeSlider.addEventListener('input', () => changeSettings({ textSize: Number(textSizeSlider.value) / 100 }));

element('manual-rank').addEventListener('input', () => {
  const rating = manualRating.value === '' ? null : Math.min(MAX_MANUAL_RATING, Math.max(0, Math.round(Number(manualRating.value))));
  manualRating.disabled = !manualName.value;
  previewRank = manualName.value ? { rankName: manualName.value, rating } : null;
  changeSettings({ manualRank: previewRank });
});

element('font-panel').addEventListener('toggle', () => {
  if (element<HTMLDetailsElement>('font-panel').open) {
    drawFontList();
    update();
  }
});
fontSearch.addEventListener('input', () => {
  drawFontList();
  update();
});
fontList.addEventListener('click', async (event) => {
  const { font, source, startRename, delete: deleteId } = (event.target as HTMLElement).dataset;
  if (font) chooseFont({ source: source as FontChoice['source'], id: font });
  if (startRename) {
    renamingFontId = startRename;
    drawFontList();
    update();
  }
  if (deleteId && owner && overlay && confirm(`Delete "${overlay.fonts.find(({ id }) => id === deleteId)?.name}"?`)) {
    try {
      if (settings.font.source === 'imported' && settings.font.id === deleteId) {
        await chooseFont({ source: 'library', id: 'geist' });
        await saveNow();
      }
      await api('DELETE', `/api/overlays/${owner.id}/fonts/${deleteId}`);
      overlay.fonts = overlay.fonts.filter(({ id }) => id !== deleteId);
      say(fontStatus, 'Font deleted.');
    } catch (error) {
      say(fontStatus, errorText(error), true);
    }
    drawFontList();
    update();
  }
});
fontList.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target as HTMLFormElement;
  if (!owner || !overlay) return;
  try {
    const renamed = await api<ImportedFont>('PATCH', `/api/overlays/${owner.id}/fonts/${form.dataset.rename}`, { name: form.querySelector('input')!.value });
    overlay.fonts = overlay.fonts.map((font) => (font.id === renamed.id ? renamed : font));
    renamingFontId = '';
    say(fontStatus, '');
  } catch (error) {
    say(fontStatus, errorText(error), true);
  }
  drawFontList();
  update();
});

element('font-import').addEventListener('click', () => {
  if (!owner) say(fontStatus, 'Paste your profile link first, then import a font.', true);
  else if ((overlay?.fonts.length ?? 0) >= MAX_FONTS_PER_OVERLAY) say(fontStatus, ERROR_TEXT.font_limit, true);
  else fontFileInput.click();
});
fontFileInput.addEventListener('change', async () => {
  const file = fontFileInput.files?.[0];
  if (!file) return;
  if (file.size > MAX_FONT_BYTES) {
    closeImport();
    say(fontStatus, ERROR_TEXT.font_too_large, true);
    return;
  }
  try {
    const bytes = await file.arrayBuffer();
    const face = await new FontFace('Import preview', bytes.slice(0), { weight: '100 900' }).load();
    for (const previous of [...document.fonts]) {
      if (previous.family.replaceAll('"', '') === 'Import preview') document.fonts.delete(previous);
    }
    document.fonts.add(face);
    pendingFont = { file, bytes };
    element('import-sample').style.fontFamily = "'Import preview', 'Geist'";
    element('import-panel').hidden = false;
    element('font-import').hidden = true;
    say(fontStatus, '');
  } catch {
    closeImport();
    say(fontStatus, ERROR_TEXT.font_invalid, true);
  }
});
fontRights.addEventListener('change', () => { importConfirm.disabled = !fontRights.checked; });
element('import-cancel').addEventListener('click', closeImport);
importConfirm.addEventListener('click', async () => {
  if (!pendingFont || !owner || !overlay) return;
  importConfirm.disabled = true;
  say(fontStatus, 'Adding font...');
  try {
    const name = pendingFont.file.name.replace(/\.[^.]+$/, '');
    const font = await api<ImportedFont>('POST', `/api/overlays/${owner.id}/fonts?name=${encodeURIComponent(name)}`, pendingFont.bytes);
    overlay.fonts = [...overlay.fonts, font];
    closeImport();
    drawFontList();
    await chooseFont({ source: 'imported', id: font.id });
  } catch (error) {
    importConfirm.disabled = false;
    say(fontStatus, errorText(error), true);
  }
});

rankSelect.addEventListener('change', () => {
  const index = RANK_NAMES.indexOf(rankSelect.value);
  const previousRank = previewRank;
  previewRank = index < 0 ? null : { rankName: rankSelect.value, rating: SAMPLE_RATINGS[index] };
  update({ newGames: 0, rose: rankRose(previousRank, previewRank) });
});
document.querySelector('.testing')!.addEventListener('click', (event) => {
  const game = (event.target as HTMLElement).dataset.game;
  if (!game) return;
  if (game === 'reset') {
    previewRank = overlay ? overlay.player.rank ?? settings.manualRank : { rankName: SAMPLE_PLAYER.rankName, rating: SAMPLE_PLAYER.rating as number };
    previewStats = overlay ? { ...SAMPLE_STATS, recentGames: overlay.player.latestGames } : SAMPLE_STATS;
  } else {
    const won = game === 'win';
    const ratingStep = won ? 19 : -17;
    if (previewRank && previewRank.rating !== null) previewRank = { ...previewRank, rating: Math.max(0, previewRank.rating + ratingStep) };
    previewStats = {
      sessionChange: previewStats.sessionChange + ratingStep,
      wins: previewStats.wins + (won ? 1 : 0),
      losses: previewStats.losses + (won ? 0 : 1),
      recentGames: [...previewStats.recentGames, won].slice(-5),
    };
  }
  update({ newGames: game === 'reset' ? 0 : 1, rose: false });
});

const sizesDialog = element<HTMLDialogElement>('sizes');
element('sizes-head').innerHTML = `<tr><th scope="col">Layout</th>${CANVAS_SCALES.map(([canvas]) => `<th scope="col">${canvas}</th>`).join('')}</tr>`;
element('sizes-body').innerHTML = Object.entries(FULL_SIZES).map(([layout, [width, height]]) => `<tr data-size-for="${layout}"><th scope="row">${layout[0].toUpperCase()}${layout.slice(1)}</th>${CANVAS_SCALES.map(([, scale]) => `<td>${Math.round(width * scale)} x ${Math.round(height * scale)}</td>`).join('')}</tr>`).join('');
element('open-sizes').addEventListener('click', () => sizesDialog.showModal());
element('close-sizes').addEventListener('click', () => sizesDialog.close());
sizesDialog.addEventListener('click', (event) => {
  if (event.target === sizesDialog) sizesDialog.close();
});

element('copy').addEventListener('click', async () => {
  if (!owner) {
    say(profileStatus, 'Paste your profile link here first. Then your overlay link is ready to copy.', true);
    profileInput.focus();
    return;
  }
  await copyText(`${location.origin}/overlay?id=${owner.id}`, 'Copied. Paste it into a Browser Source in OBS or Streamlabs.');
  saveNow();
});
element('copy-edit').addEventListener('click', () => {
  if (owner) copyText(`${location.origin}/#edit=${owner.id}.${owner.editKey}`, 'Copied. Anyone with this link can change your overlay, so keep it private.');
});
element('new-session').addEventListener('click', async () => {
  if (!owner) return;
  try {
    await api('POST', `/api/overlays/${owner.id}/session`);
    say(statusLine, 'New session started. Your overlay resets within a minute.');
  } catch (error) {
    say(statusLine, errorText(error), true);
  }
});

addEventListener('resize', drawPreview);
addEventListener('pagehide', () => { saveNow(true); });
document.fonts.ready.then(drawPreview);

async function openSavedOverlay() {
  let saved: typeof owner = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
  } catch {}
  const editLink = location.hash.match(/^#edit=([0-9a-f]{32})\.([0-9a-f]{64})$/);
  if (location.hash.startsWith('#edit=')) history.replaceState(null, '', location.pathname);
  const isReplacing = editLink && saved && saved.id !== editLink[1];
  if (editLink && (!isReplacing || confirm('This browser already has a different overlay saved. Open the one from this link instead? Copy the private edit link for your current overlay first if you still need it.'))) {
    owner = { id: editLink[1], editKey: editLink[2] };
  } else {
    owner = saved;
  }
  if (owner) loadOverlay(owner, saved);
}

async function loadOverlay(opening: NonNullable<typeof owner>, saved: typeof owner) {
  say(profileStatus, 'Loading your overlay...');
  profileInput.disabled = true;
  controls.inert = true;
  try {
    const loaded = await api<OwnerOverlay>('GET', `/api/overlays/${opening.id}`);
    settings = loaded.settings;
    hasUnsavedChanges = false;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(opening));
    showOverlay(loaded);
    const request = ++fontRequest;
    await applyFont(preview, settings.font, () => request === fontRequest).catch(() => {});
    drawPreview();
  } catch (error) {
    const { message } = error as Error;
    if (message !== 'not_found' && message !== 'unauthorized') {
      say(profileStatus, "Couldn't load your overlay. Trying again in a few seconds. Your stream isn't affected.", true);
      setTimeout(() => loadOverlay(opening, saved), 10000);
      return;
    } else {
      say(profileStatus, errorText(error), true);
      if (saved?.id === opening.id && saved.editKey === opening.editKey) localStorage.removeItem(STORAGE_KEY);
      owner = null;
    }
  }
  profileInput.disabled = false;
  controls.inert = false;
}

update();
openSavedOverlay();
