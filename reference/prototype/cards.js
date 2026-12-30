const TIER_COLORS = { Champion: '61,180,255', Master: '255,107,134', Gold: '249,198,91', Silver: '211,218,222', Bronze: '221,165,125' };
const RANK_NAMES = ['Champion', ...['Master', 'Gold', 'Silver', 'Bronze'].flatMap((tier) => ['I', 'II', 'III', 'IV'].map((level) => `${tier} ${level}`))];
const SHOW_OPTIONS = [
  ['avatar', 'Avatar'], ['name', 'Username'], ['country', 'Country'],
  ['rankIcon', 'Rank icon'], ['rankName', 'Rank name'], ['rating', 'Rating'],
  ['session', 'Session +/\u2212'], ['record', 'Win/loss'], ['recent', 'Last 5 games'],
];
const FULL_SIZES = { halo: [600, 180], climb: [600, 240], classic: [480, 180] };
const CANVAS_SCALES = [['1080p', 1.25], ['1440p', 5 / 3], ['4K', 2.5]];
const AGE_OPACITY = [1, 0.9, 0.8, 0.7, 0.6];

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

function renderCard({ layout, show, background, player }) {
  const tierRgb = TIER_COLORS[player.rankName.split(' ')[0]] ?? TIER_COLORS.Bronze;
  const tint = Math.min(1, background / 0.72);
  const theme = [
    `--tier: rgb(${tierRgb})`,
    `--ground: linear-gradient(135deg, rgba(15,20,30,${background}) 0%, rgba(20,28,45,${background}) 100%)`,
    `--edge: rgba(${tierRgb},${0.45 * tint})`,
    `--glow: ${background > 0 ? `0 2px 16px rgba(${tierRgb},${0.22 * tint}), inset 0 1px 0 rgba(255,255,255,${0.12 * tint})` : 'none'}`,
    `--ink: 0 1px 3px rgba(0,0,0,${0.9 - 0.3 * tint}), 0 2px 8px rgba(0,0,0,${0.55 * (1 - tint)})`,
  ].join('; ');

  const games = player.recentGames.slice(-5);
  const gamesLabel = `Last ${games.length} games, oldest to newest: ${games.map((won) => (won ? 'win' : 'loss')).join(', ')}`;
  const ratingText = typeof player.rating === 'number' ? player.rating.toLocaleString('en-US') : player.rating;
  const gamesPlayed = player.wins + player.losses;
  const countryCode = /^[a-z]{2}$/i.test(player.countryCode) ? player.countryCode.toLowerCase() : 'un';

  const rating = `<span class="rating">${escapeHtml(ratingText)}</span>`;
  const change = `<span class="change ${player.sessionChange < 0 ? 'negative' : 'positive'}"`;
  const changeText = `${player.sessionChange < 0 ? '\u2212' : '+'}${Math.abs(player.sessionChange)}</span>`;
  const name = `<span class="name">${escapeHtml(player.name)}</span>`;
  const record = (className = '') => `<span class="record ${className}">${player.wins}\u2013${player.losses} (${gamesPlayed ? Math.round((100 * player.wins) / gamesPlayed) : 0}%)</span>`;
  const rankIcon = (size) => `<img class="rank-icon" style="width: ${size}px; height: ${size}px" src="assets/ranks/${player.rankName.toLowerCase().replace(' ', '_')}.png" alt="${escapeHtml(player.rankName)} rank icon">`;
  const flag = (width, className = '') => `<img class="flag ${className}" style="width: ${width}px" src="assets/flags/${countryCode}.svg" alt="${countryCode.toUpperCase()} flag">`;
  const avatar = (size) => `<div class="avatar ${player.avatarIsFullBody ? 'full-body' : ''}" style="width: ${size}px; height: ${size}px"><img src="${escapeHtml(player.avatarUrl)}" alt="GeoGuessr avatar"></div>`;

  if (layout === 'halo') {
    const ringHolds = !show.recent ? 'nothing' : show.avatar ? 'avatar' : show.rankIcon ? 'rankIcon' : show.rating ? 'rating' : 'nothing';
    const soloAvatar = show.avatar && !show.recent;
    const flagIsBadge = show.country && show.avatar && !show.name;
    const flagIsInline = show.country && !flagIsBadge;
    const ratingInStack = show.rating && ringHolds !== 'rating';
    const top = show.name || flagIsInline;
    const middle = ratingInStack || show.session;
    const bottom = show.rankName || show.record;
    const stack = top || middle || bottom;
    const iconOnRight = show.rankIcon && ringHolds !== 'rankIcon';
    const arcs = games.map((won, index) => {
      const age = games.length - 1 - index;
      const width = won ? 8 : 5;
      const arc = (color, strokeWidth, opacity) => `<circle cx="44" cy="44" r="38" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-dasharray="33 206" stroke-linecap="round" opacity="${opacity}" transform="rotate(${-114.9 - age * 72} 44 44)"/>`;
      return (age === 0 ? arc('#FFFFFF', width + 5, 1) : '') + arc(won ? '#4FE0A0' : '#FF7A66', width, AGE_OPACITY[age]);
    }).join('');
    const paddingRight = iconOnRight ? 14 : stack ? 20 : soloAvatar ? 21 : 12;
    const paddingLeft = show.recent ? 12 : soloAvatar ? 21 : stack ? 20 : 14;
    return `<div class="card halo" style="${theme}; padding: 0 ${paddingRight}px 0 ${paddingLeft}px">
      ${show.recent ? `<div class="ring">
        <svg role="img" aria-label="${gamesLabel}" width="88" height="88" viewBox="0 0 88 88"><circle cx="44" cy="44" r="38" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="4"/>${arcs}</svg>
        ${ringHolds === 'avatar' ? avatar(56) : ringHolds === 'rankIcon' ? rankIcon(62) : ringHolds === 'rating' ? `<div class="ring-rating">${escapeHtml(ratingText)}</div>` : ''}
        ${flagIsBadge ? flag(28, 'badge') : ''}
      </div>` : ''}
      ${soloAvatar ? `<div class="solo">${avatar(70)}${flagIsBadge ? flag(28, 'badge') : ''}</div>` : ''}
      ${stack ? `<div class="stack">
        ${top ? `<div class="top">${show.name ? name : ''}${flagIsInline ? flag(24) : ''}</div>` : ''}
        ${middle ? `<div class="middle">${ratingInStack ? rating : ''}${show.session ? `${change}>${changeText}` : ''}</div>` : ''}
        ${bottom ? `<div class="bottom">${show.rankName ? `<span class="tier">${escapeHtml(player.rankName)}</span>` : ''}${show.record ? record() : ''}</div>` : ''}
      </div>` : ''}
      ${iconOnRight ? rankIcon(86) : ''}
    </div>`;
  }

  if (layout === 'climb') {
    const levels = [0];
    for (const won of games) levels.push(levels[levels.length - 1] + (won ? 1 : -1));
    const highest = Math.max(...levels);
    const lowest = Math.min(...levels);
    const stepHeight = Math.min(12, 42 / Math.max(1, highest - lowest));
    const pointY = (level) => 30 + ((highest + lowest) / 2 - level) * stepHeight;
    const pointX = (index) => 5 + (90 * index) / Math.max(1, games.length);
    const line = games.length ? levels.map((level, index) => `${pointX(index)},${pointY(level)}`).join(' ') : '5,30 95,30';
    const dots = games.map((won, index) => `<div class="dot ${won ? '' : 'loss'} ${index === games.length - 1 ? 'latest' : ''}" style="left: ${pointX(index + 1)}%; top: ${pointY(levels[index + 1])}px"></div>`).join('');
    const changeOffset = show.recent && games.length ? 2 * (pointY(levels[games.length]) - 30) : show.rating ? 14 : 0;
    const top = show.avatar || show.name || show.country;
    const middle = show.rankIcon || show.rating || show.recent || show.session;
    const bottom = show.rankName || show.record;
    return `<div class="card climb" style="${theme}">
      ${top ? `<div class="top">${show.avatar ? avatar(28) : ''}${show.name ? name : ''}${show.country ? flag(28, show.avatar || show.name ? 'push' : '') : ''}</div>` : ''}
      ${middle ? `<div class="middle ${show.rating || show.recent || show.session ? '' : 'icon-only'}">
        ${show.rankIcon ? rankIcon(76) : ''}
        ${show.rating ? rating : ''}
        ${show.recent ? `<div class="graph" role="img" aria-label="${gamesLabel}"><svg viewBox="0 0 100 60" preserveAspectRatio="none"><polyline points="${line}" fill="none" stroke="#C3CAD6" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>${dots}</div>` : ''}
        ${show.session ? `${change} style="margin-top: ${changeOffset}px">${changeText}` : ''}
      </div>` : ''}
      ${bottom ? `<div class="bottom">${show.rankName ? `<span class="tier">${escapeHtml(player.rankName)}</span>` : ''}${show.record ? record(show.rankName ? 'push' : '') : ''}</div>` : ''}
    </div>`;
  }

  const pills = [0, 1, 2, 3, 4].map((slot) => {
    if (games[slot] === undefined) return '<div class="pill empty"></div>';
    const age = games.length - 1 - slot;
    return `<div class="pill ${games[slot] ? '' : 'loss'} ${age === 0 ? 'latest' : ''}" style="opacity: ${AGE_OPACITY[age]}"></div>`;
  }).join('');
  const top = show.avatar || show.name || show.country;
  const middle = show.rating || show.session;
  const bottom = show.rankName || show.record;
  return `<div class="card classic" style="${theme}">
    ${show.rankIcon ? rankIcon(88) : ''}
    ${top || middle || bottom || show.recent ? `<div class="column ${show.recent ? 'has-games' : ''}">
      ${top ? `<div class="top">${show.avatar ? avatar(22) : ''}${show.name ? name : ''}${show.country ? flag(24, show.avatar || show.name ? 'push' : '') : ''}</div>` : ''}
      ${middle ? `<div class="middle">${show.rating ? rating : ''}${show.session ? `${change}>${changeText}` : ''}</div>` : ''}
      ${bottom ? `<div class="bottom">${show.rankName ? `<span>${escapeHtml(player.rankName)}</span>` : ''}${show.record ? record() : ''}</div>` : ''}
      ${show.recent ? `<div class="pills" role="img" aria-label="${gamesLabel}">${pills}</div>` : ''}
    </div>` : ''}
  </div>`;
}

const SAMPLE_PLAYER = {
  name: 'nyikaaaa', countryCode: 'us', avatarUrl: 'assets/sample-avatar.png', avatarIsFullBody: false,
  rankName: 'Gold II', rating: 684, sessionChange: 38, wins: 4, losses: 2, recentGames: [true, true, false, true, true],
};

function readSettings(search) {
  const params = new URLSearchParams(search);
  const hidden = (params.get('hide') ?? '').split(',');
  const layout = params.get('layout');
  const background = Number(params.get('bg') ?? 72);
  const rankName = RANK_NAMES.includes(params.get('rank')) ? params.get('rank') : SAMPLE_PLAYER.rankName;
  return {
    layout: ['halo', 'climb', 'classic'].includes(layout) ? layout : 'halo',
    background: Number.isFinite(background) ? Math.min(100, Math.max(0, background)) / 100 : 0.72,
    show: Object.fromEntries(SHOW_OPTIONS.map(([key]) => [key, !hidden.includes(key)])),
    rankName,
  };
}
