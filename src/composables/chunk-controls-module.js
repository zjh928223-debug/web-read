import { nextTick } from 'vue';
import { runtimeState } from './runtime-state-facade.js';
import { getPiniaRuntimeStores } from '../pinia-stores/runtime-registry.js';
import { getHoveredReaderChunkIndex } from './reader-word-hover.js';

export function initChunkControls(deps = {}) {
  var state = deps.state;
  var toggleChunkBtn = deps.toggleChunkBtn;
  var chunkCnHoldBtn = deps.chunkCnHoldBtn;
  var audioPlayer = (window.__mediaSource && typeof window.__mediaSource.createActiveMediaProxy === 'function')
    ? window.__mediaSource.createActiveMediaProxy(deps.audioPlayer)
    : deps.audioPlayer;
  let lastModeSwitch = null;

  function bridgeToPinia() {
    if (typeof deps.bridgeToPinia === 'function') deps.bridgeToPinia();
  }

  function getForceUpdateUI() {
    if (typeof deps.getForceUpdateUI === 'function') return deps.getForceUpdateUI();
    return deps.forceUpdateUI;
  }

  function renderTranscript() {
    if (typeof deps.renderTranscript === 'function') deps.renderTranscript();
  }

  function renderChunkMode() {
    if (typeof deps.renderChunkMode === 'function') deps.renderChunkMode();
  }

  function readerWord(isChunk, index) {
    return document.getElementById((isChunk ? 'chunk-word-' : 'word-') + index);
  }

  function scrollAnchor(view, container) {
    const viewport = container.getBoundingClientRect();
    let anchor = readerWord(state.isChunkMode, runtimeState.currentWordIndex);
    const active = anchor?.getBoundingClientRect();
    if (!active || active.top < viewport.top || active.bottom > viewport.bottom) {
      const words = view.querySelectorAll('[data-word-index]');
      let start = 0;
      let end = words.length;
      while (start < end) {
        const mid = (start + end) >> 1;
        if (words[mid].getBoundingClientRect().bottom < viewport.top) start = mid + 1;
        else end = mid;
      }
      anchor = words[start];
    }
    return anchor && { index: anchor.dataset.wordIndex, top: anchor.getBoundingClientRect().top };
  }

  function toggleChunkMode(forceState = null) {
    if (!state.chunkItems || state.chunkItems.length === 0 || !state.hasAiChunkData) {
      return;
    }

    var newState = forceState !== null ? forceState : !state.isChunkMode;
    if (newState === state.isChunkMode) return;

    const container = document.getElementById('main-app-area');
    const transcriptView = document.getElementById('transcript-vue-container');
    const chunkView = document.getElementById('chunk-vue-container');
    const oldView = state.isChunkMode ? chunkView : transcriptView;
    const oldTop = container?.scrollTop ?? 0;
    const time = audioPlayer?.currentTime ?? 0;
    const previous = lastModeSwitch;
    // The shorter view may clamp scrollTop. Restore the actual prior position on a round trip.
    const canRestore = previous && previous.mode === newState && previous.chunks === state.chunkItems
      && Math.abs(previous.time - time) < 0.002
      && (previous.toTop === null || Math.abs(previous.toTop - oldTop) < 0.75);
    const anchor = !canRestore && oldTop > 0 && oldView ? scrollAnchor(oldView, container) : null;
    const transition = { mode: state.isChunkMode, chunks: state.chunkItems, time, fromTop: oldTop, toTop: null };
    lastModeSwitch = transition;

    state.isChunkMode = newState;
    if (transcriptView && chunkView) {
      transcriptView.classList.toggle('reader-view-hidden', newState);
      chunkView.classList.toggle('reader-view-hidden', !newState);
    }
    if (!state.isChunkMode) {
      endHoldChunkCn();
      state.lastAiPrevTapChunkIndex = -1;
      state.lastAiPrevTapAt = 0;
    }
    localStorage.setItem('isChunkMode', state.isChunkMode);
    if (toggleChunkBtn) toggleChunkBtn.classList.toggle('active', state.isChunkMode);
    if (typeof deps.updateHighlightModeUI === 'function') deps.updateHighlightModeUI();

    const runtimeWordCount = Array.isArray(runtimeState.words) ? runtimeState.words.length : 0;
    if (runtimeWordCount <= 2000) {
      if (state.isChunkMode) renderChunkMode();
      else renderTranscript();
    }
    updateChunkFocusModeUI();

    nextTick(function () {
      if (lastModeSwitch !== transition) return;
      const forceUpdateUI = getForceUpdateUI();
      if (typeof forceUpdateUI === 'function' && audioPlayer) {
        const wasSuppressed = runtimeState.userScrollSuppress;
        runtimeState.userScrollSuppress = true;
        try {
          forceUpdateUI(audioPlayer.currentTime);
        } finally {
          runtimeState.userScrollSuppress = wasSuppressed;
        }
      }

      if (!container) return;
      const nextAnchor = anchor && readerWord(newState, anchor.index);
      const nextTop = nextAnchor ? container.scrollTop + nextAnchor.getBoundingClientRect().top - anchor.top : oldTop;
      container.scrollTop = canRestore ? previous.fromTop : nextTop;
      transition.toTop = container.scrollTop;
    });
  }

  function setChunkCnVisible(value) {
    if (!state.isChunkMode) return;
    state.chunkCnVisible = !!value;
    localStorage.setItem('st.chunkCnVisible', String(state.chunkCnVisible));
    bridgeToPinia();
  }

  function toggleChunkCn() {
    if (!state.isChunkMode) return;
    if (state.chunkCnMode === 'focus') {
      const hovered = getHoveredReaderChunkIndex(document);
      const index = hovered >= 0 ? hovered : state.lastActiveChunkIndex;
      if (state.chunkItems[index]?.ch?.trim()) {
        getPiniaRuntimeStores()?.chunk?.toggleFocusedChunkTranslation(index);
      }
      return;
    }
    setChunkCnVisible(!state.chunkCnVisible);
  }

  function updateChunkCnHoldBtn() {
    var btn = document.getElementById('btn-chunk-cn-hold');
    if (!btn) return;
    btn.classList.toggle('active', state.chunkCnHoldMode);
    btn.innerText = state.chunkCnHoldMode ? '按住' : '持续';
    bridgeToPinia();
  }

  function toggleChunkCnHoldMode() {
    endHoldChunkCn();
    state.chunkCnHoldMode = !state.chunkCnHoldMode;
    localStorage.setItem('st.chunkCnHoldMode', String(state.chunkCnHoldMode));
    updateChunkCnHoldBtn();
  }

  function beginHoldChunkCn() {
    if (!state.isChunkMode) return;
    const chunkStore = getPiniaRuntimeStores()?.chunk;
    if (chunkStore) {
      const hovered = state.chunkCnMode === 'focus' ? getHoveredReaderChunkIndex(document) : -1;
      chunkStore.heldChunkTranslationIndex = hovered >= 0 ? hovered : null;
    }
    state.isHoldingChunkCn = true;
  }

  function endHoldChunkCn() {
    state.isHoldingChunkCn = false;
    const chunkStore = getPiniaRuntimeStores()?.chunk;
    if (chunkStore) chunkStore.heldChunkTranslationIndex = null;
  }

  function updateChunkFocusModeUI() {
    var btn = document.getElementById('btn-chunk-focus');
    var legacyContainer = document.getElementById('transcript-container');
    var vueContainer = document.getElementById('chunk-vue-container');
    var isFocus = state.chunkCnMode === 'focus';
    if (btn) {
      btn.innerText = isFocus ? '聚焦' : '全局';
      btn.classList.toggle('active', isFocus);
    }
    if (legacyContainer) legacyContainer.classList.toggle('cn-mode-focus', isFocus);
    if (vueContainer) vueContainer.classList.toggle('cn-mode-focus', isFocus);
    bridgeToPinia();
  }

  function toggleChunkFocusMode() {
    if (!state.isChunkMode) return;
    state.chunkCnMode = state.chunkCnMode === 'global' ? 'focus' : 'global';
    localStorage.setItem('st.chunkCnMode', state.chunkCnMode);
    updateChunkFocusModeUI();
  }

  function toggleChunkShadow() {
    state.isChunkShadowOn = !state.isChunkShadowOn;
    localStorage.setItem('isChunkShadowOn', state.isChunkShadowOn);

    if (state.isChunkShadowOn) {
      document.body.classList.remove('hide-chunk-shadow');
    } else {
      document.body.classList.add('hide-chunk-shadow');
    }
    updateShadowBtnText();
  }

  function updateShadowBtnText() {
    var btn = document.getElementById('btn-toggle-shadow-manual');
    if (btn) btn.innerText = state.isChunkShadowOn ? '开关 S' : '开关 S';
  }

  function toggleChunkShadowManual() {
    toggleChunkShadow();
  }

  if (chunkCnHoldBtn && chunkCnHoldBtn.dataset.chunkControlsBound !== '1') {
    chunkCnHoldBtn.dataset.chunkControlsBound = '1';
    chunkCnHoldBtn.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      toggleChunkCnHoldMode();
    });
  }

  setTimeout(function () {
    try { updateChunkCnHoldBtn(); } catch (e) {}
  }, 0);

  var api = {
    toggleChunkMode: toggleChunkMode,
    setChunkCnVisible: setChunkCnVisible,
    toggleChunkCn: toggleChunkCn,
    updateChunkCnHoldBtn: updateChunkCnHoldBtn,
    toggleChunkCnHoldMode: toggleChunkCnHoldMode,
    beginHoldChunkCn: beginHoldChunkCn,
    endHoldChunkCn: endHoldChunkCn,
    updateChunkFocusModeUI: updateChunkFocusModeUI,
    toggleChunkFocusMode: toggleChunkFocusMode,
    toggleChunkShadow: toggleChunkShadow,
    updateShadowBtnText: updateShadowBtnText,
    toggleChunkShadowManual: toggleChunkShadowManual
  };

  window.toggleChunkMode = toggleChunkMode;
  window.toggleChunkFocusMode = toggleChunkFocusMode;
  window.toggleChunkShadowManual = toggleChunkShadowManual;
  window.updateChunkCnHoldBtn = updateChunkCnHoldBtn;

  return api;
}
