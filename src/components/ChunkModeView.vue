<template>
  <div
    ref="rootElement"
    id="chunk-vue-container"
    class="reading-area chunk-mode"
    :class="[translationDisplay, { 'cn-mode-focus': chunkState.chunkFocusMode }]"
  >
    <p v-for="{ index, sentences } in paragraphs" :key="index" class="chunk-paragraph">
      <span v-for="sentence in sentences" :key="sentence[0].idx" class="chunk-sentence">
        <span class="chunk-english-flow" lang="en">
          <span
            v-for="({ chunk, idx, separator }) in sentence"
            :key="idx"
            class="chunk-pair"
            :class="{
              'chunk-translation-open': chunkState.focusedChunkTranslations.has(idx),
              'chunk-translation-held': chunkState.heldChunkTranslationIndex === idx,
            }"
          >
            <span class="chunk-en">
              <span
                :id="'chunk-' + idx"
                class="chunk-block"
                :data-chunk-idx="idx"
                :data-chunk-ref="chunkRef(chunk, idx)"
                :data-legacy-chunk-ref="chunk.segId"
                @click="onChunkClick(chunk, idx, $event)"
                @contextmenu="onChunkContextMenu($event)"
              >
                <template v-if="chunk.words?.length">
                  <template v-for="(word, widx) in chunk.words" :key="word.globalIndex ?? widx">
                    <span
                      :id="'chunk-word-' + (word.globalIndex ?? widx)"
                      :data-word-index="word.globalIndex ?? widx"
                      :data-word-start="word.start"
                      :data-word-end="word.end"
                      :data-word-text="wordText(word)"
                      :class="wordClasses(word)"
                      @pointerenter="prepareReaderWordHover"
                      @click.stop="onWordClick(word, $event)"
                      @contextmenu="onWordContextMenu(word, $event)"
                    ><span class="reader-word-text">{{ wordText(word) }}</span></span>{{ wordSeparator(wordText(word), wordText(chunk.words[widx + 1])) }}
                  </template>
                </template>
                <template v-else>{{ chunk.rawEn }}</template>
              </span>
            </span>
            <span v-if="chunk.ch?.trim()" class="chunk-translation" lang="zh-Hans">
              <span
                :id="'chunk-translation-' + idx"
                class="chunk-cn"
                @click="onChunkClick(chunk, idx, $event)"
              >{{ chunk.ch }}</span>
            </span>{{ separator }}
          </span>
        </span>
      </span>
    </p>
  </div>
</template>

<script>
import { computed, nextTick, onBeforeUnmount, onMounted, onUpdated, ref, watch } from 'vue'
import { useAudioStore } from '../pinia-stores/audio.js'
import { useTranscriptStore } from '../pinia-stores/transcript.js'
import { useChunkStore } from '../pinia-stores/chunk.js'
import { runtimeState } from '../composables/runtime-state-facade.js'
import { prepareReaderWordHover } from '../composables/reader-word-hover.js'
import { createChunkTranslationLayout } from '../composables/chunk-translation-layout.js'
import {
  handleChunkClick,
  handleChunkContextMenu,
  handleChunkWordClick,
  handleChunkWordContextMenu
} from '../composables/chunk-interactions.js'

function wordText(word) {
  return word?.word || word?.text || ''
}

function wordSeparator(current, next) {
  if (!current || !next) return ''
  if (/^[.,!?;:%)\]}”’]/.test(next)) return ''
  if (/^(?:n't|'s|'re|'ve|'ll|'d|'m)$/i.test(next)) return ''
  if (/[([{“‘]$/.test(current)) return ''
  return ' '
}

function isSentenceEnd(text) {
  return /[.!?]["')\]”’]*$/.test(text)
    && !/^(?:(?:[A-Z]\.)+|(?:mr|mrs|ms|dr|st|prof|vs|etc)\.)$/i.test(text)
}

function groupChunkSentences(paragraph) {
  const sentences = []
  let start = 0
  paragraph.forEach(({ endsSentence }, idx) => {
    if (!endsSentence) return
    sentences.push(paragraph.slice(start, idx + 1))
    start = idx + 1
  })
  // Without a sentence boundary, keep each translation with its original chunk.
  return {
    index: paragraph[0].idx,
    sentences: sentences.concat(paragraph.slice(start).map(entry => [entry]))
  }
}

function groupChunkParagraphs(chunks, keepSourceParagraphs) {
  const paragraphs = []
  let paragraph = []
  let wordCount = 0
  let previousToken = ''
  let previousChunk

  chunks.forEach((chunk, idx) => {
    const tokens = chunk.words?.length ? chunk.words.map(wordText) : (chunk.rawEn || '').trim().split(/\s+/).filter(Boolean)
    const sourceBoundaryKnown = keepSourceParagraphs && Number.isInteger(chunk.segId) && chunk.segId >= 0
      && Number.isInteger(previousChunk?.segId) && previousChunk.segId >= 0
    const pause = chunk.start - previousChunk?.end
    const naturalBreak = paragraph.at(-1)?.endsSentence && (wordCount >= 55 || (wordCount >= 24 && pause >= 0.8))
    const breakBeforeChunk = sourceBoundaryKnown ? chunk.segId !== previousChunk.segId : naturalBreak || (wordCount >= 80 && pause >= 1.2)
    if (breakBeforeChunk) {
      paragraphs.push(groupChunkSentences(paragraph))
      paragraph = []
      wordCount = 0
    }
    if (paragraph.length) paragraph.at(-1).separator = wordSeparator(previousToken, tokens[0])
    previousToken = tokens.at(-1) || ''
    paragraph.push({ chunk, idx, separator: '', endsSentence: isSentenceEnd(previousToken) })
    wordCount += tokens.length
    previousChunk = chunk
  })

  if (paragraph.length) paragraphs.push(groupChunkSentences(paragraph))
  return paragraphs
}

export default {
  name: 'ChunkModeView',
  setup() {
    const ts = useTranscriptStore()
    const chunkState = useChunkStore()
    const audio = useAudioStore()
    const paragraphs = computed(() => {
      const sourceType = audio.currentAudioMeta?.sourceType
      return groupChunkParagraphs(chunkState.chunkItems, sourceType === 'pasted-article' || sourceType === 'text-only')
    })
    const translationDisplay = computed(() => {
      const { chunkFocusMode, chunkCNHoldMode, isHoldingChunkCn, chunkCNVisible } = chunkState
      if (chunkFocusMode && !chunkCNHoldMode) return 'show-focused-chunk-translations'
      if (!(chunkCNHoldMode ? isHoldingChunkCn : chunkCNVisible)) return ''
      if (chunkFocusMode && chunkState.heldChunkTranslationIndex !== null) return 'show-held-chunk-translation'
      return chunkFocusMode ? 'show-active-chunk-translation' : 'show-all-chunk-translations'
    })
    const rootElement = ref(null)
    let activeChunkElement = null
    let translationLayout = null

    function syncActiveChunkClass() {
      const index = Number(chunkState.activeChunkIdx)
      const nextElement = Number.isInteger(index) && index >= 0 && rootElement.value
        ? rootElement.value.querySelector('#chunk-' + index)
        : null
      if (activeChunkElement && activeChunkElement !== nextElement) {
        activeChunkElement.classList.remove('chunk-active')
      }
      nextElement?.classList.add('chunk-active')
      activeChunkElement = nextElement
    }

    function syncChunkVisibility() {
      if (!rootElement.value) return
      rootElement.value.classList.toggle('reader-view-hidden', !chunkState.isChunkMode)
    }

    watch(
      () => chunkState.activeChunkIdx,
      () => nextTick(syncActiveChunkClass)
    )
    watch(
      () => chunkState.isChunkMode,
      () => nextTick(syncChunkVisibility)
    )
    watch(paragraphs, () => translationLayout?.refresh(), { flush: 'post' })
    onMounted(syncActiveChunkClass)
    onMounted(syncChunkVisibility)
    onMounted(() => { translationLayout = createChunkTranslationLayout(rootElement.value) })
    onUpdated(syncActiveChunkClass)
    onUpdated(syncChunkVisibility)
    onBeforeUnmount(() => {
      if (activeChunkElement) activeChunkElement.classList.remove('chunk-active')
      activeChunkElement = null
      translationLayout?.dispose()
    })

    function isMarkedWord(idx) {
      return !!(
        idx != null
        && runtimeState.markedMap
        && typeof runtimeState.markedMap.has === 'function'
        && runtimeState.markedMap.has(idx)
      )
    }

    function wordClasses(word) {
      var idx = word.globalIndex
      var classes = {}
      classes['annotation-word-selected'] = idx === ts.selectedAnnotationWordIndex
      if (isMarkedWord(idx)) {
        classes.marked = true
      }
      return classes
    }

    function chunkRef(chunk, index) {
      if (chunk && chunk.noteId) return chunk.noteId
      var segId = chunk && Number.isFinite(Number(chunk.segId)) ? Number(chunk.segId) : -1
      var start = Math.round((Number(chunk && chunk.start) || 0) * 1000)
      var end = Math.round((Number(chunk && chunk.end) || 0) * 1000)
      return 'seg-' + segId + '-t-' + start + '-' + end + '-i-' + index
    }

    function onWordClick(word, event) {
      handleChunkWordClick({ word: word, event: event, transcriptStore: ts })
    }

    function onWordContextMenu(word, event) {
      handleChunkWordContextMenu({ word: word, event: event })
    }

    function onChunkContextMenu(event) {
      handleChunkContextMenu({ event: event })
    }

    function onChunkClick(chunk, idx, event) {
      handleChunkClick({ chunk: chunk, index: idx, event: event, chunkStore: chunkState })
    }

    return { paragraphs, translationDisplay, chunkState, rootElement, chunkRef, wordClasses, wordText, wordSeparator, prepareReaderWordHover, onWordClick, onWordContextMenu, onChunkContextMenu, onChunkClick }
  }
}
</script>
