export function initHighlightControls(deps = {}) {
  var transcriptState = deps.transcriptState;
  var chunkState = deps.chunkState;
  var playbackState = deps.playbackState;
  var highlightModeBtn = deps.highlightModeBtn;
  var modeButtons = highlightModeBtn?.parentElement?.querySelectorAll('[data-highlight-mode]') ?? [];
  var audioPlayer = (typeof window !== 'undefined' && window.__mediaSource && typeof window.__mediaSource.createActiveMediaProxy === 'function')
    ? window.__mediaSource.createActiveMediaProxy(deps.audioPlayer)
    : deps.audioPlayer;

  function getForceUpdateUI() {
    if (typeof deps.getForceUpdateUI === 'function') return deps.getForceUpdateUI();
    return deps.forceUpdateUI;
  }

  function cycleHighlightMode() {
    setHighlightMode((transcriptState.highlightMode + 1) % 3);
  }

  function setHighlightMode(mode, preserveScroll = false) {
    if (transcriptState.highlightMode === mode) return;
    transcriptState.highlightMode = mode;
    playbackState.lastActiveSegIndex = -1;
    updateHighlightModeUI();
    var forceUpdateUI = getForceUpdateUI();
    if (typeof forceUpdateUI === 'function' && audioPlayer) {
      const previous = playbackState.userScrollSuppress;
      if (preserveScroll) playbackState.userScrollSuppress = true;
      try {
        forceUpdateUI(audioPlayer.currentTime);
      } finally {
        if (preserveScroll) playbackState.userScrollSuppress = previous;
      }
    }
  }

  function updateHighlightModeUI() {
    var text = ['高亮:关', '高亮:词', '高亮:句'][transcriptState.highlightMode];
    if (!highlightModeBtn) return;
    highlightModeBtn.textContent = text;
    highlightModeBtn.classList.toggle('active', transcriptState.highlightMode !== 0);
    for (const button of modeButtons) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.highlightMode) === transcriptState.highlightMode));
    }
    document.body.classList.toggle(
      'highlight-sentence-mode',
      transcriptState.highlightMode === 2 && !chunkState.isChunkMode
    );
  }

  for (const button of modeButtons) {
    button.addEventListener('click', () => setHighlightMode(Number(button.dataset.highlightMode), true));
  }
  updateHighlightModeUI();

  window.cycleHighlightMode = cycleHighlightMode;

  return {
    cycleHighlightMode: cycleHighlightMode,
    updateHighlightModeUI: updateHighlightModeUI
  };
}
