import { afterEach, describe, expect, it, vi } from 'vitest'
import { ABORTED, ApiError, api } from './api'

afterEach(() => vi.unstubAllGlobals())

describe('sendChat iptali', () => {
  it('Durdur isteği keser ve ayırt edilebilir bir hata verir', async () => {
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => new Promise((_ok, fail) => {
      init.signal?.addEventListener('abort', () => fail(new DOMException('aborted', 'AbortError')))
    }))
    const ctrl = new AbortController()
    const p = api.sendChat('s1', 'merhaba', ctrl.signal)
    ctrl.abort()
    const err = await p.catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(ABORTED)
  })
  it('sunucuya ulaşılamazsa iptal sayılmaz', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('failed')))
    const err = await api.sendChat('s1', 'merhaba').catch((e) => e)
    expect(err.status).toBe(0)
  })
  it('istekte süre sınırı yoktur: sinyal yalnızca kullanıcının denetleyicisidir', async () => {
    let seen: AbortSignal | null | undefined
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => { seen = init.signal; return Promise.resolve(new Response('{"messages":[]}', { status: 200 })) })
    const ctrl = new AbortController()
    await api.sendChat('s1', 'merhaba', ctrl.signal)
    expect(seen).toBe(ctrl.signal)
  })
})
