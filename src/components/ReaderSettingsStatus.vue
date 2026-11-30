<template>
  <ReaderBackgroundSettings />
  <Teleport to="#reader-settings-control-root">
    <Button
      id="reader-settings-toggle"
      type="button"
      variant="floating"
      size="reader"
      data-ui-owner="reader"
      aria-controls="reader-settings"
      :aria-expanded="settingsOpen"
      @click="toggleSettings"
    >阅读设置<span aria-hidden="true">{{ settingsOpen ? '▴' : '▾' }}</span></Button>
  </Teleport>
  <Teleport to="#reader-settings-tabs-root">
    <div class="reader-settings-tabs" role="tablist" aria-label="阅读设置分类" @keydown="handleTabKey">
      <button
        v-for="{ id, label } in settingsTabs"
        :id="`reader-settings-tab-${id}`"
        :key="id"
        type="button"
        role="tab"
        data-ui-owner="reader"
        :aria-controls="`reader-settings-${id}`"
        :aria-selected="activeSettingsTab === id"
        :tabindex="activeSettingsTab === id ? 0 : -1"
        @pointerenter="hoverSettingsTab(id, $event)"
        @pointerleave="cancelTabHover"
        @click="selectSettingsTab(id)"
      >{{ label }}</button>
    </div>
  </Teleport>
  <Teleport to="#reader-chinese-settings-root">
    <div class="reader-settings-line">
      <span id="reader-chinese-trigger-title">中文触发</span>
      <div class="reader-settings-choices" role="group" aria-labelledby="reader-chinese-trigger-title">
        <button type="button" data-ui-owner="reader" :aria-pressed="!chunk.chunkCNHoldMode"
          @click="setChineseHold(false)">持续</button>
        <button type="button" data-ui-owner="reader" :aria-pressed="chunk.chunkCNHoldMode"
          @click="setChineseHold(true)">按住</button>
      </div>
    </div>
    <div class="reader-settings-line">
      <span id="reader-chinese-scope-title">中文范围</span>
      <div class="reader-settings-choices" role="group" aria-labelledby="reader-chinese-scope-title">
        <button type="button" data-ui-owner="reader" :aria-pressed="chunk.chunkFocusMode"
          :disabled="!chunk.isChunkMode" @click="setChineseFocus(true)">聚焦</button>
        <button type="button" data-ui-owner="reader" :aria-pressed="!chunk.chunkFocusMode"
          :disabled="!chunk.isChunkMode" @click="setChineseFocus(false)">全局</button>
      </div>
    </div>
  </Teleport>
  <Teleport to="#reader-word-effect-control-root">
    <div class="reader-settings-row rw:flex rw:flex-wrap rw:items-center">
      <label for="reader-marked-word-color">标记词字色</label>
      <input
        id="reader-marked-word-color"
        type="color"
        class="color-input"
        :value="markedWordColor || defaultMarkedWordColor"
        @input="setMarkedWordColor($event.target.value)"
      >
      <Button
        type="button"
        variant="floating"
        size="reader"
        data-ui-owner="reader"
        aria-label="恢复默认标记词字色"
        :disabled="!markedWordColor"
        @click="setMarkedWordColor('')"
      >恢复默认</Button>
    </div>
    <div class="reader-settings-row rw:flex rw:flex-wrap rw:items-center" role="group" aria-label="单词提示样式">
      <span>单词提示</span>
      <Button
        id="reader-word-effect-magnify"
        type="button"
        variant="floating"
        size="reader"
        data-ui-owner="reader"
        :class="{ active: wordEffect === 'magnify' }"
        :aria-pressed="wordEffect === 'magnify'"
        @click="setWordEffect('magnify')"
      ><span class="reader-word-effect-check" aria-hidden="true">{{ wordEffect === 'magnify' ? '✓' : '' }}</span>悬停微放大</Button>
      <Button
        id="reader-word-effect-underline"
        type="button"
        variant="floating"
        size="reader"
        data-ui-owner="reader"
        :class="{ active: wordEffect === 'underline' }"
        :aria-pressed="wordEffect === 'underline'"
        @click="setWordEffect('underline')"
      ><span class="reader-word-effect-check" aria-hidden="true">{{ wordEffect === 'underline' ? '✓' : '' }}</span>灰色下划线</Button>
    </div>
  </Teleport>
  <Teleport to="#reader-video-control-root">
    <Button
      type="button"
      variant="floating"
      size="reader"
      data-ui-owner="reader"
      :disabled="!media.videoAvailable"
      :aria-pressed="media.videoPreferred"
      :title="media.videoAvailable ? '显示或隐藏视频窗口；保留音频播放' : '当前材料没有可用的视频'"
      @click="toggleVideo"
    >{{ media.videoPreferred ? '隐藏视频' : '显示视频' }}</Button>
  </Teleport>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ReaderBackgroundSettings from './ReaderBackgroundSettings.vue'
import { Button } from './ui/button/index.js'
import { useChunkStore } from '../pinia-stores/chunk.js'
import { useTranscriptStore } from '../pinia-stores/transcript.js'
import { useUiStore } from '../pinia-stores/ui.js'
import { useAudioStore } from '../pinia-stores/audio.js'
import { recordBestEffortFailure } from '../services/runtime/best-effort.js'

const chunk = useChunkStore()
const transcript = useTranscriptStore()
const ui = useUiStore()
const audioStore = useAudioStore()
watch(() => audioStore.currentAudioMeta?.sourceType, (sourceType) => {
  const player = document.getElementById('audio-player')
  if (player) player.dataset.textOnly = String(sourceType === 'text-only')
}, { immediate: true })
watch([() => chunk.isChunkMode, () => transcript.segments.length > 0], ([chunkMode, hasArticle]) => {
  const mode = chunkMode ? 'AI切分' : '普通文本'
  const button = document.getElementById('toggle-chunk-btn')
  if (button) {
    button.textContent = mode
    button.toggleAttribute('data-article-open', hasArticle)
  }
  if (hasArticle) ui.showNotice('reader-mode', `阅读模式：${mode}`)
}, { immediate: true })
const media = ref({ videoAvailable: false, videoPreferred: false })
const settingsOpen = ref(false)
const settingsTabs = [
  { id: 'reading', label: '阅读' },
  { id: 'appearance', label: '外观' },
  { id: 'tools', label: '工具' },
  { id: 'legacy', label: '过时' },
]
const activeSettingsTab = ref('reading')
const wordEffect = ref('magnify')
const wordEffectStorageKey = 'st.readerWordEffect'
const markedWordColor = ref('')
const defaultMarkedWordColor = ref('')
const markedWordColorStorageKey = 'st.markedWordColor'
let unsubscribe = null
let settingsElement = null
let settingsTrigger = null
let settingsBody = null
let settingsToolbar = null
let toolbarScroll = null
let tabHoverTimer
let pendingSettingsTab = null
let paneContentAnimation = null
let paneHeightAnimation = null

function cancelTabHover() {
  clearTimeout(tabHoverTimer)
}

function cancelTabTransition() {
  cancelTabHover()
  pendingSettingsTab = null
  paneContentAnimation?.cancel()
  paneHeightAnimation?.cancel()
}

function showSettingsTab(id) {
  activeSettingsTab.value = id
  for (const pane of settingsElement?.querySelectorAll('[role="tabpanel"]') ?? []) {
    pane.hidden = pane.id !== `reader-settings-${id}`
  }
  if (settingsBody) settingsBody.scrollTop = 0
}

function selectSettingsTab(id, { animate = true } = {}) {
  cancelTabHover()
  if (animate && (pendingSettingsTab === id || (!pendingSettingsTab && activeSettingsTab.value === id))) return
  const body = settingsBody
  if (!animate || !body?.animate) {
    cancelTabTransition()
    showSettingsTab(id)
    return
  }
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const opacity = Number(getComputedStyle(body).opacity)
  paneContentAnimation?.cancel()
  if (activeSettingsTab.value === id) {
    pendingSettingsTab = null
    paneContentAnimation = body.animate([{ opacity }, { opacity: 1 }], { duration: 110, easing: 'ease-out' })
    return
  }

  pendingSettingsTab = id
  const fadeOut = body.animate([{ opacity }, { opacity: 0 }], { duration: 85, easing: 'ease-in', fill: 'forwards' })
  paneContentAnimation = fadeOut
  fadeOut.onfinish = () => {
    if (pendingSettingsTab !== id || paneContentAnimation !== fadeOut) return
    pendingSettingsTab = null
    const previousHeight = body.getBoundingClientRect().height
    paneHeightAnimation?.cancel()
    showSettingsTab(id)
    const nextHeight = body.getBoundingClientRect().height
    if (!reducedMotion && Math.abs(nextHeight - previousHeight) > 1) {
      paneHeightAnimation = body.animate(
        [{ height: `${previousHeight}px` }, { height: `${nextHeight}px` }],
        { duration: 190, easing: 'ease-out' },
      )
    }
    const enterFrames = reducedMotion
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }]
    paneContentAnimation = body.animate(enterFrames, { duration: 200, easing: 'ease-out' })
    fadeOut.cancel()
  }
}

function hoverSettingsTab(id, event) {
  if (event.pointerType !== 'mouse') return
  if (id === activeSettingsTab.value) {
    selectSettingsTab(id)
    return
  }
  cancelTabHover()
  tabHoverTimer = setTimeout(() => selectSettingsTab(id), 55)
}

function handleTabKey(event) {
  const current = settingsTabs.findIndex(({ id }) => event.target.id === `reader-settings-tab-${id}`)
  if (current === -1) return
  const last = settingsTabs.length - 1
  const next = {
    ArrowLeft: current === 0 ? last : current - 1,
    ArrowRight: current === last ? 0 : current + 1,
    Home: 0,
    End: last,
  }[event.key]
  if (next === undefined) return
  event.preventDefault()
  const id = settingsTabs[next].id
  selectSettingsTab(id)
  document.getElementById(`reader-settings-tab-${id}`)?.focus()
}

function positionSettingsPanel() {
  if (!settingsElement?.open || !settingsTrigger || !settingsToolbar) return
  const trigger = settingsTrigger.getBoundingClientRect()
  const top = trigger.bottom - settingsToolbar.getBoundingClientRect().top
  const arrow = settingsElement.getBoundingClientRect().right - (trigger.left + trigger.width / 2)
  settingsElement.style.setProperty('--reader-settings-top', `${top}px`)
  settingsElement.style.setProperty('--reader-settings-arrow-right', `${arrow}px`)
}

function setChineseHold(hold) {
  if (chunk.chunkCNHoldMode !== hold) document.getElementById('btn-chunk-cn-hold')?.click()
}

function setChineseFocus(focus) {
  if (chunk.chunkFocusMode !== focus) document.getElementById('btn-chunk-focus')?.click()
}

function syncSettings() {
  const open = Boolean(settingsElement?.open)
  if (open && !settingsOpen.value) {
    defaultMarkedWordColor.value = getComputedStyle(document.documentElement)
      .getPropertyValue('--reader-default-mark-color').trim()
    selectSettingsTab('reading', { animate: false })
    positionSettingsPanel()
    const player = window.__mediaSource?.getActiveMediaElement?.() ?? document.getElementById('audio-player')
    if (player && !player.paused) player.pause()
  }
  if (!open) cancelTabTransition()
  settingsOpen.value = open
}

function toggleSettings(event) {
  if (!settingsElement) return
  settingsElement.open = !settingsElement.open
  syncSettings()
  if (settingsElement.open && event.detail === 0) {
    document.getElementById('reader-settings-tab-reading')?.focus({ preventScroll: true })
  }
}

function closeSettingsOnOutsideClick(event) {
  if (!settingsElement?.open) return
  const path = event.composedPath()
  if (path.includes(settingsElement) || path.includes(settingsTrigger)) return
  closeSettings()
}

function closeSettings(restoreFocus) {
  if (!settingsElement?.open) return
  settingsElement.open = false
  syncSettings()
  if (restoreFocus) settingsTrigger?.focus({ preventScroll: true })
}

function closeSettingsOnEscape(event) {
  if (event.key === 'Escape' && !event.defaultPrevented) closeSettings(true)
}

function toggleVideo() {
  const source = window.__mediaSource
  if (media.value.videoAvailable && typeof source?.setVideoPreferred === 'function') {
    source.setVideoPreferred(!media.value.videoPreferred)
  }
}

function applyWordEffect(value) {
  wordEffect.value = value === 'underline' ? 'underline' : 'magnify'
  document.documentElement.dataset.readerWordEffect = wordEffect.value
}

function reportWordEffectStorageFailure(error) {
  recordBestEffortFailure(error, {
    operationId: 'reader-word-effect-preference',
    reason: 'word effects remain usable when browser preferences are unavailable',
  })
}

function setWordEffect(value) {
  applyWordEffect(value)
  try {
    localStorage.setItem(wordEffectStorageKey, wordEffect.value)
  } catch (error) {
    reportWordEffectStorageFailure(error)
  }
}

function applyMarkedWordColor(value) {
  markedWordColor.value = /^#[0-9a-f]{6}$/i.test(value ?? '') ? value.toLowerCase() : ''
  const rootStyle = document.documentElement.style
  if (markedWordColor.value) rootStyle.setProperty('--reader-mark-color', markedWordColor.value)
  else rootStyle.removeProperty('--reader-mark-color')
}

function reportMarkedWordColorStorageFailure(error) {
  recordBestEffortFailure(error, {
    operationId: 'reader-marked-word-color-preference',
    reason: 'the marked word color remains usable when browser preferences are unavailable',
  })
}

function setMarkedWordColor(value) {
  applyMarkedWordColor(value)
  try {
    if (markedWordColor.value) localStorage.setItem(markedWordColorStorageKey, markedWordColor.value)
    else localStorage.removeItem(markedWordColorStorageKey)
  } catch (error) {
    reportMarkedWordColorStorageFailure(error)
  }
}

onMounted(() => {
  try {
    applyWordEffect(localStorage.getItem(wordEffectStorageKey))
  } catch (error) {
    applyWordEffect('magnify')
    reportWordEffectStorageFailure(error)
  }
  try {
    applyMarkedWordColor(localStorage.getItem(markedWordColorStorageKey))
  } catch (error) {
    reportMarkedWordColorStorageFailure(error)
  }
  settingsElement = document.getElementById('reader-settings')
  settingsTrigger = document.getElementById('reader-settings-toggle')
  settingsBody = settingsElement?.querySelector('.reader-settings-body')
  settingsToolbar = settingsElement?.closest('[data-reader-toolbar="main"]')
  toolbarScroll = settingsTrigger?.closest('.reader-toolbar-scroll')
  syncSettings()
  settingsElement?.addEventListener('toggle', syncSettings)
  toolbarScroll?.addEventListener('scroll', positionSettingsPanel)
  window.addEventListener('resize', positionSettingsPanel)
  document.addEventListener('click', closeSettingsOnOutsideClick, true)
  document.addEventListener('keydown', closeSettingsOnEscape)
  const source = window.__mediaSource
  if (typeof source?.subscribe === 'function') {
    unsubscribe = source.subscribe(next => { media.value = next })
  }
})

onBeforeUnmount(() => {
  cancelTabTransition()
  document.removeEventListener('click', closeSettingsOnOutsideClick, true)
  document.removeEventListener('keydown', closeSettingsOnEscape)
  window.removeEventListener('resize', positionSettingsPanel)
  toolbarScroll?.removeEventListener('scroll', positionSettingsPanel)
  settingsElement?.removeEventListener('toggle', syncSettings)
  settingsElement = null
  if (typeof unsubscribe === 'function') unsubscribe()
  unsubscribe = null
})
</script>
