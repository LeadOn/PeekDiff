<script setup lang="ts">
import { computed } from 'vue'
import type { ChangelogKind, ChangelogRelease } from '~/lib/types'
import { formatReleaseDate, groupEntries } from '~/utils/changelog'
import MarkdownText from '~/components/ui/MarkdownText.vue'

/**
 * One release of the players' changelog: `┌─[ v1.4.0 ]── 12 décembre 2026`, its title, then its
 * entries under "Nouveautés", "Améliorations" and "Corrections", each with its scope as a pill.
 * Shared by the "Quoi de neuf" dialog (headings from h3) and `/changelog` (from h2).
 */
const props = withDefaults(defineProps<{
  release: ChangelogRelease
  /** Level of the version heading; the sections sit one level below. */
  level?: 2 | 3
  /** The version running now: marked "En ligne". */
  current?: boolean
}>(), { level: 2, current: false })

const versionTag = computed(() => `h${props.level}` as const)
const sectionTag = computed(() => `h${props.level + 1}` as const)
const sections = computed(() => groupEntries(props.release.entries))
const date = computed(() => formatReleaseDate(props.release.date))

/** Decorative glyph before each section title; the title itself carries the meaning. */
const GLYPHS: Record<ChangelogKind, string> = { feature: '+', improvement: '↑', fix: '✓' }
</script>

<template>
  <div>
    <!-- On phones the rule gives way and the date wraps rather than being cut. -->
    <div class="flex flex-wrap items-center gap-x-[1ch] gap-y-1 font-mono text-xs font-medium tracking-[0.06em]">
      <span aria-hidden="true" class="text-border-ascii">┌─[</span>
      <component :is="versionTag" class="whitespace-nowrap text-[13px] font-bold text-text-main">
        v{{ release.version }}
      </component>
      <span aria-hidden="true" class="text-border-ascii">]</span>
      <span v-if="current" class="shrink-0 rounded-[2px] border border-win/50 px-1.5 text-[10px] uppercase leading-[18px] text-win">En ligne</span>
      <span aria-hidden="true" class="hidden h-px min-w-4 flex-1 bg-border-ascii opacity-70 sm:block" />
      <time :datetime="release.date" class="ml-auto shrink-0 whitespace-nowrap text-text-ter sm:ml-0">{{ date }}</time>
    </div>

    <p v-if="release.title" class="mt-3 font-display text-2xl font-extrabold uppercase leading-none tracking-[0.01em]">
      {{ release.title }}
    </p>

    <p v-if="sections.length === 0" class="mt-3 text-sm text-text-sec">
      Aucun changement visible pour les joueurs dans cette version.
    </p>

    <div v-for="section in sections" :key="section.kind" class="mt-4">
      <component :is="sectionTag" class="mb-2 flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-text-ter">
        <span aria-hidden="true" class="w-[1ch] text-center text-text-sec">{{ GLYPHS[section.kind] }}</span>{{ section.title }}
      </component>
      <ul class="space-y-2.5">
        <li
          v-for="(entry, index) in section.entries"
          :key="index"
          class="border-l-2 border-border-strong pl-3 text-[15px] leading-relaxed text-text-sec"
        >
          <span v-if="entry.scope" class="mb-1 inline-block rounded-[2px] border border-border-strong px-1.5 font-mono text-[10px] uppercase leading-[18px] tracking-[0.06em] text-text-sec">
            {{ entry.scope }}
          </span>
          <MarkdownText :source="entry.text" />
        </li>
      </ul>
    </div>
  </div>
</template>
