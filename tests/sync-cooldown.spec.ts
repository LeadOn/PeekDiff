import { expect, test } from '@playwright/test'
import type { Page, Route } from '@playwright/test'

/**
 * The sync buttons against a GameOn API mocked in the browser. After a visitor's sync the API only
 * calls HenrikDev again 2 minutes later for the same account (5 for the crew), answering with the
 * stored data in between: the button waits that long and says so, except for an admin, whom the API
 * never holds back. As in `profile-heatmap.spec.ts`, the server render fails without an API and `[ Réessayer ]`
 * re-reads the player from the browser, where every `/api/gameon` call is answered here.
 */

test.skip(!!process.env.NUXT_PUBLIC_GAME_ON_API_URL, 'a real API is configured: the server render would not fail')

const PLAYER_ID = 7

const player = {
  id: PLAYER_ID,
  nickname: 'Tester',
  profilePictureUrl: null,
  riotGamesNickname: 'Tester',
  riotGamesTagLine: 'EUW',
  valorantPuuid: 'puuid-7',
  valorantRegion: 'eu',
  valorantRefreshedOn: '2026-11-01T10:00:00Z',
  valorantCurrentRank: null,
}

const ADMIN = { sub: 'admin', preferredUsername: 'admin', name: 'Admin', email: null, roles: ['gameon_admin'] }

/** Answers every call the profile makes; returns the account syncs it received. */
async function mockApi(page: Page, options: { admin?: boolean } = {}) {
  const syncs: string[] = []

  await page.route('**/api/auth/session', route => route.fulfill({
    json: options.admin
      ? { authenticated: true, user: ADMIN, expiresAt: Date.now() + 3_600_000, ssoProbed: true }
      : { authenticated: false, user: null, expiresAt: 0, ssoProbed: true },
  }))
  await page.route('https://media.valorant-api.com/**', route => route.abort())

  await page.route('**/api/gameon/**', async (route: Route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api\/gameon/, '')
    if (path === `/val/player/${PLAYER_ID}`) {
      if (route.request().method() === 'PATCH') syncs.push(path)
      return route.fulfill({ json: player })
    }
    if (path === `/val/player/${PLAYER_ID}/rank`) return route.fulfill({ json: [] })
    if (/^\/val\/player\/\d+\/(seasons|mastery|accolades)$/.test(path)) return route.fulfill({ json: [] })
    if (path === `/val/match/player/${PLAYER_ID}`) return route.fulfill({ json: { page: 1, resultsPerPage: 10, total: 0, results: [] } })
    if (path === '/val/player') return route.fulfill({ json: [player] })
    if (path === '/player/me') return route.fulfill({ json: player })
    if (path === '/val/player/ranks' && route.request().method() === 'PATCH') {
      syncs.push(path)
      return route.fulfill({ status: 204, body: '' })
    }
    return route.fulfill({ status: 404, json: 'Not mocked' })
  })

  return syncs
}

async function openProfile(page: Page) {
  await page.goto(`/player/${PLAYER_ID}`)
  await expect(page.getByRole('heading', { name: 'L\'API ne répond pas' })).toBeVisible()
  await page.getByRole('button', { name: 'Réessayer' }).click()
}

test.describe('profile sync cooldown', () => {
  test('after a sync, the button waits 2 minutes and says so, even after leaving the page', async ({ page }) => {
    const syncs = await mockApi(page)
    await openProfile(page)

    await page.getByRole('button', { name: 'Synchroniser' }).click()
    const waiting = page.getByRole('button', { name: 'Déjà à jour' })
    await expect(waiting).toBeDisabled()
    await expect(waiting).toHaveAttribute('title', /^Déjà à jour : réessayez dans (2 min|1 min \d\d)\.$/)
    await expect(page.getByText(/réessayez dans (2 min|1 min \d\d)$/)).toBeVisible()
    expect(syncs).toHaveLength(1)

    // Kept across client navigation: back on the profile, the delay still runs.
    await page.getByRole('link', { name: 'Classement du crew' }).click()
    await expect(page).toHaveURL(/\/$/)
    await page.goBack()
    await expect(page.getByRole('button', { name: 'Déjà à jour' })).toBeDisabled()
    expect(syncs).toHaveLength(1)
  })

  test('an admin is never held back', async ({ page }) => {
    const syncs = await mockApi(page, { admin: true })
    await openProfile(page)

    const button = page.getByRole('button', { name: 'Synchroniser' })
    await button.click()
    await expect.poll(() => syncs.length).toBe(1)
    await expect(button).toBeEnabled()
    await button.click()
    await expect.poll(() => syncs.length).toBe(2)
  })
})

test.describe('crew sync cooldown', () => {
  test('the home chip waits 5 minutes after a crew sync and says so', async ({ page }) => {
    const syncs = await mockApi(page)
    await page.goto('/')
    // The sign-in button is client-only: once it shows, the chip's click handler is live.
    await expect(page.getByRole('button', { name: /^(Se connecter|Connexion)$/ }).first()).toBeVisible()

    const chip = page.getByRole('button', { name: /^Synchro/ })
    await chip.click()
    const waiting = page.getByRole('button', { name: /^Déjà à jour · réessayez dans (5 min|4 min \d\d)$/ })
    await expect(waiting).toBeDisabled()
    await expect(waiting).toHaveAttribute('title', /^Déjà à jour : réessayez dans (5 min|4 min \d\d)\.$/)
    expect(syncs).toEqual(['/val/player/ranks'])
  })
})
