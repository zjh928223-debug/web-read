function widestFragment(element) {
  let widest = null
  for (const rect of element.getClientRects()) {
    if (rect.width > 0 && (!widest || rect.width >= widest.width)) widest = rect
  }
  return widest
}

function layoutTranslations(paragraphs) {
  const sentences = []
  for (const paragraph of paragraphs) {
    for (const sentence of paragraph.querySelectorAll('.chunk-sentence')) {
      const captions = []
      for (const caption of sentence.querySelectorAll('.chunk-translation')) {
        const english = caption.previousElementSibling?.firstElementChild
        const fragment = english && widestFragment(english)
        if (fragment) captions.push({ caption, english, width: fragment.width })
      }
      if (captions.length) sentences.push({ sentence, captions })
    }
  }

  // Measure invisible captions too, so showing Chinese never changes the layout.
  for (const { captions } of sentences) {
    for (const { caption, width } of captions) caption.style.width = `${width}px`
  }
  const heights = sentences.map(({ captions }) => Math.ceil(Math.max(
    ...captions.map(({ caption }) => caption.getBoundingClientRect().height)
  )))
  sentences.forEach(({ sentence }, index) => {
    sentence.style.setProperty('--chunk-translation-height', `${heights[index]}px`)
  })

  const placements = []
  for (const { sentence, captions } of sentences) {
    const origin = sentence.getBoundingClientRect()
    for (const { caption, english } of captions) {
      const fragment = widestFragment(english)
      if (fragment) placements.push({
        caption, left: fragment.left - origin.left, top: fragment.bottom - origin.top + 1
      })
    }
  }
  for (const { caption, left, top } of placements) {
    caption.style.left = `${left}px`
    caption.style.top = `${top}px`
    caption.dataset.positioned = ''
  }
}

export function createChunkTranslationLayout(root) {
  const nearby = new Set()
  let frame = null
  function schedule() {
    if (frame !== null) return
    frame = requestAnimationFrame(() => {
      frame = null
      if (root.clientWidth > 1) layoutTranslations(nearby)
    })
  }

  const visibility = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) nearby.add(target)
      else nearby.delete(target)
    }
    schedule()
  }, { root: root.closest('#main-app-area'), rootMargin: '400px 0px' })
  const size = new ResizeObserver(schedule)
  size.observe(root)
  const fonts = root.ownerDocument.fonts
  fonts?.addEventListener('loadingdone', schedule)

  function refresh() {
    nearby.clear()
    visibility.disconnect()
    for (const paragraph of root.children) visibility.observe(paragraph)
  }

  refresh()
  return {
    refresh,
    dispose() {
      visibility.disconnect()
      size.disconnect()
      fonts?.removeEventListener('loadingdone', schedule)
      if (frame !== null) cancelAnimationFrame(frame)
    }
  }
}
