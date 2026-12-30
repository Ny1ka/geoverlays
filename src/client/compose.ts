import { RANK_NAMES } from '../shared/ranks';
import type { Player, PlayerSnapshot, Rank, Settings } from '../shared/types';
import { renderCard, SHOW_OPTIONS } from './cards';

export type CardStats = Pick<Player, 'sessionChange' | 'wins' | 'losses' | 'recentGames'>;

export function drawCard(host: HTMLElement, settings: Settings, profile: Pick<PlayerSnapshot, 'name' | 'countryCode' | 'avatarUrl' | 'avatarIsFullBody'>, rank: Rank | null, stats: CardStats) {
  const hasIcon = rank !== null && RANK_NAMES.includes(rank.rankName);
  const hasRating = rank !== null && rank.rating !== null;
  const show = {
    ...settings.show,
    rankIcon: settings.show.rankIcon && hasIcon,
    rating: settings.show.rating && hasRating,
    session: settings.show.session && hasRating,
  };
  if (!SHOW_OPTIONS.some(([key]) => show[key]) && SHOW_OPTIONS.some(([key]) => settings.show[key])) show.rankName = true;

  const card = renderCard({
    layout: settings.layout,
    background: settings.background,
    show,
    player: {
      name: profile.name,
      countryCode: profile.countryCode,
      avatarUrl: profile.avatarUrl || '/default-avatar.svg',
      avatarIsFullBody: profile.avatarUrl !== '' && profile.avatarIsFullBody,
      rankName: rank?.rankName ?? 'Unranked',
      rating: rank?.rating ?? 0,
      ...stats,
    },
  });
  host.innerHTML = hasIcon ? card : card.replaceAll('221,165,125', '195,202,214');

  for (const flag of host.querySelectorAll<HTMLImageElement>('.flag')) {
    flag.addEventListener('error', () => { flag.src = '/flags/un.svg'; }, { once: true });
  }
  for (const picture of host.querySelectorAll<HTMLImageElement>('.avatar img')) {
    picture.addEventListener('error', () => {
      picture.parentElement?.classList.remove('full-body');
      picture.src = '/default-avatar.svg';
    }, { once: true });
  }
  if (settings.textSize !== 1) {
    const texts = [...host.querySelectorAll<HTMLElement>('.name, .rating, .ring-rating, .change, .tier, .record, .classic .bottom > span')];
    const sizes = texts.map((text) => parseFloat(getComputedStyle(text).fontSize));
    texts.forEach((text, index) => { text.style.fontSize = `${sizes[index] * settings.textSize}px`; });
  }
}
