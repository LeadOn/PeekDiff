<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useAsyncData, useRoute, useRouter } from '#app'
import type { ValAgentStatDto, ValGameDto, ValRankHistoryDto } from '~/lib/types'
import { AppError, errorStatusCode, isAbortError } from '~/lib/types/error'
import { useGameOnVal } from '~/composables/useGameOnVal'
import { useNow } from '~/composables/useNow'
import { useProfileExtras } from '~/composables/useProfileExtras'
import { useSyncCooldown } from '~/composables/useSyncCooldown'
import { usePlayerStore } from '~/stores/player'
import { useValStore } from '~/stores/val'
import { cacheOnlyDuringHydration, keepErrorStatus } from '~/utils/async-data'
import { parisDayKey } from '~/utils/date'
import { playerDisplayName } from '~/utils/val-ladder'
import { buildGameLine, groupGamesByDay, QUEUE_FILTERS } from '~/utils/val-match'
import { PLAYER_SYNC_COOLDOWN_MS, playerSyncKey } from '~/utils/val-sync'
import type { GameLine } from '~/utils/val-match'
import { DEFAULT_PROFILE_PERIOD, PROFILE_PERIODS, parseProfilePeriod, profilePeriod } from '~/utils/val-period'
import type { ProfilePeriod } from '~/utils/val-period'
import { DEFAULT_PROFILE_TAB, PROFILE_TABS, parseProfileTab } from '~/utils/val-profile'
import type { ProfileTab } from '~/utils/val-profile'
import SectionTitle from '~/components/ui/SectionTitle.vue'
import SegmentSwitch from '~/components/ui/SegmentSwitch.vue'
import TabBar from '~/components/ui/TabBar.vue'
import ProfileHero from '~/components/profile/ProfileHero.vue'
import ProfileKpis from '~/components/profile/ProfileKpis.vue'
import ProfileRankProgress from '~/components/profile/ProfileRankProgress.vue'
import ProfileAgents from '~/components/profile/ProfileAgents.vue'
import ValMapList from '~/components/val/ValMapList.vue'
import ProfileDuos from '~/components/profile/ProfileDuos.vue'
import ProfilePlaystyle from '~/components/profile/ProfilePlaystyle.vue'
import ProfileWeapons from '~/components/profile/ProfileWeapons.vue'
import ProfileHeatmap from '~/components/profile/ProfileHeatmap.vue'
import ProfileSeasons from '~/components/profile/ProfileSeasons.vue'
import ProfileMastery from '~/components/profile/ProfileMastery.vue'
import ProfileAccolades from '~/components/profile/ProfileAccolades.vue'
import ValAgentIcon from '~/components/val/ValAgentIcon.vue'
import ValMatchRow from '~/components/val/ValMatchRow.vue'

const route = useRoute()
const router = useRouter()
const client = useGameOnVal()
const playerStore = usePlayerStore()
const valStore = useValStore()

/**
 * The API only knows `GET /val/player/{id:int}`: a non-numeric segment cannot designate anyone, and
 * deciding it here yields a genuine 404 instead of a call doomed to fail.
 */
const playerId = String(route.params.id)
const isValidPlayerId = /^\d+$/.test(playerId)

const HISTORY_PAGE_SIZE = 10
/** The sticky header's height, which the profile's sticky bar sits under. */
const HEADER_HEIGHT = 60
const RANK_CHANGES_LIMIT = 50

/** An agent name as the API stores it ("Jett", "KAY/O"); anything else in `?agent=` is ignored. */
const AGENT_NAME = /^[\p{L}\p{N} /'.-]{1,32}$/u
const parseAgent = (value: unknown) => (typeof value === 'string' && AGENT_NAME.test(value) ? value : null)

/** Kept in the query string, so a filtered profile can be shared and survives a reload. */
const period = ref<ProfilePeriod>(parseProfilePeriod(route.query.period))
const queue = ref<string | null>(QUEUE_FILTERS.some(option => option.value === route.query.queue) ? route.query.queue as string : null)
const agent = ref<string | null>(parseAgent(route.query.agent))

const periodOption = computed(() => profilePeriod(period.value))
const queueList = computed(() => (queue.value ? [queue.value] : undefined))
/** The recap's filters. The agent restricts the recap and the history, never the rank progression. */
const recapFilters = computed(() => ({ period: periodOption.value.api, queues: queueList.value, agentName: agent.value ?? undefined }))
/** For sentences and card asides: "sur 30 jours avec Jett". */
const filterPhrase = computed(() => (agent.value ? `${periodOption.value.phrase} avec ${agent.value}` : periodOption.value.phrase))
/** Beside a section title, once for the cards under it: "sur 30 jours · Compétition · avec Jett". */
const scopePhrase = computed(() => [
  periodOption.value.phrase,
  queue.value ? QUEUE_FILTERS.find(option => option.value === queue.value)?.label : null,
  agent.value ? `avec ${agent.value}` : null,
].filter(Boolean).join(' · '))
/** The rail's cards that ignore the agent filter say so; the others follow the section's scope. */
const allAgentsAside = computed(() => (agent.value ? 'tous agents' : null))

/**
 * Secondary requests (stats on a filter change, rank history, games) are cancelled when the page is
 * left or a filter changes, so a late response cannot overwrite the state of a newer one.
 */
let pageRequests = new AbortController()
// The crew list is not tied to a filter: its own controller, aborted only when the page goes away.
const crewRequest = new AbortController()
const restartRequests = () => {
  pageRequests.abort()
  pageRequests = new AbortController()
  return pageRequests.signal
}

const now = useNow()
const isMounted = ref(false)

// The API only calls HenrikDev for this account once every 2 minutes; before mount (and for an admin) the
// button stays as it is. Called before the first `await`: it registers its own lifecycle hooks.
const { active: syncCoolingDown, label: syncCooldownLabel, start: startSyncCooldown } = useSyncCooldown(playerSyncKey(playerId), PLAYER_SYNC_COOLDOWN_MS)

// Seasons, mastery, accolades and the Premier team: not tied to a filter, read after mount. Called
// before the first `await`: it registers its own unmount hook.
const { seasons, mastery, accolades, premier, load: loadExtras } = useProfileExtras(playerId)

// Lifecycle hooks go before the first top-level `await`, or they are silently dropped.
// `loadSecondaryData` is a hoisted function declaration, so referencing it here is safe.
onMounted(() => {
  isMounted.value = true
  loadSecondaryData()
})
onBeforeUnmount(() => {
  pageRequests.abort()
  crewRequest.abort()
})

const { data: player, error, refresh: reloadPlayer } = await useAsyncData(
  `val-player-${playerId}`,
  () => keepErrorStatus(() => {
    if (!isValidPlayerId) throw new AppError('Joueur introuvable', 404)
    return client.getValPlayerById(playerId, recapFilters.value)
  }),
  { getCachedData: cacheOnlyDuringHydration }
)

/**
 * A missing player is a real 404, raised here rather than in the handler: `useAsyncData` captures
 * whatever the handler throws, and the response would stay 200. Any other failure is transient and
 * stays in `error`, so the page can offer a retry instead.
 */
if (errorStatusCode(error.value) === 404 || (!player.value && !error.value)) {
  throw createError({ statusCode: 404, statusMessage: 'Joueur introuvable', fatal: true })
}

const hasError = computed(() => error.value != null || !player.value)
const name = computed(() => (player.value ? playerDisplayName(player.value) : 'Joueur'))
const hasValorant = computed(() => !!player.value?.valorantPuuid)
/**
 * Whether the API serves the full Valorant data (2026-11): it then sends the new player fields, `null`
 * when unknown, where an older build leaves them out. The heatmap and career sections hide otherwise,
 * rather than announcing routes that do not exist yet.
 */
const hasFullData = computed(() => player.value?.valorantExtrasRefreshedOn !== undefined)

// Declared after `player`: it dereferences it, and above the `useAsyncData` call it would hit the
// temporal dead zone and take hydration down with it.
useSeoMeta({
  title: () => (player.value ? `${name.value} · Profil` : 'Profil joueur'),
  description: () => (player.value
    ? `Rang, performances et dernières parties Valorant de ${name.value} sur PeekDiff.`
    : 'Rang, performances et dernières parties Valorant d\'un joueur du crew sur PeekDiff.'),
})

// --- Viewer-dependent bits, resolved after mount ---
const isMe = computed(() => isMounted.value && !!player.value && playerStore.currentPlayer?.id === player.value.id)
// The API's sync route is anonymous: any visitor may ask for one, signed in or not (once every 2 minutes
// per account, see `syncCoolingDown`).
const canSync = computed(() => isMounted.value && hasValorant.value)

/** The main account's name for a smurf, read from the crew list (cached a minute by the store). */
const mainName = computed(() => {
  const mainId = player.value?.primaryPlayerId
  if (!mainId) return null
  const main = valStore.players.find(entry => entry.id === mainId)
  return main ? playerDisplayName(main) : null
})

// --- Performance recap ---
const statsLoading = ref(false)
const stats = computed(() => player.value?.valorantPerformanceStats ?? null)
/** The recap carries the play-style figures (API 2026-11 and later). */
const hasPlaystyle = computed(() => {
  const s = stats.value
  return !!s && (s.attack !== undefined || s.buyTypes !== undefined || s.clutches !== undefined || s.trades !== undefined || s.averageRiotPerformanceScore !== undefined)
})

// --- Tabs ---
/**
 * The overview always exists; the other tabs only when the API serves what they show. A `?tab=` the
 * API cannot fill falls back to the overview rather than an empty panel.
 */
const tabs = computed(() => PROFILE_TABS.filter(entry => entry.value === 'overview'
  || (entry.value === 'style' ? hasPlaystyle.value : hasFullData.value)))
const requestedTab = ref<ProfileTab>(parseProfileTab(route.query.tab))
const tab = computed<ProfileTab>(() => (tabs.value.some(entry => entry.value === requestedTab.value) ? requestedTab.value : DEFAULT_PROFILE_TAB))
const toolbar = ref<HTMLElement | null>(null)

async function onTabChange(next: ProfileTab) {
  if (next === tab.value) return
  requestedTab.value = next
  updateQuery()
  // Scrolled down a long panel, the next one opens at its top, under the sticky bar.
  await nextTick()
  const bar = toolbar.value
  if (!bar) return
  const top = bar.getBoundingClientRect().top + window.scrollY - HEADER_HEIGHT
  if (window.scrollY > top) window.scrollTo({ top })
}

async function reloadStats(signal: AbortSignal) {
  statsLoading.value = true
  try {
    // `useAsyncData` data is a shallow ref: reassigning it is what Vue tracks.
    player.value = await client.getValPlayerById(playerId, recapFilters.value, signal)
    // Unfiltered, the recap lists every agent again: the snapshot kept for the filter is no longer needed.
    if (!agent.value) agentOptions.value = null
  } catch (e) {
    if (isAbortError(e)) return
    console.error('[player] Performances indisponibles :', e)
  } finally {
    if (!signal.aborted) statsLoading.value = false
  }
}

// --- Agent filter ---
/**
 * The agents to pick from. Filtered on one agent, the recap only lists that agent, so the unfiltered
 * list (same period and queue) is kept here while a filter is on: snapshotted from the recap when an
 * agent is picked, read from the API when the page opens filtered or the period or queue changes.
 */
const agentOptions = ref<ValAgentStatDto[] | null>(null)
const agentList = computed(() => agentOptions.value ?? stats.value?.agentStats ?? [])
const agentIconUrl = computed(() => agentList.value.find(entry => entry.agentName === agent.value)?.agentIconUrl ?? null)

async function loadAgentOptions(signal: AbortSignal) {
  if (!agent.value) return
  try {
    const unfiltered = await client.getValPlayerById(playerId, { period: periodOption.value.api, queues: queueList.value }, signal)
    agentOptions.value = unfiltered.valorantPerformanceStats?.agentStats ?? []
  } catch (e) {
    if (!isAbortError(e)) console.error('[player] Liste des agents indisponible :', e)
  }
}

// --- Rank progression ---
const rankLoading = ref(false)
const rankSnapshots = ref<ValRankHistoryDto[]>([])
const rankChanges = ref<ValRankHistoryDto[]>([])

async function loadRank(signal: AbortSignal) {
  rankLoading.value = true
  try {
    const [snapshots, changes] = await Promise.all([
      client.getValRankHistory(playerId, { granularity: periodOption.value.granularity, days: periodOption.value.days }, signal),
      client.getValRankHistory(playerId, { limit: RANK_CHANGES_LIMIT }, signal),
    ])
    // Raw entries are restricted to the period here: the API's `days` only applies to buckets.
    const since = periodOption.value.days ? Date.now() - periodOption.value.days * 86_400_000 : 0
    rankSnapshots.value = snapshots ?? []
    rankChanges.value = (changes ?? []).filter(entry => new Date(entry.createdOn).getTime() >= since)
  } catch (e) {
    if (isAbortError(e)) return
    console.error('[player] Historique de rang indisponible :', e)
  } finally {
    if (!signal.aborted) rankLoading.value = false
  }
}

// --- Match history ---
const historyLoading = ref(false)
const loadingMore = ref(false)
const games = ref<ValGameDto[]>([])
const historyPage = ref(1)
const historyTotal = ref(0)

async function loadGames(signal: AbortSignal, append = false) {
  const page = append ? historyPage.value + 1 : 1
  if (append) loadingMore.value = true
  else historyLoading.value = true
  try {
    const result = await client.getValPlayerMatches(playerId, { page, size: HISTORY_PAGE_SIZE, queues: queueList.value, agentName: agent.value ?? undefined }, signal)
    games.value = append ? [...games.value, ...result.results] : result.results
    historyPage.value = page
    historyTotal.value = result.total
  } catch (e) {
    if (isAbortError(e)) return
    // 404: the account has no Valorant PUUID, so no game can be stored for it. Not a failure.
    if (errorStatusCode(e) !== 404) console.error('[player] Historique de parties indisponible :', e)
    if (!append) {
      games.value = []
      historyTotal.value = 0
    }
  } finally {
    if (!signal.aborted) {
      historyLoading.value = false
      loadingMore.value = false
    }
  }
}

const lines = computed(() => {
  const id = player.value?.id
  if (id === undefined) return []
  return games.value.flatMap((game): GameLine[] => {
    const line = buildGameLine(game, id)
    return line ? [line] : []
  })
})

const days = computed(() => groupGamesByDay(lines.value, parisDayKey(now.value || Date.now())).map(day => ({
  ...day,
  rrClass: day.rr === null || day.rr === 0 ? 'bg-surface-high text-text-sec' : day.rr > 0 ? 'bg-win-soft text-win' : 'bg-loss-soft text-loss',
})))
const hasMoreGames = computed(() => games.value.length < historyTotal.value)
const historySubtitle = computed(() => {
  if (historyLoading.value) return 'Chargement des parties…'
  if (historyTotal.value === 0) return 'Aucune partie'
  const agentPart = agent.value ? ` · avec ${agent.value}` : ''
  return `${games.value.length} sur ${historyTotal.value}${agentPart} · toutes périodes`
})

async function loadCrew() {
  try {
    await valStore.fetchPlayers(false, crewRequest.signal)
  } catch (e) {
    if (!isAbortError(e)) console.error('[player] Liste du crew indisponible :', e)
  }
}

/** Rank history, games, the crew list and, filtered, the agents to pick from: loaded after render, cancellable. */
function loadSecondaryData() {
  if (!player.value || !hasValorant.value) return
  const signal = restartRequests()
  loadCrew()
  loadRank(signal)
  loadGames(signal)
  loadAgentOptions(signal)
  loadExtras(player.value.valorantPremierTeamId)
}

function updateQuery() {
  const query = { ...route.query }
  if (period.value !== DEFAULT_PROFILE_PERIOD) query.period = period.value
  else delete query.period
  if (queue.value) query.queue = queue.value
  else delete query.queue
  if (agent.value) query.agent = agent.value
  else delete query.agent
  if (requestedTab.value !== DEFAULT_PROFILE_TAB) query.tab = requestedTab.value
  else delete query.tab
  router.replace({ query })
}

function onPeriodChange(next: ProfilePeriod) {
  if (next === period.value) return
  period.value = next
  updateQuery()
  const signal = restartRequests()
  reloadStats(signal)
  loadRank(signal)
  loadAgentOptions(signal)
  // The history is not restricted to the period, but a restart aborted its pending page.
  if (historyLoading.value || loadingMore.value) loadGames(signal)
}

function onQueueChange(next: string | null) {
  if (next === queue.value) return
  queue.value = next
  updateQuery()
  const signal = restartRequests()
  reloadStats(signal)
  loadGames(signal)
  loadAgentOptions(signal)
  if (rankLoading.value) loadRank(signal)
}

function onAgentChange(next: string | null) {
  if (next === agent.value) return
  // Picked from an unfiltered recap: its agent list is the one to keep while the filter is on.
  if (next && !agent.value) agentOptions.value = stats.value?.agentStats ?? null
  agent.value = next
  updateQuery()
  const signal = restartRequests()
  reloadStats(signal)
  loadGames(signal)
  if (rankLoading.value) loadRank(signal)
}

function loadMoreGames() {
  if (loadingMore.value) return
  loadGames(pageRequests.signal, true)
}

// --- Retry and sync ---
const retrying = ref(false)

async function retry() {
  retrying.value = true
  try {
    await reloadPlayer()
    loadSecondaryData()
  } finally {
    retrying.value = false
  }
}

const syncing = ref(false)
const syncError = ref<string | null>(null)

/**
 * Asks the API to re-synchronise the account with Riot, then re-reads everything. Within 2 minutes of
 * the previous visitor's sync the API would only send the stored data back: the button waits instead.
 */
async function sync() {
  if (syncing.value || !player.value || syncCoolingDown.value) return
  syncing.value = true
  syncError.value = null
  try {
    // Counted from the call, as upstream: the API starts its delay when it receives it, whatever follows.
    startSyncCooldown()
    await client.refreshValPlayer(playerId, pageRequests.signal)
    await reloadPlayer()
    valStore.invalidateDashboard()
    loadSecondaryData()
  } catch (e) {
    if (isAbortError(e)) return
    console.error('[player] Synchronisation en échec :', e)
    syncError.value = 'La synchronisation avec Riot a échoué. Réessayez dans un instant.'
  } finally {
    syncing.value = false
  }
}
</script>

<template>
  <div>
    <NuxtLink
      to="/"
      class="group mb-4 inline-flex h-9 items-center gap-1.5 font-mono text-xs font-medium uppercase tracking-[0.06em] text-text-sec transition-colors duration-150 ease-snap hover:text-text-main"
    >
      <span aria-hidden="true" class="text-text-ter transition-transform duration-150 ease-snap group-hover:translate-x-0.5">[</span>
      <Icon name="lucide:arrow-left" class="size-3.5" />Classement du crew
      <span aria-hidden="true" class="text-text-ter transition-transform duration-150 ease-snap group-hover:-translate-x-0.5">]</span>
    </NuxtLink>

    <div v-if="hasError" class="ticks flex flex-wrap items-center gap-5 border border-brand-red/40 bg-surface-base p-6">
      <pre aria-hidden="true" class="ascii text-sm text-border-ascii">  │
──<span class="text-brand-red">┼</span>──
  │</pre>
      <div class="min-w-60 flex-1">
        <h1 class="font-display text-3xl font-black uppercase leading-none">L'API ne répond pas</h1>
        <p class="mt-2 text-pretty text-sm text-text-sec">
          Impossible de charger ce profil. Le serveur semble indisponible pour le moment.
        </p>
      </div>
      <button
        type="button"
        :disabled="retrying"
        class="inline-flex h-11 cursor-pointer items-center gap-2 border border-border-strong px-4 font-mono text-[13px] font-medium uppercase tracking-[0.06em] transition-colors duration-150 ease-snap hover:bg-surface-hover disabled:cursor-wait disabled:opacity-40"
        @click="retry"
      >
        <span aria-hidden="true" class="text-text-ter">[</span>{{ retrying ? 'Chargement…' : 'Réessayer' }}<span aria-hidden="true" class="text-text-ter">]</span>
      </button>
    </div>

    <template v-else-if="player">
      <ProfileHero
        :player="player"
        :main-name="mainName"
        :is-me="isMe"
        :can-sync="canSync"
        :syncing="syncing"
        :sync-cooldown="syncCooldownLabel"
        :premier="premier"
        @sync="sync"
      />
      <p v-if="syncError" role="alert" class="mt-3 border border-brand-red/40 bg-brand-red-soft px-4 py-3 text-sm">{{ syncError }}</p>

      <div v-if="!hasValorant" class="ticks mt-10 flex flex-wrap items-center gap-5 border border-border-base bg-surface-base p-6">
        <pre aria-hidden="true" class="ascii text-sm text-border-ascii">  │
──<span class="text-brand-red">┼</span>──
  │</pre>
        <div class="min-w-60 flex-1">
          <h2 class="font-display text-2xl font-black uppercase leading-none">Aucun compte Valorant relié</h2>
          <p class="mt-2 text-pretty text-sm text-text-sec">
            Ce joueur fait partie du crew, mais aucun compte Valorant n'a encore été retrouvé à partir de son Riot ID.
          </p>
        </div>
        <ClientOnly>
          <NuxtLink
            v-if="isMe"
            to="/settings"
            class="inline-flex h-11 items-center gap-2 border border-border-strong px-4 font-mono text-[13px] font-medium uppercase tracking-[0.06em] transition-colors duration-150 ease-snap hover:bg-surface-hover"
          >
            <span aria-hidden="true" class="text-text-ter">[</span>Renseigner mon Riot ID<span aria-hidden="true" class="text-text-ter">]</span>
          </NuxtLink>
        </ClientOnly>
      </div>

      <template v-else>
        <!-- One bar for the tabs and the filters they share, kept in view while a long panel scrolls. -->
        <div
          ref="toolbar"
          class="-mx-4 mt-8 bg-header px-4 backdrop-blur-[10px] md:sticky md:top-[60px] md:z-10 md:-mx-6 md:px-6"
        >
          <div class="flex flex-wrap items-center justify-between gap-x-6 border-b border-border-base">
            <TabBar
              v-if="tabs.length > 1"
              :model-value="tab"
              :tabs="tabs"
              label="Sections du profil"
              id-prefix="profile"
              @update:model-value="onTabChange"
            />
            <div v-if="tab !== 'career'" class="flex flex-wrap items-center gap-2 py-2">
              <SegmentSwitch :model-value="period" :options="PROFILE_PERIODS" label="Période" @update:model-value="onPeriodChange" />
              <SegmentSwitch :model-value="queue" :options="QUEUE_FILTERS" label="File de jeu" @update:model-value="onQueueChange" />
              <button
                v-if="agent"
                type="button"
                :aria-label="`Retirer le filtre d'agent ${agent}`"
                class="inline-flex h-9 cursor-pointer items-center gap-2 border border-b-2 border-border-base border-b-brand-red bg-surface-high pl-1.5 pr-2.5 font-mono text-xs font-medium uppercase tracking-[0.06em] transition-colors duration-150 ease-snap hover:bg-surface-hover focus-visible:outline-offset-[-4px]"
                @click="onAgentChange(null)"
              >
                <ValAgentIcon :src="agentIconUrl" :name="agent" class="size-6" />
                <span>{{ agent }}</span>
                <span aria-hidden="true" class="text-text-ter">×</span>
              </button>
            </div>
            <p v-else class="py-3 font-mono text-[11px] text-text-ter">// Toutes saisons : la carrière ne suit pas les filtres.</p>
          </div>
        </div>

        <div
          v-if="tab === 'overview'"
          id="profile-panel-overview"
          :role="tabs.length > 1 ? 'tabpanel' : undefined"
          :aria-labelledby="tabs.length > 1 ? 'profile-tab-overview' : undefined"
          class="mt-8"
        >
          <section aria-labelledby="profile-performance">
            <SectionTitle id="profile-performance" title="Performances" :aside="scopePhrase" />
            <ProfileKpis :stats="stats" :loading="statsLoading" :period-phrase="filterPhrase" />
          </section>

          <div class="mt-12 grid items-start gap-10 rail:grid-cols-[minmax(0,1fr)_340px]">
            <section aria-labelledby="profile-history" class="min-w-0">
              <SectionTitle id="profile-history" title="Dernières parties" :aside="historySubtitle" />

              <div v-if="historyLoading && games.length === 0" aria-busy="true" aria-label="Chargement des parties" class="flex animate-pulse flex-col gap-2">
                <span class="h-4 w-36 bg-surface-high" />
                <span v-for="i in 5" :key="i" class="h-[92px] border border-border-base bg-surface-base" />
              </div>

              <p v-else-if="lines.length === 0" class="ticks border border-border-base bg-surface-base p-6 text-sm text-text-sec">
                Aucune partie enregistrée<template v-if="queue"> dans cette file</template><template v-if="agent"> avec {{ agent }}</template>. Une synchronisation récupère les 10 dernières.
              </p>

              <div v-else class="transition-opacity duration-200" :class="historyLoading ? 'opacity-60' : ''">
                <div v-for="(day, index) in days" :key="day.key" :class="index > 0 ? 'mt-6' : ''">
                  <div class="mb-3 flex flex-wrap items-center gap-2.5 font-mono text-xs font-medium uppercase tracking-[0.08em]">
                    <span aria-hidden="true" class="text-brand-red">//</span>
                    <h3 class="text-text-main">{{ day.label }}</h3>
                    <span aria-hidden="true" class="h-px min-w-5 flex-1 bg-border-base" />
                    <span class="text-text-sec">{{ day.record }}</span>
                    <span
                      v-if="day.rrText"
                      class="px-2 py-[3px] normal-case"
                      :class="day.rrClass"
                    >{{ day.rrText }}</span>
                  </div>
                  <div class="flex flex-col gap-2">
                    <ValMatchRow v-for="line in day.lines" :key="line.matchId" :line="line" />
                  </div>
                </div>

                <button
                  v-if="hasMoreGames"
                  type="button"
                  :disabled="loadingMore"
                  :aria-busy="loadingMore"
                  class="mt-5 flex h-11 w-full cursor-pointer items-center justify-center gap-2 border border-border-strong font-mono text-[13px] font-medium uppercase tracking-[0.06em] transition-colors duration-150 ease-snap hover:bg-surface-hover disabled:cursor-wait disabled:opacity-40"
                  @click="loadMoreGames"
                >
                  <span aria-hidden="true" class="text-text-ter">[</span>{{ loadingMore ? 'Chargement…' : `${HISTORY_PAGE_SIZE} parties de plus` }}<span aria-hidden="true" class="text-text-ter">]</span>
                </button>
              </div>
            </section>

            <aside class="grid min-w-0 items-start gap-4 md:max-rail:grid-cols-2" aria-label="Détails du joueur">
              <ProfileRankProgress
                :snapshots="rankSnapshots"
                :changes="rankChanges"
                :player-id="playerId"
                :loading="rankLoading"
                :period-phrase="periodOption.phrase"
                :aside="allAgentsAside"
                class="md:max-rail:col-span-2"
              />
              <ProfileAgents :agents="agentList" :period-phrase="periodOption.phrase" :aside="allAgentsAside" :selected="agent" @select="onAgentChange" />
              <ValMapList :maps="stats?.mapStats ?? []" :period-phrase="filterPhrase" :show-period="false" />
              <ProfileDuos :duos="stats?.duoStats ?? []" :period-phrase="filterPhrase" />
            </aside>
          </div>
        </div>

        <section
          v-else-if="tab === 'style' && stats"
          id="profile-panel-style"
          role="tabpanel"
          aria-labelledby="profile-tab-style"
          class="mt-8"
        >
          <SectionTitle id="profile-playstyle" title="Style de jeu" :aside="scopePhrase" />
          <ProfilePlaystyle :stats="stats" :loading="statsLoading" :period-phrase="filterPhrase" />
          <ProfileWeapons v-if="stats.weapons" :weapons="stats.weapons" :period-phrase="filterPhrase" class="mt-3 md:mt-4" />
        </section>

        <section
          v-else-if="tab === 'heatmap'"
          id="profile-panel-heatmap"
          role="tabpanel"
          aria-labelledby="profile-tab-heatmap"
          class="mt-8"
        >
          <SectionTitle id="profile-heatmap" title="Heatmap" :aside="periodOption.phrase" />
          <ProfileHeatmap
            :player-id="playerId"
            :maps="stats?.mapStats ?? []"
            :period="periodOption.api"
            :queues="queueList"
            :period-phrase="periodOption.phrase"
            :agent="agent"
          />
        </section>

        <section
          v-else-if="tab === 'career'"
          id="profile-panel-career"
          role="tabpanel"
          aria-labelledby="profile-tab-career"
          class="mt-8"
        >
          <SectionTitle id="profile-career" title="Carrière" />
          <ProfileSeasons :seasons="seasons" />
          <div class="mt-3 grid items-start gap-3 md:mt-4 md:grid-cols-2 md:gap-4">
            <ProfileMastery :mastery="mastery" />
            <ProfileAccolades :accolades="accolades" />
          </div>
        </section>
      </template>
    </template>
  </div>
</template>
