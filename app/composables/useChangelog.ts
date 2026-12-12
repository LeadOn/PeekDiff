import { computed } from 'vue'
import { useRuntimeConfig, useState } from '#app'
import changelogData from '~~/changelog.json'
import type { ChangelogRelease } from '~/lib/types'
import { LAST_SEEN_STORAGE_KEY, releasesToShow, sortReleases } from '~/utils/changelog'

/**
 * The players' changelog. `changelog.json` is imported, not fetched: it ships inside the bundle with
 * the code it describes, so no cache can pair a new changelog with old code or the reverse, and the
 * app never announces a version that is not deployed. Newest first.
 */
const RELEASES: readonly ChangelogRelease[] = sortReleases(changelogData as ChangelogRelease[])

function readLastSeen(): string | null {
  try {
    return localStorage.getItem(LAST_SEEN_STORAGE_KEY)
  } catch {
    return null
  }
}

function writeLastSeen(version: string): void {
  try {
    localStorage.setItem(LAST_SEEN_STORAGE_KEY, version)
  } catch {
    // Private mode or storage denied: the news stay dismissed for this visit only.
  }
}

/**
 * What the visitor has not seen yet. The last seen version lives in `localStorage`, so it is read
 * after mount only (`load`): `/` comes from a shared SWR cache and the server knows no visitor.
 * Shared through `useState` by the dialog, the footer's badge and the `/changelog` page.
 */
export const useChangelog = () => {
  const currentVersion = String(useRuntimeConfig().public.appVersion)
  const lastSeen = useState<string | null>('changelog-last-seen', () => null)
  const isLoaded = useState<boolean>('changelog-loaded', () => false)

  /** Reads the last seen version once, on the client. */
  const load = () => {
    if (!import.meta.client || isLoaded.value) return
    lastSeen.value = readLastSeen()
    isLoaded.value = true
  }

  /** Records the running version as seen: the dialog stays shut and the badge goes, until the next one. */
  const markSeen = () => {
    if (!import.meta.client) return
    writeLastSeen(currentVersion)
    lastSeen.value = currentVersion
    isLoaded.value = true
  }

  /** The releases "Quoi de neuf" would show now; empty until `load`, and on the server. */
  const unseen = computed(() => (isLoaded.value ? releasesToShow(RELEASES, currentVersion, lastSeen.value) : []))
  const hasUnseen = computed(() => unseen.value.length > 0)

  return { releases: RELEASES, currentVersion, unseen, hasUnseen, load, markSeen }
}
