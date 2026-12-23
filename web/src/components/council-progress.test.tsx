import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { CouncilDetail, CouncilOutputRow, LiveStep } from '@/lib/types'
import { ProgressPanel, clock, progressModel } from './CouncilProgress'

const out = (stage: string, persona_id: string, status: string, extra: Partial<CouncilOutputRow> = {}): CouncilOutputRow =>
  ({ id: 1, stage, persona_id, status, prompt_tokens: 0, completion_tokens: 0, cost_usd: 0, from_cache: false, attempts: 1, ...extra }) as CouncilOutputRow
const step = (stage: string, persona_id: string, x: Partial<LiveStep>): LiveStep =>
  ({ stage, persona_id, phase: 'thinking', reasoning_chars: 0, content_chars: 0, attempt: 1, elapsed_ms: 0, idle_ms: 0, ...x })
const detail = (outputs: CouncilOutputRow[], live?: CouncilDetail['live'], persona_ids = ['freud', 'jung', 'adler']): CouncilDetail =>
  ({ session: { id: 's', kind: 'single', persona_ids, subject_ids: [1], status: 'running' }, outputs, spent_usd: 0, running: !!live, live }) as unknown as CouncilDetail
const names = new Map([['freud', 'Freud'], ['jung', 'Jung'], ['adler', 'Adler']])

describe('progressModel', () => {
  it('biten adımları sayar, mercek başına gerçek durumu gösterir, yüzde uydurmaz', () => {
    const d = detail(
      [out('persona', 'freud', 'done'), out('persona', 'jung', 'running'), out('persona', 'adler', 'running')],
      { elapsed_ms: 65_000, steps: [
        step('persona', 'jung', { phase: 'thinking', reasoning_chars: 12345, elapsed_ms: 60_000 }),
        step('persona', 'adler', { phase: 'thinking', reasoning_chars: 0, elapsed_ms: 50_000 }),
      ] },
    )
    const v = progressModel(d, names, 2000)
    expect(v.total).toBe(6) // 3 mercek + moderatör + sentez + doğrulama
    expect(v.finished).toBe(1)
    expect([v.lensDone, v.lensTotal]).toEqual([1, 3])
    expect(v.elapsedMs).toBe(67_000)
    const jung = v.steps.find((x) => x.key === 'persona|jung')!
    expect(jung.state).toBe('thinking')
    expect(jung.detail).toContain('12.345 karakter düşünce geldi')
    expect(jung.elapsedMs).toBe(62_000)
    expect(v.steps.find((x) => x.key === 'persona|adler')!.detail).toContain('sessiz bekleme normal')
    expect(v.steps.find((x) => x.key === 'synthesis|')!.state).toBe('pending')
    expect(v.eta).toBeUndefined()
    const html = renderToStaticMarkup(<ProgressPanel view={v} />)
    expect(html).toContain('1/6 adım bitti')
    expect(html).toContain('Mercekler 1/3')
    expect(html).toContain('Geçen süre 1:07')
    expect(html).not.toMatch(/%\d/)
  })

  it('hata, bütçe atlaması, yeniden deneme ve uzun sessizliği açıkça yazar', () => {
    const d = detail(
      [out('persona', 'freud', 'failed', { error: 'sağlayıcı yanıt vermeyi bıraktı' }), out('persona', 'jung', 'skipped'), out('persona', 'adler', 'running')],
      { elapsed_ms: 1000, steps: [step('persona', 'adler', { phase: 'writing', content_chars: 900, attempt: 2, idle_ms: 45_000 })] },
    )
    const v = progressModel(d, names)
    expect(v.finished).toBe(2)
    expect(v.steps[0].detail).toBe('hata · sağlayıcı yanıt vermeyi bıraktı')
    expect(v.steps[1].detail).toBe('atlandı (bütçe)')
    expect(v.steps[2].detail).toBe('yazıyor · 900 karakter · son veri 45 sn önce · 2. çağrı')
  })

  it('tahmini süreyi yalnızca sunucu verirse ve "tahmin" diye etiketleyerek gösterir', () => {
    const live = { elapsed_ms: 60_000, steps: [], eta: { median_ms: 300_000, samples: 4 } }
    let v = progressModel(detail([], live), names)
    expect(v.eta).toBe('Tahmini kalan: ~4 dk (tahmin · son 4 benzer oturumun ortancası 5 dk)')
    v = progressModel(detail([], { ...live, elapsed_ms: 400_000 }), names)
    expect(v.eta).toContain('Tahminden uzun sürüyor (tahmin')
  })

  it('tek mercekte moderatör adımı yoktur; derin modda dönem özetleri adım sayılır', () => {
    const v = progressModel(detail([out('digest', 'p1', 'done'), out('digest', 'p2', 'running')], undefined, ['freud']), names)
    expect(v.steps.map((x) => x.key)).toEqual(['digest|p1', 'digest|p2', 'persona|freud', 'synthesis|', 'verify|'])
    expect(v.steps[1].detail).toBe('başlıyor') // canlı veri henüz yok
    expect(v.elapsedMs).toBeUndefined()
  })

  it('saat biçimi', () => {
    expect(clock(0)).toBe('0:00')
    expect(clock(65_400)).toBe('1:05')
    expect(clock(3_725_000)).toBe('1:02:05')
    expect(clock(-5)).toBe('0:00')
  })
})
