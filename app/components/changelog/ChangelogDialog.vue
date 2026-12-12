<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from '#app'
import type { ChangelogRelease } from '~/lib/types'
import { useChangelog } from '~/composables/useChangelog'
import { useAuthStore } from '~/stores/auth'
import ChangelogReleaseCard from '~/components/changelog/ChangelogReleaseCard.vue'

/**
 * "Quoi de neuf": opens by itself, once mounted, when the running version brings news the visitor
 * has not seen (`releasesToShow`: the latest release on a first visit, else every release since the
 * last one seen, five at most). Closing it — button, Escape, a click outside, or following its link
 * — records the running version. Mounted once, by the layout. A modal dialog: focus moves in, stays
 * in on Tab, and goes back where it was on close.
 */
const changelog = useChangelog()
const authStore = useAuthStore()
const route = useRoute()

const isOpen = ref(false)
/** Snapshot taken on opening: marking the version seen empties `unseen` while the dialog is closing. */
const shown = ref<ChangelogRelease[]>([])
const panel = ref<HTMLElement | null>(null)
let returnFocus: HTMLElement | null = null
let openTimer: ReturnType<typeof setTimeout> | null = null

const subtitle = computed(() => {
  const count = shown.value.length
  return count > 1 ? `${count} versions depuis votre dernière visite` : `Version ${shown.value[0]?.version ?? changelog.currentVersion}`
})

function open() {
  shown.value = changelog.unseen.value
  if (!shown.value.length) return
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  isOpen.value = true
}

function close() {
  if (!isOpen.value) return
  isOpen.value = false
  changelog.markSeen()
}

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Keeps Tab inside the dialog, closes on Escape, and keeps the crew search's shortcuts from opening over it. */
function onKeydown(event: KeyboardEvent) {
  if (!isOpen.value || !panel.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopImmediatePropagation()
    close()
    return
  }
  if (((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') || event.key === '/') {
    event.preventDefault()
    event.stopImmediatePropagation()
    return
  }
  if (event.key !== 'Tab') return

  const focusables = [...panel.value.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(element => element.getClientRects().length > 0)
  const first = focusables[0]
  const last = focusables.at(-1)
  if (!first || !last) {
    event.preventDefault()
    return
  }
  const active = document.activeElement
  const inside = active instanceof Node && panel.value.contains(active)
  if (event.shiftKey && (!inside || active === first || active === panel.value)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (!inside || active === last)) {
    event.preventDefault()
    first.focus()
  }
}

watch(isOpen, async (opened) => {
  if (!import.meta.client) return
  document.body.style.overflow = opened ? 'hidden' : ''
  if (opened) {
    await nextTick()
    panel.value?.focus()
  } else {
    returnFocus?.focus()
    returnFocus = null
  }
})

// The dialog's own link leads to `/changelog`; any other navigation dismisses it too.
watch(() => route.path, () => close())

onMounted(() => {
  // Capture phase: runs before the crew search's own window listener.
  window.addEventListener('keydown', onKeydown, true)
  changelog.load()
  // On `/changelog` itself the whole history is on screen: nothing to announce.
  if (route.path === '/changelog') {
    changelog.markSeen()
    return
  }
  // After `app:mounted`, where the silent sign-in may start leaving the page: the dialog would
  // flash, then open again on the way back.
  openTimer = setTimeout(() => {
    if (!authStore.isRedirecting) open()
  }, 0)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true)
  if (openTimer) clearTimeout(openTimer)
  document.body.style.overflow = ''
})
</script>

<template>
  <div
    v-if="isOpen"
    class="fixed inset-0 z-[110] grid items-center justify-items-center bg-night/70 p-4"
    @click.self="close()"
  >
    <div
      ref="panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="whats-new-title"
      aria-describedby="whats-new-subtitle"
      tabindex="-1"
      class="flex max-h-[min(720px,calc(100dvh-32px))] w-full max-w-[560px] animate-enter flex-col border border-border-strong bg-surface-base shadow-float outline-none"
    >
      <div class="flex items-start gap-4 border-b border-border-base px-5 pb-4 pt-5 md:px-6">
        <div class="min-w-0 flex-1">
          <p aria-hidden="true" class="flex items-center gap-2.5 font-mono text-xs font-medium uppercase tracking-[0.08em] text-text-ter">
            <span class="text-brand-red">//</span><span class="text-border-ascii">──</span><span>v{{ changelog.currentVersion }}</span>
          </p>
          <h2 id="whats-new-title" class="mt-2 font-display text-[34px] font-extrabold uppercase leading-[0.95] tracking-[0.01em]">Quoi de neuf</h2>
          <p id="whats-new-subtitle" class="mt-1.5 font-mono text-xs text-text-sec">{{ subtitle }}</p>
        </div>
        <button
          type="button"
          aria-label="Fermer (Échap)"
          class="inline-flex h-8 shrink-0 cursor-pointer items-center border border-border-base px-2 font-mono text-[11px] uppercase text-text-sec transition-colors duration-150 ease-snap hover:border-border-strong hover:text-text-main"
          @click="close()"
        >Échap</button>
      </div>

      <div class="min-h-0 flex-1 space-y-7 overflow-y-auto px-5 py-5 md:px-6">
        <ChangelogReleaseCard
          v-for="release in shown"
          :key="release.version"
          :release="release"
          :level="3"
          :current="release.version === changelog.currentVersion"
        />
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3 border-t border-border-base px-5 py-4 md:px-6">
        <NuxtLink
          to="/changelog"
          class="inline-flex h-11 items-center gap-1 font-mono text-[13px] font-medium uppercase tracking-[0.06em] text-text-sec transition-colors duration-150 ease-snap hover:text-text-main"
          @click="close()"
        >
          <span aria-hidden="true" class="text-text-ter">[</span>Tout l'historique<span aria-hidden="true" class="text-text-ter">]</span>
        </NuxtLink>
        <button
          type="button"
          class="notch flex h-11 cursor-pointer items-center gap-2 bg-brand-red-fill pl-4 pr-6 text-sm font-semibold uppercase tracking-[0.08em] text-white transition-colors duration-150 ease-snap hover:bg-brand-red-hover focus-visible:outline-offset-[-4px] focus-visible:outline-white"
          @click="close()"
        >
          C'est noté <span aria-hidden="true">▸</span>
        </button>
      </div>
    </div>
  </div>
</template>
