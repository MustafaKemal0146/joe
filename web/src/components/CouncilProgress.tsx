import { Clock } from 'lucide-react'
import { useEffect, useState } from 'react'
import { cn } from '@/lib/cn'
import { duration, num } from '@/lib/fmt'
import type { CouncilDetail, CouncilOutputRow, LiveStep } from '@/lib/types'

/** Bir adımın gösterilen durumu. */
export type StepState = 'pending' | 'connecting' | 'thinking' | 'writing' | 'done' | 'failed' | 'skipped'

export interface StepView {
  key: string; stage: string; label: string; state: StepState
  detail: string; elapsedMs?: number
}

export interface ProgressView {
  steps: StepView[]
  finished: number; total: number
  lensDone: number; lensTotal: number
  elapsedMs?: number
  eta?: string
}

const STAGE_LABEL: Record<string, string> = { digest: 'Dönem özeti', moderator: 'Moderatör', synthesis: 'Sentez', verify: 'Kanıt doğrulaması', answer: 'Yanıt' }

/** Süreyi dakika:saniye olarak yazar (canlı sayaç için). */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  const mm = h ? String(m).padStart(2, '0') : String(m)
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`
}

function liveDetail(l: LiveStep): string {
  const retry = l.attempt > 1 ? ` · ${l.attempt}. çağrı` : ''
  const quiet = l.idle_ms >= 20_000 ? ` · son veri ${duration(l.idle_ms / 1000)} önce` : ''
  switch (l.phase) {
    case 'connecting': return `bağlanıyor${retry}`
    case 'thinking': return (l.reasoning_chars > 0 ? `düşünüyor · ${num(l.reasoning_chars)} karakter düşünce geldi${quiet}` : 'düşünüyor · model düşüncesini akıtmıyor, sessiz bekleme normal') + retry
    case 'writing': return `yazıyor · ${num(l.content_chars)} karakter${quiet}${retry}`
  }
}

function stepFrom(key: string, stage: string, label: string, out: CouncilOutputRow | undefined, live: LiveStep | undefined, skew: number): StepView {
  const st = out?.status
  if (st === 'done') return { key, stage, label, state: 'done', detail: out?.from_cache ? 'bitti · önbellekten' : 'bitti' }
  if (st === 'failed') return { key, stage, label, state: 'failed', detail: out?.error ? `hata · ${out.error}` : 'hata' }
  if (st === 'skipped') return { key, stage, label, state: 'skipped', detail: 'atlandı (bütçe)' }
  if (st === 'running' && live) return { key, stage, label, state: live.phase, detail: liveDetail(live), elapsedMs: live.elapsed_ms + skew }
  if (st === 'running') return { key, stage, label, state: 'connecting', detail: 'başlıyor' }
  return { key, stage, label, state: 'pending', detail: 'bekliyor' }
}

/**
 * Oturumun gerçek ilerlemesini çıkarır: biten adım sayısı, mercek başına canlı durum ve geçen süre.
 * Yüzde uydurmaz; tahmini süre yalnızca sunucu geçmiş oturumlardan hesapladıysa ve "tahmin" etiketiyle gelir.
 * skew, son okumadan bu yana geçen yerel süredir (sayaçlar her saniye ilerlesin diye).
 */
export function progressModel(d: CouncilDetail, names: Map<string, string>, skew = 0): ProgressView {
  const { session: s, outputs } = d
  const live = new Map((d.live?.steps ?? []).map((l) => [`${l.stage}|${l.persona_id}`, l]))
  const find = (stage: string, pid = '') => outputs.find((o) => o.stage === stage && o.persona_id === pid)
  const steps: StepView[] = []
  if (s.kind === 'ask') {
    const pid = s.persona_ids.length === 1 ? s.persona_ids[0] : ''
    steps.push(stepFrom('answer|' + pid, 'answer', STAGE_LABEL.answer, find('answer', pid), live.get('answer|' + pid), skew))
  } else {
    for (const o of outputs.filter((o) => o.stage === 'digest')) {
      steps.push(stepFrom('digest|' + o.persona_id, 'digest', `${STAGE_LABEL.digest} ${o.persona_id.replace(/^p/, '')}`, o, live.get('digest|' + o.persona_id), skew))
    }
    for (const pid of s.persona_ids) steps.push(stepFrom('persona|' + pid, 'persona', names.get(pid) ?? pid, find('persona', pid), live.get('persona|' + pid), skew))
    if (s.persona_ids.length >= 2) steps.push(stepFrom('moderator|', 'moderator', STAGE_LABEL.moderator, find('moderator'), live.get('moderator|'), skew))
    steps.push(stepFrom('synthesis|', 'synthesis', STAGE_LABEL.synthesis, find('synthesis'), live.get('synthesis|'), skew))
    steps.push(stepFrom('verify|', 'verify', STAGE_LABEL.verify, find('verify'), live.get('verify|'), skew))
  }
  const ended = (x: StepView) => x.state === 'done' || x.state === 'failed' || x.state === 'skipped'
  const lenses = steps.filter((x) => x.stage === 'persona')
  const view: ProgressView = {
    steps, finished: steps.filter(ended).length, total: steps.length,
    lensDone: lenses.filter(ended).length, lensTotal: lenses.length,
  }
  if (d.live) {
    const el = d.live.elapsed_ms + skew
    view.elapsedMs = el
    const e = d.live.eta
    if (e && e.samples > 0) {
      const base = `son ${e.samples} benzer oturumun ortancası ${duration(e.median_ms / 1000)}`
      view.eta = el < e.median_ms ? `Tahmini kalan: ~${duration((e.median_ms - el) / 1000)} (tahmin · ${base})` : `Tahminden uzun sürüyor (tahmin · ${base}); büyük veri ya da uzun düşünme olabilir`
    }
  }
  return view
}

const DOT: Record<StepState, string> = {
  pending: 'bg-line', connecting: 'bg-accent/50 animate-pulse', thinking: 'bg-accent/70 animate-pulse', writing: 'bg-accent animate-pulse',
  done: 'bg-ok', failed: 'bg-bad', skipped: 'bg-warn',
}

/** Çalışan oturumun ilerleme paneli. Sunucu her 1,5 sn okunur; aradaki saniyeler yerel saatle sayılır. */
export function CouncilProgress({ detail, names, fetchedAt }: { detail: CouncilDetail; names: Map<string, string>; fetchedAt: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return <ProgressPanel view={progressModel(detail, names, Math.max(0, now - fetchedAt))} />
}

export function ProgressPanel({ view: v }: { view: ProgressView }) {
  const lensLine = v.lensTotal ? `Mercekler ${v.lensDone}/${v.lensTotal}` : ''
  return (
    <section aria-label="İlerleme" className="mb-5 rounded-2xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        <b className="text-fg">{v.finished}/{v.total} adım bitti</b>
        {lensLine && <span className="text-muted">{lensLine}</span>}
        {v.elapsedMs !== undefined && <span className="ml-auto flex items-center gap-1 tabular-nums text-muted"><Clock className="size-3.5" />Geçen süre {clock(v.elapsedMs)}</span>}
      </div>
      <div className="mt-2.5 flex gap-1" role="list" aria-label="Adımlar">
        {v.steps.map((x) => <div key={x.key} role="listitem" title={`${x.label}: ${x.detail}`} className={cn('h-2 flex-1 rounded-full', DOT[x.state])} />)}
      </div>
      {v.eta && <p className="mt-2 text-[12px] text-faint">{v.eta}</p>}
      <ul className="mt-3 space-y-1.5 text-[12.5px]">
        {v.steps.map((x) => (
          <li key={x.key} className="flex items-baseline gap-2">
            <span className={cn('size-2 shrink-0 translate-y-[-1px] rounded-full', DOT[x.state])} />
            <span className="w-36 shrink-0 truncate font-medium text-fg">{x.label}</span>
            <span className="min-w-0 flex-1 truncate text-muted">{x.detail}</span>
            {x.elapsedMs !== undefined && <span className="shrink-0 tabular-nums text-faint">{clock(x.elapsedMs)}</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}
