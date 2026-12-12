import type { ChangelogEntry, ChangelogKind, ChangelogRelease } from '~/lib/types'

/**
 * The players' changelog: which releases the "Quoi de neuf" dialog shows, and the semantic-version
 * comparison it rests on. Pure, so `tests/changelog.spec.ts` runs it without a browser.
 */

/** The dialog never shows more releases than this, however long the visitor stayed away. */
export const WHATS_NEW_MAX_RELEASES = 5

/** `localStorage` key of the last version whose news the visitor dismissed. */
export const LAST_SEEN_STORAGE_KEY = 'peekdiff.changelog.lastSeenVersion'

/** In display order. The same titles as `CHANGELOG.md` (`SECTION_TITLES` in `scripts/changelog.js`). */
export const CHANGELOG_SECTIONS: readonly { kind: ChangelogKind, title: string }[] = [
  { kind: 'feature', title: 'Nouveautés' },
  { kind: 'improvement', title: 'Améliorations' },
  { kind: 'fix', title: 'Corrections' },
]

export interface SemVer {
  major: number
  minor: number
  patch: number
  /** Dot-separated identifiers after "-"; empty for a final version. */
  prerelease: string[]
}

const SEMVER_PATTERN = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
const NUMERIC = /^\d+$/

/** Reads "1.4.0", "v1.4.0" or "2.0.0-beta.1+build.5"; `null` for anything else. */
export function parseSemver(value: string | null | undefined): SemVer | null {
  const match = typeof value === 'string' ? SEMVER_PATTERN.exec(value.trim()) : null
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  }
}

/** Semantic Versioning §11 for pre-release identifiers: numbers below words, numbers by value. */
function compareIdentifiers(a: string, b: string): number {
  const aNumeric = NUMERIC.test(a)
  const bNumeric = NUMERIC.test(b)
  if (aNumeric && bNumeric) return Math.sign(Number(a) - Number(b))
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1
  return a < b ? -1 : a > b ? 1 : 0
}

/** Negative, zero or positive as `a` is older than, equal to or newer than `b`. Build metadata is ignored. */
export function compareSemver(a: SemVer, b: SemVer): number {
  const core = Math.sign(a.major - b.major) || Math.sign(a.minor - b.minor) || Math.sign(a.patch - b.patch)
  if (core) return core
  // A pre-release comes before its final version: 1.4.0-rc.1 < 1.4.0.
  if (!a.prerelease.length || !b.prerelease.length) return Math.sign(b.prerelease.length - a.prerelease.length)
  const length = Math.max(a.prerelease.length, b.prerelease.length)
  for (let index = 0; index < length; index++) {
    const left = a.prerelease[index]
    const right = b.prerelease[index]
    // A shorter set of identifiers comes first when the rest is equal: beta < beta.1.
    if (left === undefined) return -1
    if (right === undefined) return 1
    const order = compareIdentifiers(left, right)
    if (order) return order
  }
  return 0
}

/** `compareSemver` on strings; `null` when either is not a version. */
export function compareVersions(a: string, b: string): number | null {
  const left = parseSemver(a)
  const right = parseSemver(b)
  return left && right ? compareSemver(left, right) : null
}

interface VersionedRelease {
  release: ChangelogRelease
  version: SemVer
}

/** Newest first, unreadable versions dropped, each with its parsed version. */
function versioned(releases: readonly ChangelogRelease[]): VersionedRelease[] {
  return releases
    .flatMap((release) => {
      const version = parseSemver(release.version)
      return version ? [{ release, version }] : []
    })
    .sort((a, b) => compareSemver(b.version, a.version))
}

/** Newest first, unreadable versions dropped. */
export function sortReleases(releases: readonly ChangelogRelease[]): ChangelogRelease[] {
  return versioned(releases).map(item => item.release)
}

/**
 * The releases the "Quoi de neuf" dialog shows, newest first:
 * - nothing seen yet (first visit, or the first deploy of the dialog): the latest release alone;
 * - an older version seen: every release after it, up to the current one, `limit` at most;
 * - the current version (or a newer one, after a rollback) seen: nothing.
 * Releases newer than the running version and releases without entries are never shown.
 */
export function releasesToShow(
  releases: readonly ChangelogRelease[],
  currentVersion: string,
  lastSeenVersion: string | null,
  limit = WHATS_NEW_MAX_RELEASES,
): ChangelogRelease[] {
  const current = parseSemver(currentVersion)
  if (!current || limit < 1) return []

  const shippedWithNews = versioned(releases).filter(item =>
    item.release.entries.length > 0 && compareSemver(item.version, current) <= 0)

  const lastSeen = parseSemver(lastSeenVersion)
  if (!lastSeen) return shippedWithNews.slice(0, 1).map(item => item.release)
  if (compareSemver(lastSeen, current) >= 0) return []
  return shippedWithNews
    .filter(item => compareSemver(item.version, lastSeen) > 0)
    .slice(0, limit)
    .map(item => item.release)
}

/** A release's entries under "Nouveautés", "Améliorations" and "Corrections", empty sections left out. */
export function groupEntries(entries: readonly ChangelogEntry[]): { kind: ChangelogKind, title: string, entries: ChangelogEntry[] }[] {
  return CHANGELOG_SECTIONS
    .map(section => ({ ...section, entries: entries.filter(entry => entry.kind === section.kind) }))
    .filter(section => section.entries.length > 0)
}

const releaseDateFormat = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

/** "12 décembre 2026", the day in Paris; the raw string when it is not a date. */
export function formatReleaseDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : releaseDateFormat.format(date)
}
