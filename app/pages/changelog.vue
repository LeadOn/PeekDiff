<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useChangelog } from '~/composables/useChangelog'
import SectionIndex from '~/components/ui/SectionIndex.vue'
import ChangelogReleaseCard from '~/components/changelog/ChangelogReleaseCard.vue'

/**
 * "Nouveautés": the whole players' changelog, newest first, read from the bundled `changelog.json`.
 * Opening it counts as seeing the running version's news: the footer's badge goes.
 */
const changelog = useChangelog()

const subtitle = computed(() => {
  const count = changelog.releases.length
  const versions = count ? ` · ${count} version${count > 1 ? 's' : ''}` : ''
  return `En ligne : v${changelog.currentVersion}${versions}`
})

onMounted(() => changelog.markSeen())

useSeoMeta({
  title: 'Nouveautés',
  description: 'Les nouveautés de PeekDiff, version par version : nouvelles fonctionnalités, améliorations et corrections.'
})
</script>

<template>
  <section aria-labelledby="changelog-title" class="max-w-[820px]">
    <SectionIndex index="01" label="Journal des versions" />
    <div class="mb-6 mt-3">
      <h1 id="changelog-title" class="font-display text-[40px] font-extrabold uppercase leading-[0.95] tracking-[0.01em] md:text-5xl">Nouveautés</h1>
      <p class="mt-2 font-mono text-[13px] text-text-sec">{{ subtitle }}</p>
    </div>

    <ol v-if="changelog.releases.length" class="space-y-4">
      <li
        v-for="release in changelog.releases"
        :key="release.version"
        class="border border-border-base bg-surface-base p-5 md:p-6"
      >
        <ChangelogReleaseCard :release="release" :level="2" :current="release.version === changelog.currentVersion" />
      </li>
    </ol>

    <div v-else class="ticks flex flex-wrap items-center gap-5 border border-border-base bg-surface-base p-6">
      <pre aria-hidden="true" class="ascii text-sm text-border-ascii">  │
──<span class="text-brand-red">┼</span>──
  │</pre>
      <div class="min-w-60 flex-1">
        <h2 class="font-display text-3xl font-black uppercase leading-none">Rien à signaler</h2>
        <p class="mt-2 text-pretty text-sm text-text-sec">
          Aucune version n'a encore de notes. Les prochaines nouveautés s'afficheront ici.
        </p>
      </div>
    </div>
  </section>
</template>
