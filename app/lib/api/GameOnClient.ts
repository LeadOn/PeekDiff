import { BaseApiService, encodePathSegment as segment } from './BaseApiService'
import type { RequestOptions } from './BaseApiService'
import type { LinkSmurfAccountResultDto, PlayerAccountDto, PlayerUpdateDto, SetCrewMembershipResultDto, ValAccoladeSummaryDto, ValAgentMasteryDto, ValBackgroundQueueStatusDto, ValGameDto, ValGameTimelineDto, ValGlobalStatsDto, ValHeatmapDto, ValHeatmapType, ValHomeStatsDto, ValHomeWindow, ValListResultDto, ValPlayerDto, ValPremierTeamDto, ValRankHistoryDto, ValRankHistoryGranularity, ValSeasonResultDto, ValSide, ValStatsPeriod } from '../types'

/**
 * Filters of the profile's performance recap and match history. `queues` are API queue ids;
 * `agentName` is the agent's English name as the API stores it ("Jett", "KAY/O").
 */
export interface ValPlayerFilters {
  period?: ValStatsPeriod
  queues?: string[]
  agentName?: string
}

/**
 * GameOn API client.
 *
 * It never targets the API directly but the Nitro proxy at `/api/gameon`, which sets the
 * `Authorization` header from the httpOnly session cookies. No token therefore passes through
 * browser code, and there is no auth header to manage here.
 *
 * Every method accepts an `AbortSignal`: callers are expected to pass one so the request is
 * cancelled when the component unmounts or a filter changes.
 */
export class GameOnClient extends BaseApiService {
  private static opts(signal?: AbortSignal): RequestOptions {
    return signal ? { signal } : {}
  }

  /**
   * The crew with each member's current rank, peak and 7-day RR move. `includeOutOfCrew=false` is
   * pinned even though it is the API's default today: every consumer assumes crew membership. Smurfs
   * are NOT filtered here (`includeSmurfs` defaults to `true`): the ladder hides them with a view
   * filter of its own and still needs them to resolve a smurf's main.
   *
   * `includeWithoutValorant=false` keeps only accounts with Valorant data (a Valorant PUUID and a
   * stored rank or game); the API defaults to `true`, every account with a Riot ID, League of Legends
   * players included. Sent only when given. An API older than 7.12.0 ignores it.
   */
  public getValPlayers(filters: { archived?: boolean, includeWithoutValorant?: boolean } = {}, signal?: AbortSignal) {
    const params = new URLSearchParams({ archived: String(filters.archived ?? false), includeOutOfCrew: 'false' })
    if (filters.includeWithoutValorant !== undefined) params.set('includeWithoutValorant', String(filters.includeWithoutValorant))
    return this.get<ValPlayerDto[]>(`/val/player?${params.toString()}`, GameOnClient.opts(signal))
  }

  /**
   * One account with its performance recap (`valorantPerformanceStats`) over `period`, `queues` and
   * `agentName`, its smurfs and its main agent. Unknown ids answer 404.
   */
  public getValPlayerById(id: string | number, filters: ValPlayerFilters = {}, signal?: AbortSignal) {
    const params = new URLSearchParams()
    if (filters.period) params.set('period', filters.period)
    if (filters.queues?.length) params.set('queues', filters.queues.join(','))
    if (filters.agentName) params.set('agentName', filters.agentName)
    const query = params.toString()
    return this.get<ValPlayerDto>(`/val/player/${segment(id)}${query ? `?${query}` : ''}`, GameOnClient.opts(signal))
  }

  /**
   * Re-synchronises an account with Riot (profile, rank and its last 10 games) and returns it. Slow:
   * the API calls HenrikDev. The response carries no performance recap; re-read the profile after.
   * Within 2 minutes of a visitor's sync of the same account, the API skips HenrikDev and answers with
   * the stored account, same shape, saying nothing (`gameon_admin` aside): see `useSyncCooldown`.
   */
  public refreshValPlayer(id: string | number, signal?: AbortSignal) {
    return this.patch<ValPlayerDto>(`/val/player/${segment(id)}`, null, GameOnClient.opts(signal))
  }

  /**
   * A player's games, newest first, each with its ten participants; with `agentName`, only those where
   * the player played that agent. 404 when the account has no
   * Valorant PUUID. The first call for an account with no stored game synchronises its last 10 games
   * from HenrikDev before answering, so it can be slow.
   */
  public getValPlayerMatches(id: string | number, options: { page?: number, size?: number, queues?: string[], agentName?: string } = {}, signal?: AbortSignal) {
    const params = new URLSearchParams()
    params.set('page', String(options.page ?? 1))
    params.set('size', String(options.size ?? 10))
    if (options.queues?.length) params.set('queues', options.queues.join(','))
    if (options.agentName) params.set('agentName', options.agentName)
    return this.get<ValListResultDto<ValGameDto>>(`/val/match/player/${segment(id)}?${params.toString()}`, GameOnClient.opts(signal))
  }

  /**
   * Rank history, oldest first. Without `granularity`, the last `limit` raw entries (API default
   * 50). With one, one entry per bucket over `days`, gaps filled with the last known rank.
   */
  public getValRankHistory(id: string | number, options: { granularity?: ValRankHistoryGranularity, days?: number, limit?: number } = {}, signal?: AbortSignal) {
    const params = new URLSearchParams()
    if (options.granularity) params.set('granularity', options.granularity)
    if (options.days !== undefined) params.set('days', String(options.days))
    if (options.limit !== undefined) params.set('limit', String(options.limit))
    const query = params.toString()
    return this.get<ValRankHistoryDto[]>(`/val/player/${segment(id)}/rank${query ? `?${query}` : ''}`, GameOnClient.opts(signal))
  }

  /**
   * End-of-act results, oldest act first. Added on 2026-11: an older API answers 404, which means
   * "nothing to show", not a failure.
   */
  public getValPlayerSeasons(id: string | number, signal?: AbortSignal) {
    return this.get<ValSeasonResultDto[]>(`/val/player/${segment(id)}/seasons`, GameOnClient.opts(signal))
  }

  /** Agent mastery, highest level first; refreshed once a day upstream. 404 on an API older than 2026-11. */
  public getValPlayerMastery(id: string | number, signal?: AbortSignal) {
    return this.get<ValAgentMasteryDto[]>(`/val/player/${segment(id)}/mastery`, GameOnClient.opts(signal))
  }

  /** End-of-game stars, all-time rows first, then per act. 404 on an API older than 2026-11. */
  public getValPlayerAccolades(id: string | number, signal?: AbortSignal) {
    return this.get<ValAccoladeSummaryDto[]>(`/val/player/${segment(id)}/accolades`, GameOnClient.opts(signal))
  }

  /**
   * Where the player killed from (`Kills`) or fell (`Deaths`) on one map, by its English name
   * ("Ascent"); without `side`, both sides. 404 on an API older than 2026-11, 400 without a map.
   */
  public getValPlayerHeatmap(
    id: string | number,
    filters: { map: string, type: ValHeatmapType, side?: ValSide, period?: ValStatsPeriod, queues?: string[] },
    signal?: AbortSignal,
  ) {
    const params = new URLSearchParams({ map: filters.map, type: filters.type })
    if (filters.side) params.set('side', filters.side)
    if (filters.period) params.set('period', filters.period)
    if (filters.queues?.length) params.set('queues', filters.queues.join(','))
    return this.get<ValHeatmapDto>(`/val/player/${segment(id)}/heatmap?${params.toString()}`, GameOnClient.opts(signal))
  }

  /** A Premier team, by the `valorantPremierTeamId` of one of its members. 404 when unknown. */
  public getValPremierTeam(teamId: string, signal?: AbortSignal) {
    return this.get<ValPremierTeamDto>(`/val/premier/${segment(teamId)}`, GameOnClient.opts(signal))
  }

  /**
   * The home recap: the crew's competitive activity over `window` against the week before, the player
   * of the week, and the crew records of the last 30 days. Crew only, like `getValPlayers`.
   */
  public getValHome(includeSmurfs: boolean, window: ValHomeWindow = 'Last7Days', signal?: AbortSignal) {
    return this.get<ValHomeStatsDto>(`/val/home?includeSmurfs=${includeSmurfs}&includeOutOfCrew=false&window=${window}`, GameOnClient.opts(signal))
  }

  /**
   * The crew's awards and most played agents and maps over `period`: competitive only when
   * `rankedOnly`, every counted mode otherwise. Crew only, like `getValPlayers`; excluded smurfs are
   * dropped, not merged into their main.
   */
  public getValGlobalStats(filters: { period: ValStatsPeriod, rankedOnly: boolean, includeSmurfs: boolean }, signal?: AbortSignal) {
    const params = new URLSearchParams({
      period: filters.period,
      rankedOnly: String(filters.rankedOnly),
      includeSmurfs: String(filters.includeSmurfs),
      includeOutOfCrew: 'false',
    })
    return this.get<ValGlobalStatsDto>(`/val/stats/global?${params.toString()}`, GameOnClient.opts(signal))
  }

  /** The crew's latest games, newest first, each with its ten participants. */
  public getValLastMatches(options: { size?: number, includeSmurfs?: boolean } = {}, signal?: AbortSignal) {
    const params = new URLSearchParams({
      page: '1',
      size: String(options.size ?? 10),
      includeSmurfs: String(options.includeSmurfs ?? true),
      includeOutOfCrew: 'false',
    })
    return this.get<ValListResultDto<ValGameDto>>(`/val/match/last?${params.toString()}`, GameOnClient.opts(signal))
  }

  /** One game with its teams and ten participants (stats included). Unknown ids answer 404. */
  public getValMatch(matchId: string, signal?: AbortSignal) {
    return this.get<ValGameDto>(`/val/match/${segment(matchId)}`, GameOnClient.opts(signal))
  }

  /** A game's rounds and kills, in order. Unknown ids answer 404. */
  public getValMatchTimeline(matchId: string, signal?: AbortSignal) {
    return this.get<ValGameTimelineDto>(`/val/match/${segment(matchId)}/rounds`, GameOnClient.opts(signal))
  }

  // --- Admin space. Routes marked `gameon_admin` are refused upstream to anyone else; the others are
  // anonymous on the API and merely called from the admin UI. ---

  /**
   * Every GameOn account of one `archived` value: crew or not, smurfs included, and — unlike
   * `GET /val/player` — accounts without a Riot ID too, the ones an admin most needs to see.
   */
  public getPlayerAccounts(archived: boolean, signal?: AbortSignal) {
    return this.get<PlayerAccountDto[]>(`/player?archived=${archived}`, GameOnClient.opts(signal))
  }

  /**
   * The Valorant side of every account with a Riot ID, crew or not, smurfs included: ranks and cards.
   * Leaves `includeWithoutValorant` to the API's default on purpose: the admin must still see accounts
   * without Valorant data, to give them a Riot ID or link them as smurfs.
   */
  public getValAccounts(archived: boolean, signal?: AbortSignal) {
    return this.get<ValPlayerDto[]>(`/val/player?archived=${archived}&includeOutOfCrew=true&includeSmurfs=true`, GameOnClient.opts(signal))
  }

  /**
   * Re-reads every crew member's profile and rank from Riot. Slow; answers `204`. Within 5 minutes of
   * a visitor's crew sync, the API skips the work and still answers `204` (`gameon_admin` aside).
   */
  public async refreshAllValRanks(signal?: AbortSignal): Promise<void> {
    await this.patch<unknown>('/val/player/ranks', null, GameOnClient.opts(signal))
  }

  /**
   * Points an account at another Riot ID, then re-synchronises it. `gameon_admin`. `409` when another
   * account already uses that Riot ID, `400` when the game name or tag is too long (a plain English
   * sentence naming the field); nothing is saved either way.
   */
  public updateValRiotId(playerId: number, gameName: string, tagLine: string, signal?: AbortSignal) {
    const params = new URLSearchParams({ riotGamesNickname: gameName, riotGamesTagLine: tagLine })
    return this.patch<ValPlayerDto>(`/val/player/${segment(playerId)}/admin?${params.toString()}`, null, GameOnClient.opts(signal))
  }

  /**
   * Moves an account in or out of the crew. `gameon_admin`; `404` for an unknown account. The flag is
   * the account's, shared with League of Legends: JungleDiff sees the change too. A main leaving takes
   * its smurfs with it; coming back does not bring them back.
   */
  public setValCrewMembership(playerId: number, inCrew: boolean, signal?: AbortSignal) {
    return this.patch<SetCrewMembershipResultDto>(`/val/player/${segment(playerId)}/crew?inCrew=${inCrew}`, null, GameOnClient.opts(signal))
  }

  /**
   * Archives or restores an account, for every game. `gameon_admin`; `404` for an unknown account.
   * Never `PATCH /player` for this: that route also rewrites `keycloakId` with whatever it is sent.
   */
  public setPlayerArchived(playerId: number, archived: boolean, signal?: AbortSignal) {
    return this.patch<PlayerAccountDto>(`/player/${segment(playerId)}/archived?archived=${archived}`, null, GameOnClient.opts(signal))
  }

  /**
   * Attaches a Riot account to a main as its smurf (shared with League of Legends). `gameon_admin`. An
   * unknown account is created outside the crew, the stored games it played are re-attached, then it
   * is synchronised from HenrikDev — up to a minute on a busy quota. `404`: main or Riot account
   * unknown. `409`: the main is itself a smurf, or the account belongs to someone else.
   */
  public linkValSmurf(mainPlayerId: number, gameName: string, tagLine: string, signal?: AbortSignal) {
    const params = new URLSearchParams({ riotGamesNickname: gameName, riotGamesTagLine: tagLine })
    return this.post<LinkSmurfAccountResultDto>(`/val/player/${segment(mainPlayerId)}/smurfs?${params.toString()}`, null, GameOnClient.opts(signal))
  }

  /** Detaches a smurf from its main; the account and its history stay. `gameon_admin`; `404` if unknown. */
  public unlinkValSmurf(smurfId: number, signal?: AbortSignal) {
    return this.delete<PlayerAccountDto>(`/val/player/smurfs/${segment(smurfId)}`, GameOnClient.opts(signal))
  }

  /**
   * Fetches a game from HenrikDev and stores it (or refreshes it). `404` when HenrikDev does not know
   * it. Without `region`, the API uses the stored one, else "eu".
   */
  public importValMatch(matchId: string, region?: string, signal?: AbortSignal) {
    const query = region ? `?region=${encodeURIComponent(region)}` : ''
    return this.post<ValGameDto>(`/val/match/${segment(matchId)}/update${query}`, null, GameOnClient.opts(signal))
  }

  // --- Valorant data maintenance (`gameon_admin`). The three queuing routes answer `202` with the
  // state of the API's background queue, which lives in memory: a redeploy empties it. ---

  /** Queues the import of the history HenrikDev stored, for one account or, without one, all. Long. */
  public queueValBackfill(playerId?: number, signal?: AbortSignal) {
    const query = playerId === undefined ? '' : `?playerId=${playerId}`
    return this.post<ValBackgroundQueueStatusDto>(`/val/admin/backfill${query}`, null, GameOnClient.opts(signal))
  }

  /** Queues the reimport of stored games (one HenrikDev call each), since `since` (ISO, UTC) when given. */
  public queueValReimport(options: { playerId?: number, since?: string } = {}, signal?: AbortSignal) {
    const params = new URLSearchParams()
    if (options.playerId !== undefined) params.set('playerId', String(options.playerId))
    if (options.since) params.set('since', options.since)
    const query = params.toString()
    return this.post<ValBackgroundQueueStatusDto>(`/val/admin/reimport${query ? `?${query}` : ''}`, null, GameOnClient.opts(signal))
  }

  /** Queues the refresh of accolades, agent mastery and Premier team; it also runs daily on its own. */
  public queueValExtras(playerId?: number, signal?: AbortSignal) {
    const query = playerId === undefined ? '' : `?playerId=${playerId}`
    return this.post<ValBackgroundQueueStatusDto>(`/val/admin/extras${query}`, null, GameOnClient.opts(signal))
  }

  /**
   * Recomputes every derived figure of the stored games from the database alone, since `since` when
   * given. Synchronous and slow; answers the number of games recomputed.
   */
  public recomputeValStats(since?: string, signal?: AbortSignal) {
    const query = since ? `?since=${encodeURIComponent(since)}` : ''
    return this.post<number>(`/val/admin/recompute-stats${query}`, null, GameOnClient.opts(signal))
  }

  /** The background queue: what runs, what waits, the latest results. */
  public getValBackgroundQueue(signal?: AbortSignal) {
    return this.get<ValBackgroundQueueStatusDto>('/val/admin/queue', GameOnClient.opts(signal))
  }

  /** The signed-in user's GameOn account (`GET /player/me`), for the header and the "Vous" badges. */
  public getCurrentPlayer(signal?: AbortSignal) {
    return this.get<ValPlayerDto>('/player/me', GameOnClient.opts(signal))
  }

  /**
   * Updates the signed-in user's identity and Riot ID (`PATCH /player/me`). `409` when another account
   * already uses that Riot ID, `400` when a name is too long or the nickname empty (a plain English
   * sentence naming the field); then nothing is saved, names included.
   */
  public updateCurrentPlayer(data: PlayerUpdateDto, signal?: AbortSignal) {
    return this.patch<ValPlayerDto>('/player/me', data, GameOnClient.opts(signal))
  }
}
