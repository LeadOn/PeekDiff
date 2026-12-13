import { expect, test } from '@playwright/test'
import { CREW_SYNC_COOLDOWN_MS, PLAYER_SYNC_COOLDOWN_MS, formatSyncCooldown, playerSyncKey, syncCooldownLeft } from '../app/utils/val-sync'
import { AppError, refusalText } from '../app/lib/types/error'
import { fieldRefusal } from '../app/utils/val-profile'

/**
 * Pure helpers behind the sync buttons' delay and the API's 400 sentences. No server, no browser:
 * these run in the test process itself, alongside the e2e suite.
 */

const T0 = Date.UTC(2026, 11, 13, 20, 0, 0)

test.describe('sync cooldown', () => {
  test('mirrors the API: 2 minutes per account, 5 for the crew', () => {
    expect(PLAYER_SYNC_COOLDOWN_MS).toBe(120_000)
    expect(CREW_SYNC_COOLDOWN_MS).toBe(300_000)
  })

  test('nothing asked yet means no wait', () => {
    expect(syncCooldownLeft(undefined, PLAYER_SYNC_COOLDOWN_MS, T0)).toBe(0)
  })

  test('counts down from the sync, then lets the next one through', () => {
    expect(syncCooldownLeft(T0, PLAYER_SYNC_COOLDOWN_MS, T0)).toBe(120_000)
    expect(syncCooldownLeft(T0, PLAYER_SYNC_COOLDOWN_MS, T0 + 30_000)).toBe(90_000)
    expect(syncCooldownLeft(T0, PLAYER_SYNC_COOLDOWN_MS, T0 + 119_999)).toBe(1)
    expect(syncCooldownLeft(T0, PLAYER_SYNC_COOLDOWN_MS, T0 + 120_000)).toBe(0)
    expect(syncCooldownLeft(T0, CREW_SYNC_COOLDOWN_MS, T0 + 120_000)).toBe(180_000)
    expect(syncCooldownLeft(T0, CREW_SYNC_COOLDOWN_MS, T0 + 600_000)).toBe(0)
  })

  test('never waits longer than the delay, even if the clock went back', () => {
    expect(syncCooldownLeft(T0, PLAYER_SYNC_COOLDOWN_MS, T0 - 3_600_000)).toBe(120_000)
    expect(syncCooldownLeft(Number.NaN, PLAYER_SYNC_COOLDOWN_MS, T0)).toBe(0)
  })

  test('one key per account', () => {
    expect(playerSyncKey(12)).toBe(playerSyncKey('12'))
    expect(playerSyncKey(12)).not.toBe(playerSyncKey(13))
  })

  test('words the remaining delay in minutes and seconds, rounded up', () => {
    expect(formatSyncCooldown(120_000)).toBe('2 min')
    expect(formatSyncCooldown(90_000)).toBe('1 min 30')
    expect(formatSyncCooldown(65_000)).toBe('1 min 05')
    expect(formatSyncCooldown(60_000)).toBe('1 min')
    expect(formatSyncCooldown(59_001)).toBe('1 min')
    expect(formatSyncCooldown(45_000)).toBe('45 s')
    expect(formatSyncCooldown(1)).toBe('1 s')
    expect(formatSyncCooldown(0)).toBe('0 s')
  })
})

test.describe('refusalText', () => {
  test('reads the plain sentence a refusal carries', () => {
    const error = new AppError('[PATCH] 400 Bad Request', 400, 'nickname is longer than 50 characters.')
    expect(refusalText(error)).toBe('nickname is longer than 50 characters.')
  })

  test('answers an empty string when there is no sentence', () => {
    expect(refusalText(new AppError('Bad Request', 400, { title: 'Bad Request' }))).toBe('')
    expect(refusalText(new AppError('Bad Request', 400))).toBe('')
    expect(refusalText(new Error('boom'))).toBe('')
    expect(refusalText(null)).toBe('')
  })
})

test.describe('fieldRefusal', () => {
  test('puts the two field sentences in French', () => {
    expect(fieldRefusal('nickname is longer than 50 characters.')).toBe('Le pseudo dépasse 50 caractères.')
    expect(fieldRefusal(' riotGamesTagLine is longer than 10 characters. ')).toBe('Le tag dépasse 10 caractères.')
    expect(fieldRefusal('nickname is required.')).toBe('Le pseudo est obligatoire.')
  })

  test('never hands back an English sentence it cannot read', () => {
    expect(fieldRefusal('That Riot ID is already used by another player.')).toBeNull()
    expect(fieldRefusal('rules is required.')).toBeNull()
    expect(fieldRefusal('')).toBeNull()
  })
})
