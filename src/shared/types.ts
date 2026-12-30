export const LAYOUTS = ['halo', 'climb', 'classic'] as const;
export const SHOW_KEYS = ['avatar', 'name', 'country', 'rankIcon', 'rankName', 'rating', 'session', 'record', 'recent'] as const;
export const MIN_TEXT_SIZE = 0.7;
export const MAX_TEXT_SIZE = 1.2;
export const MAX_MANUAL_RATING = 9999;
export const MAX_FONT_BYTES = 2 * 1024 * 1024;
export const MAX_FONTS_PER_OVERLAY = 5;
export const MAX_FONT_NAME_LENGTH = 60;

export type Layout = (typeof LAYOUTS)[number];
export type ShowKey = (typeof SHOW_KEYS)[number];
export type Show = Record<ShowKey, boolean>;
export type FontChoice = { source: 'library' | 'imported'; id: string };
export type Rank = { rankName: string; rating: number | null };

export type Settings = {
  layout: Layout;
  background: number;
  textSize: number;
  show: Show;
  font: FontChoice;
  manualRank: Rank | null;
};

export type Player = {
  name: string;
  countryCode: string;
  avatarUrl: string;
  avatarIsFullBody: boolean;
  rankName: string;
  rating: number | string;
  sessionChange: number;
  wins: number;
  losses: number;
  recentGames: boolean[];
};

export type PlayerSnapshot = {
  name: string;
  countryCode: string;
  avatarUrl: string;
  avatarIsFullBody: boolean;
  rank: Rank | null;
  gamesPlayed: number;
  gamesWon: number;
  latestGames: boolean[];
};

export type ImportedFont = { id: string; name: string; format: 'woff2' | 'woff' | 'truetype' | 'opentype'; bytes: number };

export type OverlayState = {
  settings: Settings;
  sessionId: string;
  player: PlayerSnapshot;
  isStale: boolean;
  nextPollSeconds: number;
};

export type OwnerOverlay = {
  id: string;
  profileId: string;
  settings: Settings;
  sessionId: string;
  player: PlayerSnapshot;
  isStale: boolean;
  fonts: ImportedFont[];
};

export type CreatedOverlay = OwnerOverlay & { editKey: string };

export type ErrorCode =
  | 'invalid_profile'
  | 'profile_not_found'
  | 'geoguessr_unavailable'
  | 'invalid_settings'
  | 'invalid_request'
  | 'unauthorized'
  | 'not_found'
  | 'rate_limited'
  | 'font_too_large'
  | 'font_invalid'
  | 'font_limit'
  | 'server_error';

export type ErrorResponse = { error: ErrorCode };

export const DEFAULT_SETTINGS: Settings = {
  layout: 'halo',
  background: 0.72,
  textSize: 1,
  show: { avatar: true, name: true, country: true, rankIcon: true, rankName: true, rating: true, session: true, record: true, recent: true },
  font: { source: 'library', id: 'geist' },
  manualRank: null,
};
