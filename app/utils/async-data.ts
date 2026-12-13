import { createError } from '#app'
import type { NuxtApp } from '#app'
import { AppError } from '~/lib/types/error'

/**
 * `getCachedData` to pass to `useAsyncData` for data that must stay fresh.
 *
 * By default Nuxt reuses whatever is already associated with the key and never replays the handler
 * on client-side navigation: coming back to the home page from a player profile re-displayed the
 * ranks from the very first load until the next hard refresh. Here the payload is only reused
 * during hydration — otherwise the handler would start from scratch, `status` would flip back to
 * `pending` and the client render would diverge from the server HTML — and the handler is allowed
 * to replay afterwards. It is then up to the store to decide whether the data really needs
 * re-fetching (freshness window).
 */
export const cacheOnlyDuringHydration = (key: string, nuxtApp: NuxtApp) =>
  nuxtApp.isHydrating ? nuxtApp.payload.data[key] : undefined

/**
 * Runs a `useAsyncData` handler whose `error` is read for its HTTP status, so the status survives.
 *
 * Since Nuxt 4.7 a production server masks whatever a handler throws as a bare 500, unless it is an
 * HTTP error Nuxt recognises: an `AppError` 404 then read as an outage, and a missing player answered
 * 200 with a retry panel instead of a real 404. A failing `AppError` is rethrown as a Nuxt error with
 * the same status and message; a cancellation and any other failure go through unchanged.
 */
export const keepErrorStatus = async <T>(load: () => Promise<T>): Promise<T> => {
  try {
    return await load()
  }
  catch (error) {
    if (error instanceof AppError && !error.aborted) {
      throw createError({ statusCode: error.statusCode, message: error.message })
    }
    throw error
  }
}
