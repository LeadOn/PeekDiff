<script setup lang="ts">
import { computed, h } from 'vue'
import type { FunctionalComponent, VNodeChild } from 'vue'
import { NuxtLink } from '#components'
import { parseMarkdown } from '~/utils/markdown'
import type { MarkdownInline } from '~/utils/markdown'

/**
 * Renders a short Markdown text (the changelog's entries) from the tree `parseMarkdown` builds, with
 * Vue elements only — never `v-html` — so nothing in the text can become markup. Site paths open
 * with `NuxtLink`, outside links in a new tab.
 */
const props = defineProps<{
  source: string
}>()

const blocks = computed(() => parseMarkdown(props.source))

const LINK_CLASS = 'text-text-main underline decoration-border-strong underline-offset-2 transition-colors hover:decoration-current'

function renderInline(nodes: MarkdownInline[]): VNodeChild[] {
  return nodes.map((node): VNodeChild => {
    switch (node.type) {
      case 'text':
        return node.value
      case 'code':
        return h('code', { class: 'bg-surface-sunken px-1 font-mono text-[0.9em] text-text-main' }, node.value)
      case 'strong':
        return h('strong', { class: 'font-semibold text-text-main' }, renderInline(node.children))
      case 'em':
        return h('em', renderInline(node.children))
      case 'link':
        return node.external
          ? h('a', { href: node.href, target: '_blank', rel: 'noopener noreferrer', class: LINK_CLASS }, renderInline(node.children))
          : h(NuxtLink, { to: node.href, class: LINK_CLASS }, () => renderInline(node.children))
    }
  })
}

const Inline: FunctionalComponent<{ nodes: MarkdownInline[] }> = inline => renderInline(inline.nodes)
</script>

<template>
  <div class="space-y-2">
    <template v-for="(block, index) in blocks" :key="index">
      <p v-if="block.type === 'paragraph'"><Inline :nodes="block.children" /></p>
      <ul v-else class="list-disc space-y-1 pl-5 marker:text-text-ter">
        <li v-for="(item, itemIndex) in block.items" :key="itemIndex"><Inline :nodes="item" /></li>
      </ul>
    </template>
  </div>
</template>
