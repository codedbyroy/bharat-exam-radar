import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseHTML } from 'linkedom'

describe('LazyErrorBoundary', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('shows a recoverable retry/reload state when a lazy screen fails to load, then recovers on retry', async () => {
    const { window, document } = parseHTML('<html><body><main></main></body></html>')
    Object.defineProperty(document, 'oninput', { value: null, configurable: true })
    vi.stubGlobal('window', window)
    vi.stubGlobal('document', document)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.resetModules()
    const { createElement: h, act: domAct } = await import('react')
    const { createRoot: createDomRoot } = await import('react-dom/client')
    const { default: LazyErrorBoundary } = await import('./LazyErrorBoundary')

    let shouldThrow = true
    const Flaky = () => {
      if (shouldThrow) throw new Error('Failed to fetch dynamically imported module')
      return h('p', null, 'screen-loaded')
    }

    const container = document.querySelector('main')!
    const root = createDomRoot(container)
    const onRetry = vi.fn()
    try {
      domAct(() => root.render(h(LazyErrorBoundary, { label: 'Roadmaps', onRetry }, h(Flaky))))

      const text = container.textContent || ''
      expect(text).toContain('Couldn’t load Roadmaps')
      expect(text).toContain('Retry')
      expect(text).toContain('Reload page')

      // Retry recovers once the chunk can be downloaded again.
      shouldThrow = false
      domAct(() => {
        (container.querySelector('button') as HTMLButtonElement).click()
      })
      expect(onRetry).toHaveBeenCalled()
      expect(container.textContent).toContain('screen-loaded')
      expect(container.textContent).not.toContain('Couldn’t load')
    } finally {
      domAct(() => root.unmount())
      vi.unstubAllGlobals()
    }
  })
})
