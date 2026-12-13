import { expect, test } from '@playwright/test'
import type { Page, Route } from '@playwright/test'

/**
 * The settings form against a session and a GameOn API mocked in the browser. The API refuses a name
 * longer than its column with a 400 whose body is a plain sentence naming the field: the inputs stop
 * at those lengths, and the page shows that sentence rather than a generic failure.
 */

const me = {
  id: 7,
  nickname: 'Tester',
  fullName: 'Test Er',
  profilePictureUrl: null,
  riotGamesNickname: 'Tester',
  riotGamesTagLine: 'EUW',
  valorantPuuid: 'puuid-7',
}

const USER = { sub: 'tester', preferredUsername: 'tester', name: 'Test Er', email: null, roles: [] }

async function mockApi(page: Page, patch: { status: number, json: unknown }) {
  await page.route('**/api/auth/session', route => route.fulfill({
    json: { authenticated: true, user: USER, expiresAt: Date.now() + 3_600_000, ssoProbed: true },
  }))
  await page.route('https://media.valorant-api.com/**', route => route.abort())
  await page.route('**/api/gameon/**', async (route: Route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api\/gameon/, '')
    if (path === '/player/me') {
      return route.request().method() === 'PATCH' ? route.fulfill(patch) : route.fulfill({ json: me })
    }
    return route.fulfill({ status: 404, json: 'Not mocked' })
  })
}

test.describe('settings form', () => {
  test('the name inputs stop at the API\'s lengths', async ({ page }) => {
    await mockApi(page, { status: 200, json: me })
    await page.goto('/settings')

    await expect(page.getByLabel('Nom complet')).toHaveAttribute('maxlength', '100')
    await expect(page.getByLabel('Pseudo')).toHaveAttribute('maxlength', '50')
  })

  test('a field the API refuses shows its reason in French', async ({ page }) => {
    await mockApi(page, { status: 400, json: 'nickname is longer than 50 characters.' })
    await page.goto('/settings')

    await expect(page.getByLabel('Pseudo')).toHaveValue('Tester')
    await page.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(page.getByRole('alert')).toHaveText('Le pseudo dépasse 50 caractères. Rien n\'a été enregistré.')
  })
})
