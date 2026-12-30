const SAMPLE_RATINGS = [1612, 1130, 1048, 975, 890, 812, 684, 645, 610, 566, 512, 455, 402, 330, 254, 186, 118];
const settings = { layout: 'halo', background: 72, show: Object.fromEntries(SHOW_OPTIONS.map(([key]) => [key, true])) };
let player = { ...SAMPLE_PLAYER };

const toggles = document.getElementById('toggles');
const backgroundSlider = document.getElementById('background');
const rankSelect = document.getElementById('rank');
const statusLine = document.getElementById('status');

toggles.innerHTML = SHOW_OPTIONS.map(([key, label]) => `<button type="button" class="toggle" data-show="${key}">${label}</button>`).join('');
rankSelect.innerHTML = RANK_NAMES.map((rankName) => `<option>${rankName}</option>`).join('');

function update() {
  document.getElementById('preview').innerHTML = renderCard({ ...settings, background: settings.background / 100, player });
  document.getElementById('background-text').textContent = `${settings.background}%`;
  backgroundSlider.value = settings.background;
  rankSelect.value = player.rankName;
  for (const button of document.querySelectorAll('.layout')) button.setAttribute('aria-pressed', button.dataset.layout === settings.layout);
  for (const row of document.querySelectorAll('[data-size-for]')) row.classList.toggle('current', row.dataset.sizeFor === settings.layout);
  for (const button of toggles.children) button.setAttribute('aria-pressed', settings.show[button.dataset.show]);
}

document.querySelector('.layouts').addEventListener('click', (event) => {
  const button = event.target.closest('.layout');
  if (!button) return;
  settings.layout = button.dataset.layout;
  update();
});

toggles.addEventListener('click', (event) => {
  const key = event.target.dataset.show;
  if (!key) return;
  settings.show[key] = !settings.show[key];
  update();
});

backgroundSlider.addEventListener('input', () => {
  settings.background = Number(backgroundSlider.value);
  update();
});

rankSelect.addEventListener('change', () => {
  player = { ...player, rankName: rankSelect.value, rating: SAMPLE_RATINGS[RANK_NAMES.indexOf(rankSelect.value)] };
  update();
});

document.querySelector('.testing').addEventListener('click', (event) => {
  const game = event.target.dataset.game;
  if (!game) return;
  if (game === 'reset') {
    player = { ...player, sessionChange: 0, wins: 0, losses: 0, recentGames: [] };
  } else {
    const won = game === 'win';
    const ratingStep = won ? 19 : -17;
    player = {
      ...player,
      rating: player.rating + ratingStep,
      sessionChange: player.sessionChange + ratingStep,
      wins: player.wins + (won ? 1 : 0),
      losses: player.losses + (won ? 0 : 1),
      recentGames: [...player.recentGames, won].slice(-5),
    };
  }
  update();
});

const sizesDialog = document.getElementById('sizes');
document.getElementById('sizes-head').innerHTML = `<tr><th scope="col">Layout</th>${CANVAS_SCALES.map(([canvas]) => `<th scope="col">${canvas}</th>`).join('')}</tr>`;
document.getElementById('sizes-body').innerHTML = Object.entries(FULL_SIZES).map(([layout, [width, height]]) => `<tr data-size-for="${layout}"><th scope="row">${layout[0].toUpperCase()}${layout.slice(1)}</th>${CANVAS_SCALES.map(([, scale]) => `<td>${Math.round(width * scale)} x ${Math.round(height * scale)}</td>`).join('')}</tr>`).join('');
document.getElementById('open-sizes').addEventListener('click', () => sizesDialog.showModal());
document.getElementById('close-sizes').addEventListener('click', () => sizesDialog.close());
sizesDialog.addEventListener('click', (event) => {
  if (event.target === sizesDialog) sizesDialog.close();
});

document.getElementById('copy').addEventListener('click', async () => {
  const link = new URL('overlay.html', location.href);
  link.searchParams.set('layout', settings.layout);
  link.searchParams.set('bg', settings.background);
  link.searchParams.set('rank', player.rankName);
  const hidden = SHOW_OPTIONS.map(([key]) => key).filter((key) => !settings.show[key]);
  if (hidden.length) link.searchParams.set('hide', hidden.join(','));
  try {
    await navigator.clipboard.writeText(link.href);
    statusLine.textContent = 'Copied. This prototype link shows sample stats.';
  } catch {
    statusLine.textContent = link.href;
  }
});

update();
