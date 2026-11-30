import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

export const useChunkStore = defineStore('chunk', () => {
  const isChunkMode = ref(false)
  const chunkItems = ref([])
  const hasAiChunkData = ref(false)
  const activeChunkIdx = ref(-1)
  const chunkCNVisible = ref(false)
  const chunkCNHoldMode = ref(true)
  const chunkFocusMode = ref(true)
  const chunkShadowVisible = ref(true)
  const isHoldingChunkCn = ref(false)
  const heldChunkTranslationIndex = ref(null)
  const holdPrevChunkCnVisible = ref(null)
  const focusedChunkTranslations = ref(new Set())
  const lastAiPrevTapChunkIndex = ref(-1)
  const lastAiPrevTapAt = ref(0)

  watch(chunkItems, () => {
    focusedChunkTranslations.value.clear()
    isHoldingChunkCn.value = false
    heldChunkTranslationIndex.value = null
  }, { flush: 'sync' })

  function toggleFocusedChunkTranslation(chunkIndex) {
    const visibleChunks = focusedChunkTranslations.value
    if (!visibleChunks.delete(chunkIndex)) visibleChunks.add(chunkIndex)
  }

  return {
    isChunkMode,
    chunkItems,
    hasAiChunkData,
    activeChunkIdx,
    chunkCNVisible,
    chunkCNHoldMode,
    chunkFocusMode,
    chunkShadowVisible,
    isHoldingChunkCn,
    heldChunkTranslationIndex,
    holdPrevChunkCnVisible,
    focusedChunkTranslations,
    toggleFocusedChunkTranslation,
    lastAiPrevTapChunkIndex,
    lastAiPrevTapAt
  }
})
