import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useAuthStore } from '~/stores/auth'
import { formatSyncCooldown, syncCooldownLeft } from '~/utils/val-sync'

/**
 * When this tab last asked the API to sync each resource (`val-sync.ts` keys). Module-level, so it
 * survives client navigation (leaving a profile and coming back) but not a reload. Only ever written
 * on the client, from a click: the server's copy of the module, shared by every visitor, stays empty.
 */
const lastSyncs = new Map<string, number>()

/**
 * Mirrors the API's sync delay for one resource: after a sync, the API serves the stored data for
 * `cooldownMs` without calling HenrikDev, and says nothing about it. The page disables its button for that
 * long and says when it can be used again. An admin (`gameon_admin`) is never held back, upstream or
 * here. Call it before the page's first top-level `await`: it registers lifecycle hooks.
 */
export function useSyncCooldown(key: string, cooldownMs: number) {
  const authStore = useAuthStore()
  // 0 on the server and on the first client render: nothing depends on the clock before mount.
  const now = ref(0)
  let timer: ReturnType<typeof setInterval> | undefined

  const remaining = computed(() => (now.value && !authStore.isAdmin ? syncCooldownLeft(lastSyncs.get(key), cooldownMs, now.value) : 0))

  const stopClock = () => {
    clearInterval(timer)
    timer = undefined
  }
  /** Ticks every second while the delay runs, then stops. */
  const tick = () => {
    now.value = Date.now()
    if (!remaining.value) stopClock()
  }
  const startClock = () => {
    tick()
    if (remaining.value && !timer) timer = setInterval(tick, 1000)
  }

  onMounted(startClock)
  onBeforeUnmount(stopClock)

  /** Records a sync just sent: the API starts its delay as soon as it receives the call. */
  function start() {
    if (!import.meta.client || authStore.isAdmin) return
    lastSyncs.set(key, Date.now())
    startClock()
  }

  return {
    /** Whether a sync now would only get the stored data back. */
    active: computed(() => remaining.value > 0),
    /** "1 min 30" while the delay runs, `null` otherwise. */
    label: computed(() => (remaining.value ? formatSyncCooldown(remaining.value) : null)),
    start,
  }
}
