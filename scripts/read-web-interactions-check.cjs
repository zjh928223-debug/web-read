const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const targetUrl = process.env.READ_WEB_URL || process.env.READ26_URL || 'http://127.0.0.1:4173/';
const artifactsDir = process.env.READ_WEB_ARTIFACTS_DIR || path.join(process.cwd(), '.playwright-artifacts');
const screenshotPath = path.join(artifactsDir, 'read-web-interactions.png');
const reportPath = path.join(artifactsDir, 'read-web-interactions-report.json');

function makeSilentWavDataUrl(seconds = 6, sampleRate = 8000) {
  const numSamples = seconds * sampleRate;
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  return `data:audio/wav;base64,${buffer.toString('base64')}`;
}

async function ensureArtifactsDir() {
  await fs.promises.mkdir(artifactsDir, { recursive: true });
}

async function main() {
  await ensureArtifactsDir();

  const consoleErrors = [];
  const pageErrors = [];
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, acceptDownloads: true, serviceWorkers: 'block' });

  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });

  if (process.env.READ_WEB_BROWSER_FIXTURE) {
    await require(path.resolve(process.env.READ_WEB_BROWSER_FIXTURE))(page.context());
  }
  await page.goto(targetUrl, { waitUntil: 'load', timeout: 30000 });
  await page.waitForFunction(
    () => typeof window.processTranscript === 'function',
    null,
    { timeout: 10000 }
  );
  await page.evaluate(async () => {
    window.__interactionRuntimeState = (await import('/src/composables/runtime-state-facade.js')).runtimeState;
    window.__interactionStores = (await import('/src/pinia-stores/runtime-registry.js')).requirePiniaRuntimeStores();
  });
  await page.waitForFunction(
    () => (window.AnnotationGenerationDiagnostics?.getEvents?.() || [])
      .some((entry) => entry.event === 'app.startup_complete'),
    null,
    { timeout: 15000 }
  );

  await page.locator('#theme-toggle').click();
  await page.locator('#theme-mode-dark').click();
  const theme = page.locator('html');
  assert.equal(await theme.getAttribute('data-theme'), 'dark', 'clicking the dark option should apply the theme');
  assert.equal(await page.locator('#theme-custom-panel').isVisible(), true);
  await page.locator('#theme-mode-light').click();
  assert.equal(await theme.getAttribute('data-theme'), null);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#theme-custom-panel').isVisible(), false);

  const annotationImportUi = await page.evaluate(() => ({
    hasLightweightExportButton: !!document.getElementById('btn-export-annotation-lightweight'),
    hasLightweightImportButton: !!document.getElementById('btn-import-annotation-lightweight'),
    hasLightweightInput: !!document.getElementById('import-annotation-lightweight-file'),
    hasGeneratedButton: !!document.getElementById('btn-import-annotation-generated'),
    hasGeneratedInput: !!document.getElementById('import-annotation-generated-file'),
    hasPromptButton: !!document.getElementById('btn-annotation-generate'),
    hasPromptPanel: !!document.getElementById('annotation-prompt-panel'),
    hasPromptStatus: !!document.getElementById('annotation-generation-status'),
    hasPromptEntryUi: typeof window.AnnotationGenerationEntryUI !== 'undefined'
  }));

  const defaultHighlightUi = await page.evaluate(() => ({
    stateHighlightMode: window.__interactionRuntimeState.highlightMode,
    piniaHighlightMode: window.__interactionStores.transcript.highlightMode,
    buttonText: document.getElementById('highlight-mode-btn')
      ? document.getElementById('highlight-mode-btn').textContent.trim()
      : '',
    bodySentenceClass: document.body.classList.contains('highlight-sentence-mode')
  }));

  const removedFeatureUi = await page.evaluate(() => ({
    deprecatedOptions: !!document.querySelector('.deprecated-options'),
    loadChunkButton: !!document.getElementById('btn-load-chunk'),
    loadClozeButton: !!document.getElementById('btn-load-cloze'),
    hotkeyNotesInput: !!document.getElementById('hotkey-notes-input'),
    hotkeyChunkNoteInput: !!document.getElementById('hotkey-chunk-note-input'),
    importChunkNotesButton: !!document.getElementById('btn-import-chunk-notes'),
    exportChunkNotesButton: !!document.getElementById('btn-export-chunk-notes'),
    chunkNoteContextMenu: !!document.getElementById('chunk-note-ctx-menu'),
    clozeQuizSection: !!document.getElementById('cloze-quiz-section')
  }));

  await page.evaluate((audioSrc) => {
    window.processTranscript({
      segments: [
        {
          start: 0,
          end: 2,
          words: [
            { word: 'One', start: 0, end: 1 },
            { word: 'two', start: 1, end: 2 }
          ]
        },
        {
          start: 2,
          end: 4,
          translation: 'Second translation',
          words: [
            { word: 'Second', start: 2, end: 3 },
            { word: 'line', start: 3, end: 4 }
          ]
        },
        {
          start: 4,
          end: 6,
          words: [
            { word: 'Third', start: 4, end: 5 },
            { word: 'line', start: 5, end: 6 }
          ]
        }
      ]
    });
    const audio = document.getElementById('audio-player');
    audio.src = audioSrc;
    audio.muted = true;
  }, makeSilentWavDataUrl(6));

  await page.waitForSelector('#word-2', { timeout: 10000 });
  await page.click('#word-2');
  await page.waitForFunction(
    () => window.__interactionStores.transcript.currentWordIndex === 2,
    null,
    { timeout: 5000 }
  );

  const wordLayoutBeforeMark = await page.locator('#transcript-vue-container [data-word-index]').evaluateAll(
    elements => elements.map(element => [element.offsetLeft, element.offsetTop, element.offsetWidth, element.offsetHeight])
  );
  await page.keyboard.press('m');
  await page.waitForSelector('#word-2.marked', { timeout: 5000 });
  const wordLayoutAfterMark = await page.locator('#transcript-vue-container [data-word-index]').evaluateAll(
    elements => elements.map(element => [element.offsetLeft, element.offsetTop, element.offsetWidth, element.offsetHeight])
  );
  assert.deepEqual(wordLayoutAfterMark, wordLayoutBeforeMark, 'marking a word must not move or resize the transcript');

  const normalInteraction = await page.evaluate(() => {
    const audio = document.getElementById('audio-player');
    const word = document.getElementById('word-2');
    return {
      time: audio.currentTime,
      activeWordIdx: window.__interactionStores.transcript.activeWordIdx,
      activeSegIdx: window.__interactionStores.transcript.activeSegIdx,
      currentWordIndex: window.__interactionStores.transcript.currentWordIndex,
      marked: !!(word && word.classList.contains('marked')),
      wordStart: word ? word.dataset.wordStart : ''
    };
  });

  const readerSettingsToggle = page.locator('#reader-settings-toggle');
  await page.locator('#audio-player').evaluate(audio => audio.play());
  await readerSettingsToggle.click();
  await page.waitForFunction(() => document.getElementById('reader-settings').open && document.getElementById('audio-player').paused);
  await readerSettingsToggle.click();
  await page.waitForFunction(() => !document.getElementById('reader-settings').open && document.getElementById('audio-player').paused);
  await readerSettingsToggle.click();
  const readingTab = page.getByRole('tab', { name: '阅读', exact: true });
  const appearanceTab = page.getByRole('tab', { name: '外观' });
  const toolsTab = page.getByRole('tab', { name: '工具' });
  const legacyTab = page.getByRole('tab', { name: '过时' });
  assert.equal(await readingTab.getAttribute('aria-selected'), 'true');
  assert.equal(await page.getByRole('button', { name: '关闭阅读设置' }).count(), 0);
  const toolsTabBox = await toolsTab.boundingBox();
  const legacyTabBox = await legacyTab.boundingBox();
  assert.ok(legacyTabBox.x - toolsTabBox.x - toolsTabBox.width > 40, 'the legacy tab should sit apart on the right');
  const triggerBox = await readerSettingsToggle.boundingBox();
  const panelBox = await page.locator('#reader-settings').boundingBox();
  const playerBox = await page.locator('#audio-player').boundingBox();
  assert.ok(panelBox.y > triggerBox.y + triggerBox.height && panelBox.y < playerBox.y + playerBox.height,
    'the settings panel should open below its button, overlapping the player row');
  const articleTop = await page.locator('.reading-shell').evaluate(el => el.getBoundingClientRect().top);
  await appearanceTab.hover();
  await page.locator('#reader-background-title').waitFor();
  await page.locator('#reader-background-title').hover();
  assert.equal(await appearanceTab.getAttribute('aria-selected'), 'true', 'moving into the pane should keep the hovered tab open');
  await toolsTab.hover();
  await page.locator('#reader-hotkey-settings-title').waitFor();
  const hotkeySizes = await page.locator('.reader-settings-hotkeys input').evaluateAll(inputs =>
    inputs.map(input => [input.offsetWidth, input.offsetHeight])
  );
  assert.equal(new Set(hotkeySizes.map(size => size.join('x'))).size, 1);
  assert.equal(await page.locator('#reader-file-settings-title').isVisible(), false);
  await legacyTab.hover();
  await page.locator('#reader-file-settings-title').waitFor();
  const fileButtonSizes = await page.locator('.reader-settings-file-actions > :is(button,label)').evaluateAll(buttons =>
    buttons.map(button => [button.offsetWidth, button.offsetHeight])
  );
  assert.equal(fileButtonSizes.length, 5);
  assert.equal(new Set(fileButtonSizes.map(size => size.join('x'))).size, 1);
  assert.equal(await page.locator('.reading-shell').evaluate(el => el.getBoundingClientRect().top), articleTop);
  await readerSettingsToggle.click();
  await readerSettingsToggle.click();
  assert.equal(await readingTab.getAttribute('aria-selected'), 'true', 'reopening should start on 阅读');
  await toolsTab.hover();
  await page.click('#hotkey-backward-input');
  const hotkeyWaitingUi = await page.evaluate(() => {
    const input = document.getElementById('hotkey-backward-input');
    return {
      value: input.value,
      waiting: input.classList.contains('is-hotkey-waiting'),
      readOnly: input.readOnly,
      role: input.getAttribute('role'),
      ariaBusy: input.getAttribute('aria-busy')
    };
  });
  await page.keyboard.press('Shift+A');
  await page.waitForFunction(
    () => {
      const input = document.getElementById('hotkey-backward-input');
      return input && input.value === 'a' && !input.classList.contains('is-hotkey-waiting');
    },
    null,
    { timeout: 5000 }
  );
  const hotkeySingleKeyCapture = await page.evaluate(() => ({
    backwardInput: document.getElementById('hotkey-backward-input').value,
    storedBackwardKey: localStorage.getItem('st.backwardKey'),
    stateBackwardKey: window.__interactionRuntimeState.backwardKey
  }));
  await page.click('#hotkey-backward-input');
  await page.keyboard.press('z');
  await page.evaluate(() => {
    const audio = document.getElementById('audio-player');
    audio.currentTime = 2.2;
    window.forceUpdateUI(2.2);
    const focusTarget = document.getElementById('main-app-area') || document.body;
    if (focusTarget && typeof focusTarget.focus === 'function') focusTarget.focus();
  });
  await page.keyboard.press('z');
  await page.waitForFunction(
    () => document.getElementById('audio-player').currentTime <= 2.05,
    null,
    { timeout: 5000 }
  );
  const hotkeyCustomization = await page.evaluate(() => ({
    backwardInput: document.getElementById('hotkey-backward-input').value,
    storedBackwardKey: localStorage.getItem('st.backwardKey'),
    legacyBackwardKey: localStorage.getItem('backwardKey'),
    audioTimeAfterCustomBackward: document.getElementById('audio-player').currentTime,
    activeElementId: document.activeElement ? document.activeElement.id : ''
  }));

  await page.click('#hotkey-chunk-cn-input');
  await page.keyboard.press('Shift+C');
  await page.click('#hotkey-chunk-cn-input');
  await page.keyboard.press('CapsLock');
  const hotkeyCapsIgnored = await page.evaluate(() => {
    const input = document.getElementById('hotkey-chunk-cn-input');
    return {
      value: input.value,
      waiting: input.classList.contains('is-hotkey-waiting'),
      storedChunkCnKey: localStorage.getItem('st.chunkCnKey'),
      stateChunkCnKey: window.__interactionRuntimeState.chunkCnKey
    };
  });
  await page.keyboard.press('Escape');
  const hotkeyImeNormalization = await page.evaluate(() => ({
    chunkCnInput: document.getElementById('hotkey-chunk-cn-input').value,
    storedChunkCnKey: localStorage.getItem('st.chunkCnKey'),
    stateChunkCnKey: window.__interactionRuntimeState.chunkCnKey,
    inputLang: document.getElementById('hotkey-chunk-cn-input').getAttribute('lang'),
    autocomplete: document.getElementById('hotkey-chunk-cn-input').getAttribute('autocomplete'),
    spellcheck: document.getElementById('hotkey-chunk-cn-input').getAttribute('spellcheck')
  }));

  await readingTab.hover();
  await page.click('.speed-btn[data-speed="1.25"]');
  await page.click('#toggle-follow');
  await page.evaluate(() => {
    const audio = document.getElementById('audio-player');
    audio.currentTime = 2.2;
    window.forceUpdateUI(2.2);
  });
  await page.waitForSelector('#segment-1.sentence-active', { timeout: 5000 });
  const controlsInteraction = await page.evaluate(() => {
    const audio = document.getElementById('audio-player');
    return {
      playbackRate: audio.playbackRate,
      speed125Active: !!document.querySelector('.speed-btn[data-speed="1.25"].speed-button-active'),
      autoFollow: window.__interactionRuntimeState.autoFollow,
      followButtonOn: document.getElementById('toggle-follow').classList.contains('on'),
      highlightMode: window.__interactionRuntimeState.highlightMode,
      piniaHighlightMode: window.__interactionStores.transcript.highlightMode,
      activeSentence: document.querySelector('.sentence-active') ? document.querySelector('.sentence-active').id : ''
    };
  });
  await page.click('[data-highlight-mode="0"]');
  assert.equal(await page.locator('[data-highlight-mode="0"]').getAttribute('aria-pressed'), 'true');
  await page.click('[data-highlight-mode="1"]');
  await page.evaluate(() => window.forceUpdateUI(document.getElementById('audio-player').currentTime));
  await page.waitForFunction(
    () => window.__interactionRuntimeState.highlightMode === 1 && window.__interactionStores.transcript.highlightMode === 1,
    null,
    { timeout: 5000 }
  );

  await page.evaluate(() => {
    window.processChunkData({
      s: [
        { id: 0, chunks: [{ en: 'One two', zh: 'one two', a: 1, b: 2 }] },
        { id: 1, chunks: [
          { en: 'Second', zh: 'second', a: 1, b: 1 },
          { en: 'line', zh: 'line', a: 2, b: 2 }
        ] },
        { id: 2, chunks: [{ en: 'Third line', zh: 'third line', a: 1, b: 2 }] }
      ]
    });
    if (window.__interactionRuntimeState.highlightMode !== 2) {
      window.cycleHighlightMode();
    }
  });
  await page.waitForSelector('#chunk-1', { timeout: 10000 });
  const chunkAutoEntry = await page.evaluate(() => ({
    stateIsChunkMode: window.__interactionRuntimeState.isChunkMode,
    piniaIsChunkMode: window.__interactionStores.chunk.isChunkMode,
    buttonActive: document.getElementById('toggle-chunk-btn').classList.contains('active'),
    buttonText: document.getElementById('toggle-chunk-btn').textContent.trim()
  }));
  const paragraph = page.locator('#chunk-vue-container .chunk-paragraph');
  assert.equal(await paragraph.count(), 1);
  await page.waitForFunction(() =>
    document.querySelector('#chunk-vue-container .chunk-paragraph')?.checkVisibility({ contentVisibilityAuto: true })
  );
  assert.equal((await paragraph.innerText()).replace(/\s+/g, ' ').trim(), 'One two Second line Third line');
  const modeButton = page.locator('#toggle-chunk-btn');
  await page.click('#chunk-0');
  await page.locator('#chunk-0.chunk-active').waitFor();
  await modeButton.click();
  assert.equal(await modeButton.innerText(), '普通文本');
  await page.click('#word-0');
  await page.locator('#segment-0.sentence-active').waitFor();
  await modeButton.click();
  assert.equal(await modeButton.innerText(), 'AI切分');
  await page.locator('#chunk-0.chunk-active').waitFor();
  await page.click('#chunk-1');
  await page.waitForSelector('#chunk-1.chunk-active', { timeout: 10000 });

  const readChunkLayout = () => paragraph.locator('.chunk-sentence').evaluateAll((sentences) =>
    sentences.map((sentence) => {
      const { x, y, width, height } = sentence.getBoundingClientRect();
      return { x, y, width, height };
    })
  );
  const chunkLayoutBeforeHold = await readChunkLayout();
  const chunkDefaults = await page.evaluate(() => {
    const activeCn = document.getElementById('chunk-translation-1');
    return {
      stateMode: window.__interactionRuntimeState.chunkCnMode,
      stateHold: window.__interactionRuntimeState.chunkCnHoldMode,
      stateVisible: window.__interactionRuntimeState.chunkCnVisible,
      piniaFocus: window.__interactionStores.chunk.chunkFocusMode,
      piniaHold: window.__interactionStores.chunk.chunkCNHoldMode,
      piniaVisible: window.__interactionStores.chunk.chunkCNVisible,
      focusButtonText: document.getElementById('btn-chunk-focus').textContent.trim(),
      holdButtonText: document.getElementById('btn-chunk-cn-hold').textContent.trim(),
      rootFocusClass: document.getElementById('chunk-vue-container').classList.contains('cn-mode-focus'),
      activeCnHidden: activeCn ? getComputedStyle(activeCn).visibility === 'hidden' : null,
      wordHighlights: Array.from(document.querySelectorAll('.word-highlight')).map((el) => el.id),
      highlightMode: window.__interactionRuntimeState.highlightMode,
      piniaActiveWordIdx: window.__interactionStores.transcript.activeWordIdx
    };
  });
  await page.keyboard.down('c');
  await page.waitForFunction(
    () => {
      const activeCn = document.getElementById('chunk-translation-1');
      return activeCn && getComputedStyle(activeCn).visibility === 'visible';
    },
    null,
    { timeout: 5000 }
  );
  const chunkHoldDown = await page.evaluate(() => {
    const activeCn = document.getElementById('chunk-translation-1');
    const inactiveCn = document.getElementById('chunk-translation-0');
    const activeEnglish = document.getElementById('chunk-1');
    const englishRect = activeEnglish?.getBoundingClientRect();
    const captionRect = activeCn?.parentElement.getBoundingClientRect();
    return {
      stateVisible: window.__interactionRuntimeState.chunkCnVisible,
      piniaVisible: window.__interactionStores.chunk.chunkCNVisible,
      holding: window.__interactionStores.chunk.isHoldingChunkCn,
      activeCnHidden: activeCn ? getComputedStyle(activeCn).visibility === 'hidden' : null,
      activeCnVisible: !!activeCn && getComputedStyle(activeCn).visibility === 'visible',
      inactiveCnVisible: !!inactiveCn && getComputedStyle(inactiveCn).visibility === 'visible',
      translationFollowsEnglish: activeEnglish?.closest('.chunk-en')?.nextElementSibling === activeCn?.parentElement,
      translationAligned: Math.abs(englishRect?.left - captionRect?.left) < 1
    };
  });
  assert.deepEqual(await readChunkLayout(), chunkLayoutBeforeHold, 'showing the focused translation should keep sentence positions');
  await page.keyboard.up('c');
  await page.waitForFunction(
    () => {
      const activeCn = document.getElementById('chunk-translation-1');
      return activeCn && getComputedStyle(activeCn).visibility === 'hidden';
    },
    null,
    { timeout: 5000 }
  );
  assert.deepEqual(await readChunkLayout(), chunkLayoutBeforeHold, 'hiding the focused translation should keep sentence positions');
  const chunkHoldUp = await page.evaluate(() => {
    const activeCn = document.getElementById('chunk-translation-1');
    return {
      stateVisible: window.__interactionRuntimeState.chunkCnVisible,
      piniaVisible: window.__interactionStores.chunk.chunkCNVisible,
      holding: window.__interactionStores.chunk.isHoldingChunkCn,
      activeCnHidden: activeCn ? getComputedStyle(activeCn).visibility === 'hidden' : null
    };
  });
  const hideAnnotation = page.getByRole('button', { name: '隐藏标注释义' });
  if (await hideAnnotation.isVisible()) await hideAnnotation.click();
  await page.locator('#chunk-2').hover();
  await page.keyboard.down('c');
  await page.locator('#chunk-translation-2').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#chunk-translation-1').isVisible(), false);
  assert.equal(await page.locator('#chunk-1.chunk-active').count(), 1);
  await page.keyboard.up('c');
  await page.locator('#chunk-translation-2').waitFor({ state: 'hidden' });
  // Clicking the chunk closes reading settings; reopen before changing its controls.
  await page.waitForFunction(() => !document.getElementById('reader-settings').open);
  await page.locator('#reader-settings-toggle').click();
  await page.getByRole('button', { name: '全局', exact: true }).click();
  const chunkFocusToggledGlobal = await page.evaluate(() => ({
    stateMode: window.__interactionRuntimeState.chunkCnMode,
    piniaFocus: window.__interactionStores.chunk.chunkFocusMode,
    buttonText: document.getElementById('btn-chunk-focus').textContent.trim(),
    rootFocusClass: document.getElementById('chunk-vue-container').classList.contains('cn-mode-focus')
  }));
  await page.keyboard.down('c');
  await page.locator('#chunk-translation-0').waitFor({ state: 'visible' });
  assert.deepEqual(await readChunkLayout(), chunkLayoutBeforeHold, 'showing all translations should keep sentence positions');
  await page.keyboard.up('c');
  await page.locator('#chunk-translation-0').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '聚焦', exact: true }).click();
  const chunkFocusRestored = await page.evaluate(() => ({
    stateMode: window.__interactionRuntimeState.chunkCnMode,
    piniaFocus: window.__interactionStores.chunk.chunkFocusMode,
    buttonText: document.getElementById('btn-chunk-focus').textContent.trim(),
    rootFocusClass: document.getElementById('chunk-vue-container').classList.contains('cn-mode-focus')
  }));
  await page.getByRole('button', { name: '持续', exact: true }).click();
  await page.keyboard.press('c');
  await page.locator('#chunk-translation-1').waitFor({ state: 'visible' });
  if (await hideAnnotation.isVisible()) await hideAnnotation.click();
  await page.click('#chunk-2');
  assert.equal(await page.locator('#chunk-translation-1').isVisible(), true, 'the opened translation should stay visible after selecting another sentence');
  await page.click('#chunk-1');
  await page.keyboard.press('c');
  await page.locator('#chunk-translation-1').waitFor({ state: 'hidden' });
  await page.locator('#reader-settings-toggle').click();
  await page.getByRole('button', { name: '按住', exact: true }).click();

  await page.evaluate(() => {
    window.__interactionRuntimeState.markedMap.set(2, { globalIndex: 2, word: 'Second', sourceType: 'test' });
    window.__interactionRuntimeState.vocabMatchMap.set(2, {
      data: {
        word: 'Second',
        boundary: 'Second line',
        type: 'word',
        meaning: 'second meaning',
        memoryHint: 'remember second'
      }
    });
    const span = document.getElementById('word-2');
    window.notifyAnnotationBubbleWordClick(span, { forceShow: true });
  });
  await page.waitForSelector('#annotation-bubble:not([hidden])', { timeout: 5000 });
  const annotationBubbleContext = await page.evaluate(() => {
    const bubble = document.getElementById('annotation-bubble');
    return {
      visible: !!(bubble && !bubble.hidden && bubble.classList.contains('is-visible')),
      text: bubble ? bubble.textContent : ''
    };
  });

  const chunkInteraction = await page.evaluate(() => {
    const audio = document.getElementById('audio-player');
    return {
      time: audio.currentTime,
      activeChunkIdx: window.__interactionStores.chunk.activeChunkIdx,
      activeChunks: Array.from(document.querySelectorAll('.chunk-active')).map((el) => el.id),
      notePreviewOpen: document.body.classList.contains('note-preview-open'),
      duplicateNoteSidebars: document.querySelectorAll('#note-preview-sidebar').length
    };
  });

  await page.evaluate((audioSrc) => {
    if (window.__interactionRuntimeState.isChunkMode && typeof window.toggleChunkMode === 'function') {
      window.toggleChunkMode(false);
    }
    const segments = Array.from({ length: 28 }, (_, index) => ({
      start: index * 2,
      end: index * 2 + 1.6,
      words: [
        { word: `Follow line ${index}`, start: index * 2, end: index * 2 + 1.6 }
      ]
    }));
    window.processTranscript({ segments });
    const audio = document.getElementById('audio-player');
    audio.src = audioSrc;
    audio.muted = true;
    audio.currentTime = 34.1;
    window.__interactionRuntimeState.autoFollow = true;
    window.__interactionRuntimeState.userScrollSuppress = false;
    window.__interactionRuntimeState.highlightMode = 2;
    const container = document.getElementById('main-app-area');
    if (container) container.scrollTop = 0;
    window.forceUpdateUI(34.1);
  }, makeSilentWavDataUrl(80));
  await page.waitForSelector('#segment-17.sentence-active', { timeout: 10000 });
  await page.evaluate(() => {
    const container = document.getElementById('main-app-area');
    if (container) container.scrollTop = 0;
    window.__interactionRuntimeState.userScrollSuppress = false;
    window.__interactionRuntimeState.lastActiveSegIndex = -1;
    window.forceUpdateUI(34.1);
  });
  const followPagingDesktop = await page.evaluate(() => {
    const container = document.getElementById('main-app-area');
    const active = document.querySelector('.sentence-active');
    const containerRect = container.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const activeCenter = ((activeRect.top + activeRect.bottom) / 2) - containerRect.top;
    return {
      activeId: active ? active.id : '',
      scrollTop: container.scrollTop,
      containerHeight: containerRect.height,
      activeTopDelta: activeRect.top - containerRect.top,
      activeTopRatio: (activeRect.top - containerRect.top) / containerRect.height,
      activeCenterRatio: activeCenter / containerRect.height
    };
  });

  await page.setViewportSize({ width: 1280, height: 520 });
  await page.evaluate(() => {
    const audio = document.getElementById('audio-player');
    const container = document.getElementById('main-app-area');
    if (container) container.scrollTop = 0;
    window.__interactionRuntimeState.autoFollow = true;
    window.__interactionRuntimeState.userScrollSuppress = false;
    window.__interactionRuntimeState.lastActiveSegIndex = -1;
    audio.currentTime = 36.1;
    window.forceUpdateUI(36.1);
  });
  await page.waitForSelector('#segment-18.sentence-active', { timeout: 10000 });
  const followPagingShort = await page.evaluate(() => {
    const container = document.getElementById('main-app-area');
    const active = document.querySelector('.sentence-active');
    const containerRect = container.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const activeCenter = ((activeRect.top + activeRect.bottom) / 2) - containerRect.top;
    return {
      activeId: active ? active.id : '',
      scrollTop: container.scrollTop,
      containerHeight: containerRect.height,
      activeTopDelta: activeRect.top - containerRect.top,
      activeTopRatio: (activeRect.top - containerRect.top) / containerRect.height,
      activeCenterRatio: activeCenter / containerRect.height
    };
  });
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.screenshot({ path: screenshotPath, fullPage: false });

  const report = {
    targetUrl,
    ok: consoleErrors.length === 0
      && pageErrors.length === 0
      && annotationImportUi.hasLightweightExportButton === false
      && annotationImportUi.hasLightweightImportButton === false
      && annotationImportUi.hasLightweightInput === false
      && annotationImportUi.hasGeneratedButton === false
      && annotationImportUi.hasGeneratedInput === false
      && annotationImportUi.hasPromptButton === false
      && annotationImportUi.hasPromptPanel === false
      && annotationImportUi.hasPromptStatus === false
      && annotationImportUi.hasPromptEntryUi === false
      && defaultHighlightUi.stateHighlightMode === 2
      && defaultHighlightUi.piniaHighlightMode === 2
      && defaultHighlightUi.bodySentenceClass === true
      && removedFeatureUi.deprecatedOptions === false
      && removedFeatureUi.loadChunkButton === false
      && removedFeatureUi.loadClozeButton === false
      && removedFeatureUi.hotkeyNotesInput === false
      && removedFeatureUi.hotkeyChunkNoteInput === false
      && removedFeatureUi.importChunkNotesButton === false
      && removedFeatureUi.exportChunkNotesButton === false
      && removedFeatureUi.chunkNoteContextMenu === false
      && removedFeatureUi.clozeQuizSection === false
      && normalInteraction.activeSegIdx === 1
      && normalInteraction.currentWordIndex === 2
      && normalInteraction.time >= 1.9
      && normalInteraction.wordStart === '2'
      && normalInteraction.marked === true
      && hotkeyCustomization.backwardInput === 'z'
      && hotkeyCustomization.storedBackwardKey === 'z'
      && hotkeyCustomization.legacyBackwardKey === null
      && hotkeyCustomization.audioTimeAfterCustomBackward <= 2.05
      && hotkeyWaitingUi.waiting === true
      && hotkeyWaitingUi.readOnly === true
      && hotkeyWaitingUi.role === 'button'
      && hotkeyWaitingUi.ariaBusy === 'true'
      && hotkeySingleKeyCapture.backwardInput === 'a'
      && hotkeySingleKeyCapture.storedBackwardKey === 'a'
      && hotkeySingleKeyCapture.stateBackwardKey === 'a'
      && hotkeyCapsIgnored.waiting === true
      && hotkeyCapsIgnored.storedChunkCnKey === 'c'
      && hotkeyCapsIgnored.stateChunkCnKey === 'c'
      && hotkeyImeNormalization.chunkCnInput === 'c'
      && hotkeyImeNormalization.storedChunkCnKey === 'c'
      && hotkeyImeNormalization.stateChunkCnKey === 'c'
      && hotkeyImeNormalization.inputLang === 'en'
      && hotkeyImeNormalization.autocomplete === 'off'
      && hotkeyImeNormalization.spellcheck === 'false'
      && controlsInteraction.playbackRate === 1.25
      && controlsInteraction.speed125Active === true
      && controlsInteraction.autoFollow === false
      && controlsInteraction.followButtonOn === false
      && controlsInteraction.highlightMode === 2
      && controlsInteraction.piniaHighlightMode === 2
      && controlsInteraction.activeSentence === 'segment-1'
      && chunkAutoEntry.stateIsChunkMode === true
      && chunkAutoEntry.piniaIsChunkMode === true
      && chunkAutoEntry.buttonActive === true
      && chunkDefaults.stateMode === 'focus'
      && chunkDefaults.stateHold === true
      && chunkDefaults.stateVisible === false
      && chunkDefaults.piniaFocus === true
      && chunkDefaults.piniaHold === true
      && chunkDefaults.piniaVisible === false
      && chunkDefaults.rootFocusClass === true
      && chunkDefaults.activeCnHidden === true
      && chunkDefaults.highlightMode === 2
      && chunkDefaults.piniaActiveWordIdx === -1
      && chunkDefaults.wordHighlights.length === 0
      && chunkHoldDown.stateVisible === false
      && chunkHoldDown.piniaVisible === false
      && chunkHoldDown.holding === true
      && chunkHoldDown.activeCnHidden === false
      && chunkHoldDown.activeCnVisible === true
      && chunkHoldDown.inactiveCnVisible === false
      && chunkHoldDown.translationFollowsEnglish === true
      && chunkHoldDown.translationAligned === true
      && chunkHoldUp.stateVisible === false
      && chunkHoldUp.piniaVisible === false
      && chunkHoldUp.holding === false
      && chunkHoldUp.activeCnHidden === true
      && chunkFocusToggledGlobal.stateMode === 'global'
      && chunkFocusToggledGlobal.piniaFocus === false
      && chunkFocusToggledGlobal.rootFocusClass === false
      && chunkFocusRestored.stateMode === 'focus'
      && chunkFocusRestored.piniaFocus === true
      && chunkFocusRestored.rootFocusClass === true
      && annotationBubbleContext.visible === true
      && annotationBubbleContext.text.includes('second meaning')
      && chunkInteraction.activeChunkIdx === 1
      && chunkInteraction.activeChunks.includes('chunk-1')
      && chunkInteraction.time >= 1.9
      && chunkInteraction.notePreviewOpen === false
      && chunkInteraction.duplicateNoteSidebars === 0
      && followPagingDesktop.activeId === 'segment-17'
      && followPagingDesktop.scrollTop > 0
      && followPagingDesktop.activeTopRatio >= 0
      && followPagingDesktop.activeTopRatio < 0.22
      && followPagingDesktop.activeCenterRatio < 0.35
      && followPagingShort.activeId === 'segment-18'
      && followPagingShort.scrollTop > 0
      && followPagingShort.activeTopRatio >= 0
      && followPagingShort.activeTopRatio < 0.24
      && followPagingShort.activeCenterRatio < 0.38,
    consoleErrors,
    pageErrors,
    annotationImportUi,
    defaultHighlightUi,
    removedFeatureUi,
    normalInteraction,
    hotkeyWaitingUi,
    hotkeySingleKeyCapture,
    hotkeyCustomization,
    hotkeyCapsIgnored,
    hotkeyImeNormalization,
    controlsInteraction,
    chunkAutoEntry,
    chunkDefaults,
    chunkHoldDown,
    chunkHoldUp,
    chunkFocusToggledGlobal,
    chunkFocusRestored,
    annotationBubbleContext,
    chunkInteraction,
    followPagingDesktop,
    followPagingShort,
    screenshotPath
  };

  await fs.promises.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  await browser.close();

  if (!report.ok) {
    console.error(`read-web interaction check failed. Report: ${reportPath}`);
    process.exitCode = 1;
    return;
  }

  console.log(`read-web interaction check passed. Report: ${reportPath}`);
}

main().catch(async (error) => {
  const fallback = {
    targetUrl,
    ok: false,
    fatalError: {
      name: error.name,
      message: error.message,
      stack: error.stack || ''
    }
  };
  await ensureArtifactsDir();
  await fs.promises.writeFile(reportPath, `${JSON.stringify(fallback, null, 2)}\n`, 'utf8');
  console.error(`read-web interaction check crashed. Report: ${reportPath}`);
  process.exit(1);
});
