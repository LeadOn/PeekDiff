import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import type { ChangelogRelease } from '../app/lib/types/changelog'
import { LAST_SEEN_STORAGE_KEY, compareVersions, groupEntries, parseSemver, releasesToShow, sortReleases } from '../app/utils/changelog'
import { parseInline, parseMarkdown, safeHref } from '../app/utils/markdown'

/**
 * The players' changelog: the "Quoi de neuf" selection, the semantic-version order it rests on, the
 * Markdown reader and `scripts/changelog.js` run on throwaway folders (no server, no browser), then
 * the dialog and `/changelog` against the build, whatever `changelog.json` holds today.
 */

const release = (version: string, entries = 1): ChangelogRelease => ({
  version,
  date: '2026-12-12T10:00:00.000Z',
  title: null,
  entries: Array.from({ length: entries }, (_, index) => ({ kind: 'feature' as const, scope: null, text: `${version} #${index}` })),
})

test.describe('semantic versions', () => {
  test('reads versions, with or without a "v", and refuses the rest', () => {
    expect(parseSemver('1.4.0')).toEqual({ major: 1, minor: 4, patch: 0, prerelease: [] })
    expect(parseSemver('v2.0.0-beta.1+build.5')).toEqual({ major: 2, minor: 0, patch: 0, prerelease: ['beta', '1'] })
    for (const bad of ['1.4', '01.2.3', '1.2.3.4', '', 'latest', null, undefined]) expect(parseSemver(bad)).toBeNull()
  })

  test('orders numerically, not as text', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBe(1)
    expect(compareVersions('1.9.9', '1.10.0')).toBe(-1)
    expect(compareVersions('2.0.0', '10.0.0')).toBe(-1)
    expect(compareVersions('1.0.1', '1.0.1')).toBe(0)
    expect(compareVersions('1.0.1', 'nope')).toBeNull()
  })

  test('puts a pre-release before its final version, ordered as SemVer §11 says', () => {
    const order = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0']
    for (let index = 1; index < order.length; index++) {
      expect(compareVersions(order[index - 1]!, order[index]!), `${order[index - 1]} < ${order[index]}`).toBe(-1)
    }
    expect(compareVersions('1.0.0+build.1', '1.0.0+build.2')).toBe(0)
  })

  test('sorts releases newest first and drops unreadable versions', () => {
    const sorted = sortReleases([release('1.9.0'), release('garbage'), release('1.10.0'), release('1.10.0-rc.1')])
    expect(sorted.map(item => item.version)).toEqual(['1.10.0', '1.10.0-rc.1', '1.9.0'])
  })
})

test.describe('releasesToShow', () => {
  const history = ['1.6.0', '1.5.0', '1.4.0', '1.3.0', '1.2.0', '1.1.0', '1.0.0'].map(version => release(version))

  test('shows nothing for an empty changelog', () => {
    expect(releasesToShow([], '1.0.0', null)).toEqual([])
    expect(releasesToShow([], '1.0.0', '0.9.0')).toEqual([])
  })

  test('shows the latest release alone on a first visit', () => {
    expect(releasesToShow(history, '1.6.0', null).map(item => item.version)).toEqual(['1.6.0'])
    expect(releasesToShow(history, '1.6.0', 'not a version').map(item => item.version)).toEqual(['1.6.0'])
  })

  test('shows every release after the last one seen, newest first, five at most', () => {
    expect(releasesToShow(history, '1.6.0', '1.4.0').map(item => item.version)).toEqual(['1.6.0', '1.5.0'])
    expect(releasesToShow(history, '1.6.0', '0.1.0').map(item => item.version)).toEqual(['1.6.0', '1.5.0', '1.4.0', '1.3.0', '1.2.0'])
    expect(releasesToShow(history, '1.6.0', '1.0.0', 2).map(item => item.version)).toEqual(['1.6.0', '1.5.0'])
  })

  test('shows nothing once the current version is seen, or a newer one after a rollback', () => {
    expect(releasesToShow(history, '1.6.0', '1.6.0')).toEqual([])
    expect(releasesToShow(history, '1.5.0', '1.6.0')).toEqual([])
  })

  test('never announces a release newer than the running version', () => {
    expect(releasesToShow(history, '1.4.0', '1.2.0').map(item => item.version)).toEqual(['1.4.0', '1.3.0'])
    expect(releasesToShow(history, '1.4.0', null).map(item => item.version)).toEqual(['1.4.0'])
  })

  test('compares as SemVer: 1.10.0 follows 1.9.0, a pre-release precedes its final version', () => {
    const releases = [release('1.10.0'), release('1.9.0'), release('1.10.0-rc.1')]
    expect(releasesToShow(releases, '1.10.0', '1.9.0').map(item => item.version)).toEqual(['1.10.0', '1.10.0-rc.1'])
    expect(releasesToShow(releases, '1.10.0', '1.10.0-rc.1').map(item => item.version)).toEqual(['1.10.0'])
  })

  test('skips releases players would not notice', () => {
    const releases = [release('1.2.0', 0), release('1.1.0'), release('1.0.0')]
    expect(releasesToShow(releases, '1.2.0', null).map(item => item.version)).toEqual(['1.1.0'])
    expect(releasesToShow(releases, '1.2.0', '1.0.0').map(item => item.version)).toEqual(['1.1.0'])
    expect(releasesToShow(releases, '1.2.0', '1.1.0')).toEqual([])
  })

  test('shows nothing when the running version is unreadable', () => {
    expect(releasesToShow(history, 'dev', null)).toEqual([])
  })
})

test('groups entries under Nouveautés, Améliorations and Corrections, empty sections left out', () => {
  const groups = groupEntries([
    { kind: 'fix', scope: null, text: 'a' },
    { kind: 'feature', scope: 'stats', text: 'b' },
    { kind: 'fix', scope: null, text: 'c' },
  ])
  expect(groups.map(group => [group.title, group.entries.map(entry => entry.text)])).toEqual([
    ['Nouveautés', ['b']],
    ['Corrections', ['a', 'c']],
  ])
})

test.describe('Markdown reader', () => {
  test('reads emphasis, code and links', () => {
    expect(parseInline('Les **stats** se *filtrent* par `saison`.')).toEqual([
      { type: 'text', value: 'Les ' },
      { type: 'strong', children: [{ type: 'text', value: 'stats' }] },
      { type: 'text', value: ' se ' },
      { type: 'em', children: [{ type: 'text', value: 'filtrent' }] },
      { type: 'text', value: ' par ' },
      { type: 'code', value: 'saison' },
      { type: 'text', value: '.' },
    ])
    expect(parseInline('Voir [les records](/stats).')).toEqual([
      { type: 'text', value: 'Voir ' },
      { type: 'link', href: '/stats', external: false, children: [{ type: 'text', value: 'les records' }] },
      { type: 'text', value: '.' },
    ])
  })

  test('keeps raw HTML and unsafe links as plain text', () => {
    expect(parseInline('<img src=x onerror=alert(1)>')).toEqual([{ type: 'text', value: '<img src=x onerror=alert(1)>' }])
    expect(parseInline('[clic](javascript:alert(1))')).toEqual([{ type: 'text', value: 'clic' }])
    expect(safeHref('//evil.example')).toBeNull()
    expect(safeHref('data:text/html,hi')).toBeNull()
    expect(safeHref('https://www.junglediff.fr')).toEqual({ href: 'https://www.junglediff.fr/', external: true })
  })

  test('leaves snake_case and lone markers alone', () => {
    expect(parseInline('include_smurfs vaut 2 * 3')).toEqual([{ type: 'text', value: 'include_smurfs vaut 2 * 3' }])
    expect(parseInline('un \\*vrai\\* astérisque')).toEqual([{ type: 'text', value: 'un *vrai* astérisque' }])
  })

  test('splits paragraphs and lists', () => {
    expect(parseMarkdown('Première ligne\nsuite.\n\n- un\n- deux\n  suite')).toEqual([
      { type: 'paragraph', children: [{ type: 'text', value: 'Première ligne suite.' }] },
      { type: 'list', items: [[{ type: 'text', value: 'un' }], [{ type: 'text', value: 'deux suite' }]] },
    ])
  })
})

test.describe('scripts/changelog.js', () => {
  const script = path.resolve('scripts/changelog.js')

  /** A throwaway project: a package.json at `version` and the given fragments. */
  function project(version: string, fragments: Record<string, string>): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'peekdiff-changelog-'))
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'tmp', version }))
    fs.mkdirSync(path.join(dir, '.changes'))
    fs.writeFileSync(path.join(dir, '.changes', 'README.md'), '# not a fragment\n')
    for (const [name, content] of Object.entries(fragments)) fs.writeFileSync(path.join(dir, '.changes', name), content)
    return dir
  }

  function run(dir: string, ...args: string[]): { code: number, stdout: string, stderr: string } {
    try {
      const stdout = execFileSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, CHANGELOG_ALLOW_EMPTY: '' } })
      return { code: 0, stdout, stderr: '' }
    } catch (error) {
      const failure = error as { status: number, stdout: string, stderr: string }
      return { code: failure.status, stdout: failure.stdout, stderr: failure.stderr }
    }
  }

  const fragment = (kind: string, text: string, scope?: string) =>
    `---\nkind: ${kind}\n${scope ? `scope: ${scope}\n` : ''}---\n${text}\n`

  test('check names every invalid fragment', () => {
    const dir = project('1.0.0', {
      'a-ok.md': fragment('fix', 'Corrigé.'),
      'b-kind.md': fragment('bugfix', 'Corrigé.'),
      'c-scope.md': fragment('feature', 'Nouveau.', 'Stats Page'),
      'd-empty.md': fragment('feature', '   '),
      'e-header.md': 'Pas d\'en-tête.\n',
      'f-long.md': fragment('feature', 'x'.repeat(1001)),
      'g-key.md': '---\nkind: fix\ntype: fix\n---\nCorrigé.\n',
    })
    const result = run(dir, 'check')
    expect(result.code).toBe(1)
    for (const file of ['b-kind', 'c-scope', 'd-empty', 'e-header', 'f-long', 'g-key']) expect(result.stderr).toContain(`.changes/${file}.md`)
    expect(result.stderr).not.toContain('a-ok')
    expect(run(project('1.0.0', { 'ok.md': fragment('fix', 'Corrigé.', 'profil') }), 'check').code).toBe(0)
  })

  test('check refuses developer language, in the text and the scope, and keeps everyday French', () => {
    const dir = project('1.0.0', {
      'code.md': fragment('improvement', 'Refacto du composant `ProfileHero` : `rrDelta` remplace last_change (#21).'),
      'stack.md': fragment('fix', 'Le endpoint renvoyait null, corrigé côté backend avec un cache.', 'api'),
      'path.md': fragment('fix', 'Correction dans app/utils/val-rr.ts pour les données HenrikDev.'),
      'player.md': fragment('feature', 'Votre **profil** affiche la vue de vos égalités, sur PeekDiff comme sur [JungleDiff](https://www.junglediff.fr/app/x.json). Front de mer, KAY/O, RR et clutchs.', 'profil'),
    })
    const result = run(dir, 'check')
    expect(result.code).toBe(1)
    expect(result.stderr).not.toContain('player.md')
    const line = (file: string) => result.stderr.split('\n').find(text => text.includes(`.changes/${file}.md`)) ?? ''
    for (const word of ['code formatting', '"Refacto"', '"composant"', '"ProfileHero"', '"rrDelta"', '"last_change"', '"#21"']) expect(line('code')).toContain(word)
    for (const word of ['"endpoint"', '"null"', '"backend"', '"cache"', '"api"']) expect(line('stack')).toContain(word)
    for (const word of ['"app/utils/val-rr.ts"', '"HenrikDev"']) expect(line('path')).toContain(word)

    // The fragment that ships with the changelog itself passes.
    const shipped = fs.readdirSync('.changes').filter(name => name !== 'README.md')
    const real = project('1.0.0', Object.fromEntries(shipped.map(name => [name, fs.readFileSync(path.join('.changes', name), 'utf8')])))
    expect(run(real, 'check').code).toBe(0)
  })

  test('release folds the fragments into both files, features first, and deletes them', () => {
    const dir = project('1.4.0', {
      'a-fix.md': fragment('fix', 'Une correction.'),
      'b-feature.md': fragment('feature', 'Une nouveauté.', 'stats'),
      'c-improvement.md': fragment('improvement', 'Une amélioration\n\n- sur deux lignes'),
      'd-feature.md': fragment('feature', 'Une autre nouveauté.'),
    })
    const result = run(dir, 'release', '--title', 'Saison 2')
    expect(result.code, result.stderr).toBe(0)

    const releases = JSON.parse(fs.readFileSync(path.join(dir, 'changelog.json'), 'utf8')) as ChangelogRelease[]
    expect(releases).toHaveLength(1)
    expect(releases[0]).toMatchObject({ version: '1.4.0', title: 'Saison 2' })
    expect(new Date(releases[0]!.date).toISOString()).toBe(releases[0]!.date)
    expect(releases[0]!.entries).toEqual([
      { kind: 'feature', scope: 'stats', text: 'Une nouveauté.' },
      { kind: 'feature', scope: null, text: 'Une autre nouveauté.' },
      { kind: 'improvement', scope: null, text: 'Une amélioration\n\n- sur deux lignes' },
      { kind: 'fix', scope: null, text: 'Une correction.' },
    ])
    expect(fs.readdirSync(path.join(dir, '.changes'))).toEqual(['README.md'])

    const markdown = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8')
    expect(markdown).toContain(`## 1.4.0 — ${releases[0]!.date.slice(0, 10)}\n\n**Saison 2**\n\n### Nouveautés\n\n- \`stats\` Une nouveauté.\n- Une autre nouveauté.\n\n### Améliorations\n\n- Une amélioration\n\n  - sur deux lignes\n\n### Corrections\n\n- Une correction.\n`)

    // The next release goes on top of both files.
    fs.writeFileSync(path.join(dir, '.changes', 'e.md'), fragment('fix', 'Encore une.'))
    expect(run(dir, 'release', '1.5.0').code).toBe(0)
    const next = JSON.parse(fs.readFileSync(path.join(dir, 'changelog.json'), 'utf8')) as ChangelogRelease[]
    expect(next.map(item => item.version)).toEqual(['1.5.0', '1.4.0'])
    const nextMarkdown = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8')
    expect(nextMarkdown.indexOf('## 1.5.0')).toBeLessThan(nextMarkdown.indexOf('## 1.4.0'))
    expect(nextMarkdown.indexOf('<!-- releases -->')).toBeLessThan(nextMarkdown.indexOf('## 1.5.0'))

    const notes = run(dir, 'notes', '1.4.0')
    expect(notes.code).toBe(0)
    expect(notes.stdout.startsWith('## 1.4.0 — ')).toBe(true)
    expect(notes.stdout).toContain('- `stats` Une nouveauté.')
    expect(notes.stdout).not.toContain('1.5.0')
  })

  test('release refuses a bad or known version, no fragments, and an invalid fragment, touching nothing', () => {
    const dir = project('1.0.0', {})
    expect(run(dir, 'release').stderr).toContain('No fragment')
    expect(fs.existsSync(path.join(dir, 'changelog.json'))).toBe(false)

    expect(run(dir, 'release', '--allow-empty').code).toBe(0)
    const releases = JSON.parse(fs.readFileSync(path.join(dir, 'changelog.json'), 'utf8')) as ChangelogRelease[]
    expect(releases[0]).toMatchObject({ version: '1.0.0', entries: [] })

    fs.writeFileSync(path.join(dir, '.changes', 'x.md'), fragment('fix', 'Corrigé.'))
    expect(run(dir, 'release').stderr).toContain('already in changelog.json')
    expect(run(dir, 'release', 'v1.1.0').stderr).toContain('not a semantic version')
    expect(run(dir, 'release', '1.1').stderr).toContain('not a semantic version')

    fs.writeFileSync(path.join(dir, '.changes', 'y.md'), fragment('oops', 'Corrigé.'))
    const before = fs.readFileSync(path.join(dir, 'changelog.json'), 'utf8')
    expect(run(dir, 'release', '1.1.0').stderr).toContain('unknown kind "oops"')
    expect(fs.readFileSync(path.join(dir, 'changelog.json'), 'utf8')).toBe(before)
    expect(fs.existsSync(path.join(dir, '.changes', 'x.md'))).toBe(true)

    expect(run(dir, 'notes', '9.9.9').stderr).toContain('9.9.9 is not in changelog.json')
  })
})

test.describe('in the app', () => {
  // A fresh visitor: nothing seen yet (the config marks the changelog seen for every other spec).
  test.use({ storageState: { cookies: [], origins: [] } })

  // The silent sign-in would bounce the page through `/api/auth/login` right after mount.
  test.beforeEach(async ({ context, baseURL }) => {
    await context.addCookies([{ name: 'pd_sso_probe', value: '1', url: baseURL! }])
  })

  const shipped = JSON.parse(fs.readFileSync('changelog.json', 'utf8')) as ChangelogRelease[]
  const version = (JSON.parse(fs.readFileSync('package.json', 'utf8')) as { version: string }).version
  const firstVisit = releasesToShow(shipped, version, null)

  const hydrated = async (page: import('@playwright/test').Page) => {
    await expect(page.getByRole('button', { name: /^(Se connecter|Connexion)$/ }).first()).toBeVisible()
  }

  test('/changelog lists every release, and the footer links to it', async ({ page, request }) => {
    const response = await request.get('/changelog')
    expect(response.status()).toBe(200)

    await page.goto('/changelog')
    await hydrated(page)
    await expect(page.getByRole('heading', { name: 'Nouveautés', level: 1 })).toBeVisible()
    await expect(page.getByText(`En ligne : v${version}`)).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: /^v\d/ })).toHaveCount(shipped.length)
    if (!shipped.length) await expect(page.getByRole('heading', { name: 'Rien à signaler' })).toBeVisible()

    // Opening the page counts as seeing the running version: no dialog on the way out.
    await expect(page.getByRole('dialog', { name: 'Quoi de neuf' })).toBeHidden()
    expect(await page.evaluate(key => localStorage.getItem(key), LAST_SEEN_STORAGE_KEY)).toBe(version)
    await expect(page.getByRole('contentinfo').getByRole('link', { name: /Nouveautés/ })).toHaveAttribute('href', '/changelog')
  })

  test('"Quoi de neuf" opens on a first visit when there is news, and closing it records the version', async ({ page }) => {
    await page.goto('/')
    await hydrated(page)
    const dialog = page.getByRole('dialog', { name: 'Quoi de neuf' })

    if (!firstVisit.length) {
      // An empty changelog (or no release with entries yet): nothing to announce, nothing recorded.
      await page.waitForTimeout(300)
      await expect(dialog).toBeHidden()
      expect(await page.evaluate(key => localStorage.getItem(key), LAST_SEEN_STORAGE_KEY)).toBeNull()
      return
    }

    await expect(dialog).toBeVisible()
    await expect(dialog).toBeFocused()
    await expect(dialog.getByRole('heading', { level: 3, name: /^v\d/ })).toHaveText([`v${firstVisit[0]!.version}`])

    // Tab stays inside.
    for (let index = 0; index < 6; index++) await page.keyboard.press('Tab')
    expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true)

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    expect(await page.evaluate(key => localStorage.getItem(key), LAST_SEEN_STORAGE_KEY)).toBe(version)

    await page.reload()
    await hydrated(page)
    await page.waitForTimeout(300)
    await expect(dialog).toBeHidden()
  })
})
