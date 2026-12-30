import { useState } from 'react'
import { Printer, ExternalLink } from 'lucide-react'
import { api } from '@/lib/api'
import { useAsync } from '@/lib/data'
import { dateTime, month, num, dateShort, duration } from '@/lib/fmt'
import type { ChatMeta, CouncilDetail, SynthesisOutput, Profile } from '@/lib/types'
import { Timeline } from '@/pages/PersonPage'
import { Insights } from './Insights'
import { Bars, Split } from './charts'
import { EvidenceProvider, Cites } from './Evidence'
import { Button, Spinner, ErrorNote } from './ui'

export function synthesis(d: CouncilDetail) {
  return d.outputs.find((x) => x.stage === 'synthesis' && x.status === 'done')?.output as SynthesisOutput | undefined
}
function Saved({ id, evidence }: { id: string; evidence: boolean }) {
  const { data: d, error } = useAsync(() => api.council(id), [id])
  if (error) return <ErrorNote>Bu rapor artık açılamıyor.</ErrorNote>
  if (!d) return <Spinner />
  const s = synthesis(d)
  const items = d.session.pack?.items ?? []
  return (
    <EvidenceProvider items={items}>
      <h3>Konsey · {dateTime(d.session.created_at)}</h3>
      {evidence ? (
        <>
          <p>Kaynak kesitlerini açmak için kanıt numarasına tıkla.</p>
          {!items.length && 'Kanıt yok.'}
          {items.map((x) => (
            <p key={x.id}>
              <Cites ids={[x.id]} /> {x.title} · {x.why}
            </p>
          ))}
        </>
      ) : s ? (
        <>
          <p>{s.summary}</p>
          {s.sections?.map((x, i) => (
            <details key={i}>
              <summary>{x.title}</summary>
              {x.text}
              <Cites ids={x.evidence} />
            </details>
          ))}
          {s.convergences?.map((x, i) => (
            <p key={i}>
              <b>Uzlaşı · </b>
              {x.text}
              <Cites ids={x.evidence} />
            </p>
          ))}
          {s.divergences?.map((x, i) => (
            <p key={i}>
              <b>Ayrışma · </b>
              {x.text}
              <Cites ids={x.evidence} />
            </p>
          ))}
        </>
      ) : (
        <p>Kayıtlı sentez bulunamadı.</p>
      )}
    </EvidenceProvider>
  )
}

function Periods({ p }: { p: Profile }) {
  const rows = p.monthly ?? []
  const [range, set] = useState([
    rows.at(-2)?.month ?? '',
    rows.at(-2)?.month ?? '',
    rows.at(-1)?.month ?? '',
    rows.at(-1)?.month ?? '',
  ])
  if (rows.length < 2) return <p>Karşılaştırma için iki farklı ayda veri gerekiyor.</p>
  const sum = (i: number) => rows.filter((x) => x.month >= range[i]! && x.month <= range[i + 1]!).reduce((n, x) => n + x.count, 0)
  return (
    <>
      <p>Tüm sohbetlerde gönderilen mesajlar · yalnızca verisi olan aylar</p>
      {['İlk dönem', 'İkinci dönem'].map((label, i) => (
        <div key={i} className="flex items-center gap-2 flex-wrap">
          <b>{label}</b>
          {[2 * i, 2 * i + 1].map((j) => (
            <select
              key={j}
              aria-label={label + (j % 2 ? ' bitiş' : ' başlangıç')}
              value={range[j]}
              onChange={(e) => set(range.map((v, k) => (j === k ? e.target.value : v)))}
            >
              {rows.map((x) => (
                <option key={x.month} value={x.month}>
                  {month(x.month)}
                </option>
              ))}
            </select>
          ))}
        </div>
      ))}
      {range[0]! > range[1]! || range[2]! > range[3]! ? (
        <ErrorNote>Başlangıç bitişten sonra olamaz.</ErrorNote>
      ) : (
        <>
          <Split label="İlk dönem / İkinci dönem" leftName="İlk" rightName="İkinci" left={sum(0)} right={sum(2)} />
          <p>Fark · {num(sum(2) - sum(0))} mesaj</p>
        </>
      )}
    </>
  )
}
function Metrics({ id, widget }: { id: number; widget: string }) {
  const { data: p, error } = useAsync(() => api.profile(id), [id])
  if (error) return <ErrorNote>Kişi verileri okunamadı.</ErrorNote>
  if (!p) return <Spinner />
  const weeks = (p.expressions.weeks ?? []).slice(-12)
  return (
    <>
      <h3>
        {p.subject} · {num(p.messages)} mesaj
      </h3>
      {widget === 'timeline' ? (
        <Timeline id={id} />
      ) : widget === 'karsilastir' ? (
        <Periods p={p} />
      ) : (
        <>
          <p>
            {dateShort(p.first)} – {dateShort(p.last)} · {p.active_days} aktif gün{' '}
            {p.latency.n > 0 && ' · Medyan yanıt ' + duration(p.latency.median)}
          </p>
          {weeks.length > 0 && (
            <>
              <b>Haftalık mesajlar · son {weeks.length} aktif hafta</b>
              <Bars values={weeks.map((x) => x.count)} labels={weeks.map((x) => x.key)} />
            </>
          )}
          {widget === 'istatistik' ? (
            <Insights p={p} />
          ) : (
            <details>
              <summary>Detaylandır</summary>
              <Insights p={p} />
            </details>
          )}
        </>
      )}
    </>
  )
}

export function ChatData({ meta: m, ask }: { meta: ChatMeta; ask: () => void }) {
  const report = m.widget === 'konsey' || m.widget === 'kanit'
  return (
    <section className="chat-data space-y-3">
      {report && m.report ? (
        <Saved id={m.report} evidence={m.widget === 'kanit'} />
      ) : m.person ? (
        <Metrics widget={m.widget!} id={m.person} />
      ) : null}
      <div className="flex gap-2 items-center flex-wrap text-accent">
        <a href={report ? '#/konsey/' + m.report : '#/kisi/' + m.person} className="flex items-center gap-1">
          <ExternalLink size={14} />
          Kaynağı gör
        </a>
        <Button size="sm" onClick={ask}>
          Takip sorusu
        </Button>
        <Button
          size="sm"
          onClick={(e) => {
            const el = e.currentTarget.closest('section')!
            el.classList.add('printing')
            window.addEventListener('afterprint', () => el.classList.remove('printing'), { once: true })
            window.print()
          }}
        >
          <Printer size={14} />
          PDF
        </Button>
      </div>
    </section>
  )
}
