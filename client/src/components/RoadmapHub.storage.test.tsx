import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseHTML } from 'linkedom'

describe('RoadmapHub checklist draft', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('keeps unsaved in-memory checks when storage writes fail', async () => {
    const { window, document } = parseHTML('<html><body><main></main></body></html>')
    Object.defineProperty(document, 'oninput', { value: null, configurable: true })
    vi.stubGlobal('window', window)
    vi.stubGlobal('document', document)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

    // Storage is blocked: getItem still returns a stale persisted checklist, but
    // every write throws — simulating a quota/permission failure mid-session.
    const persisted = new Map([['bharat-exam-radar:prep-roadmap:v1', JSON.stringify(['legacy-item'])]])
    const storageStub = {
      getItem: (key: string) => persisted.get(key) ?? null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
      removeItem: () => {
        persisted.clear()
      },
      clear: () => {
        persisted.clear()
      },
    }
    Object.defineProperty(window, 'localStorage', { value: storageStub, configurable: true })
    vi.stubGlobal('localStorage', storageStub)

    vi.resetModules()
    const { createElement: h, act: domAct } = await import('react')
    const { createRoot: createDomRoot } = await import('react-dom/client')
    const { default: RoadmapHub } = await import('./RoadmapHub')

    const container = document.querySelector('main')!
    const root = createDomRoot(container)
    try {
      domAct(() => root.render(h(RoadmapHub, { onViewNotices: () => {} })))

      const checkboxes = Array.from(container.querySelectorAll('input[type="checkbox"]')) as HTMLInputElement[]
      expect(checkboxes.length).toBeGreaterThan(1)

      // Toggle two different items while storage writes fail.
      domAct(() => {
        checkboxes[0].checked = true
        checkboxes[0].dispatchEvent(new window.Event('click', { bubbles: true }))
      })
      expect(container.textContent).toContain('Storage warning')

      domAct(() => {
        checkboxes[1].checked = true
        checkboxes[1].dispatchEvent(new window.Event('click', { bubbles: true }))
      })

      // Both in-memory checks survive: the draft is not rebuilt from the stale
      // persisted checklist on every toggle.
      expect(checkboxes[0].checked).toBe(true)
      expect(checkboxes[1].checked).toBe(true)
      expect(container.textContent).toContain('Storage warning')
    } finally {
      domAct(() => root.unmount())
      vi.unstubAllGlobals()
    }
  })
})
