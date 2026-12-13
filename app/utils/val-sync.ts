/**
 * The API's sync delays. `PATCH /val/player/{id}` and `PATCH /val/player/ranks` are open to every
 * visitor, so the API only calls HenrikDev again once the same account (or the crew) has rested this long
 * since the last visitor's sync; until then it answers with the stored data, in the same shape, without
 * saying it skipped anything. `gameon_admin` is never held back.
 */
export const PLAYER_SYNC_COOLDOWN_MS = 2 * 60_000
export const CREW_SYNC_COOLDOWN_MS = 5 * 60_000

/** Cooldown key of one account's sync. */
export const playerSyncKey = (playerId: number | string) => `val:player:${playerId}`
/** Cooldown key of the whole crew's sync. */
export const CREW_SYNC_KEY = 'val:crew'

/**
 * Milliseconds before a sync asked at `syncedAt` may reach Riot again, `0` when it may now (or when
 * nothing was asked). Never more than the cooldown itself, should the clock have gone back.
 */
export function syncCooldownLeft(syncedAt: number | undefined, cooldownMs: number, now: number): number {
  if (syncedAt === undefined || !Number.isFinite(syncedAt) || !Number.isFinite(now)) return 0
  return Math.min(cooldownMs, Math.max(0, syncedAt + cooldownMs - now))
}

/** "1 min 30", "2 min", "45 s": a remaining delay, rounded up to the second. */
export function formatSyncCooldown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest ? `${minutes} min ${String(rest).padStart(2, '0')}` : `${minutes} min`
}
