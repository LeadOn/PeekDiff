/** The identity fields `GET /val/player/{id}` decides on; both the API DTOs and the raw accounts carry them. */
interface ProfileCandidate {
  valorantPuuid?: string | null
  riotGamesPUUID?: string | null
  riotGamesNickname?: string | null
  riotGamesTagLine?: string | null
}

/**
 * Whether an account has a profile page. Mirrors the rule behind `GET /val/player/{id}`, which answers
 * 404 for an account with no Valorant PUUID, no Riot PUUID and no complete Riot ID: linking such an
 * account to `/player/{id}` lands on "Page introuvable".
 */
export function hasValorantProfile(player: ProfileCandidate): boolean {
  return !!player.valorantPuuid || !!player.riotGamesPUUID || hasRiotId(player)
}

/** A complete Riot ID: both the game name and the tag. */
export function hasRiotId(player: Pick<ProfileCandidate, 'riotGamesNickname' | 'riotGamesTagLine'>): boolean {
  return !!player.riotGamesNickname && !!player.riotGamesTagLine
}

/**
 * The lengths of the account's columns on the API (`Player.*MaxLength` in GameOn.Domain). A longer
 * name, nickname or (on the admin's Riot ID edit) game name or tag is refused with a 400, and nothing
 * is saved: the inputs stop at these lengths.
 */
export const PLAYER_FIELD_MAX_LENGTH = {
  fullName: 100,
  nickname: 50,
  riotGameName: 150,
  riotTagLine: 10,
} as const

/** The API's names for the account's fields (`TextField` in the API), named for a French sentence. */
const FIELD_LABELS: Record<string, string> = {
  nickname: 'Le pseudo',
  fullName: 'Le nom complet',
  riotGamesNickname: 'Le nom de jeu',
  riotGamesTagLine: 'Le tag',
}

const TOO_LONG = /^(\w+) is longer than (\d+) characters\.$/
const REQUIRED = /^(\w+) is required\.$/

/**
 * The French reading of a field the API refused with a 400. The API names the field in an English
 * sentence ("nickname is longer than 50 characters.", "nickname is required."); only those two shapes,
 * on a known field, are translated. Anything else gives `null`: the caller keeps its own French
 * message and the English sentence is never printed.
 */
export function fieldRefusal(sentence: string): string | null {
  const tooLong = TOO_LONG.exec(sentence.trim())
  const tooLongLabel = tooLong?.[1] ? FIELD_LABELS[tooLong[1]] : undefined
  if (tooLong && tooLongLabel) return `${tooLongLabel} dépasse ${tooLong[2]} caractères.`
  const required = REQUIRED.exec(sentence.trim())
  const requiredLabel = required?.[1] ? FIELD_LABELS[required[1]] : undefined
  return requiredLabel ? `${requiredLabel} est obligatoire.` : null
}

/** The profile's tabs. The overview is the default and never reaches the query string. */
export type ProfileTab = 'overview' | 'style' | 'heatmap' | 'career'

export const PROFILE_TABS: { value: ProfileTab, label: string }[] = [
  { value: 'overview', label: 'Aperçu' },
  { value: 'style', label: 'Style de jeu' },
  { value: 'heatmap', label: 'Heatmap' },
  { value: 'career', label: 'Carrière' },
]

export const DEFAULT_PROFILE_TAB: ProfileTab = 'overview'

/** `?tab=` as the profile reads it: anything unknown is the overview. */
export function parseProfileTab(value: unknown): ProfileTab {
  return PROFILE_TABS.some(tab => tab.value === value) ? value as ProfileTab : DEFAULT_PROFILE_TAB
}
