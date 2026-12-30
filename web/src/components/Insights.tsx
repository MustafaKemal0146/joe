import { useState } from 'react'
import { Activity, Clock3, MessagesSquare, ChartNoAxesCombined } from 'lucide-react'
import { api } from '@/lib/api'
import { useAsync } from '@/lib/data'
import { dateShort, duration, month, num, pct } from '@/lib/fmt'
import type { Profile, Count } from '@/lib/types'
import { Heatmap, Split } from './charts'
import { Card, Spinner, ErrorNote } from './ui'

export function LiveInsights({ id, masked }: { id: number; masked: boolean }) {
  const profile = useAsync(() => api.profile(id), [id])
  if (profile.error) return <ErrorNote>Güncel kişi verileri okunamadı.</ErrorNote>
  return profile.data ? <Insights p={profile.data} masked={masked} /> : <Spinner />
}

function Terms({ title, items }: { title: string; items: Count[] | null }) {
  return (
    <div>
      <h4 className="mb-2 font-semibold">{title}</h4>
      <div className="flex flex-wrap gap-1">
        {items?.length
          ? items.slice(0, 10).map((x) => (
              <span className="bg-raised px-2 py-1 rounded-lg" key={x.key}>
                {x.key} <b className="text-accent">{num(x.count)}</b>
              </span>
            ))
          : 'Eşleşme yok'}
      </div>
    </div>
  )
}

export function Insights({ p, masked = false }: { p: Profile; masked?: boolean }) {
  const [index, setIndex] = useState(0)
  const partners = p.partners ?? []
  const d = partners[index] ?? partners[0]
  const [all, setAll] = useState(false)
  const rows = p.expressions.months ?? []
  const names = { leftName: masked ? 'Kişi' : p.subject, rightName: masked ? 'Diğer kişi' : (d?.name ?? '') }
  if (!p.messages) return <p>Bu kişi için mesaj bulunamadı.</p>
  return (
    <div className="space-y-4 text-sm my-4">
      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="p-4 space-y-4">
          <h3>
            <MessagesSquare />
            İletişim dengesi
          </h3>
          {d ? (
            <>
              {partners.length > 1 && (
                <select
                  aria-label="Bire bir sohbet"
                  className="max-w-full bg-raised rounded-lg p-2"
                  value={index}
                  onChange={(e) => setIndex(Number(e.target.value))}
                >
                  {partners.map((x, i) => (
                    <option key={i} value={i}>
                      {masked ? 'Sohbet ' + (i + 1) : x.name + ' · ' + x.platform} · {num(x.total)} mesaj
                    </option>
                  ))}
                </select>
              )}
              <div className="flex justify-between gap-2">
                <b className="text-accent">{names.leftName}</b>
                <b className="text-ig">{names.rightName}</b>
              </div>
              <Split label="Mesaj" left={d.messages.subject} right={d.messages.partner} {...names} />
              <Split label="Sohbet başlatma" left={d.starts.subject} right={d.starts.partner} {...names} />
              <h3>
                <Clock3 />
                Yanıt süresi
              </h3>
              {d.latency.subject.n && d.latency.partner.n ? (
                <Split
                  label="Medyan"
                  left={d.latency.subject.median}
                  right={d.latency.partner.median}
                  {...names}
                  format={(v) => (v === 0 ? '0 sn' : duration(v))}
                />
              ) : (
                <p>Karşılaştırma için iki taraftan da yanıt gerekli.</p>
              )}
              <p className="text-muted text-xs">
                {d.latency.subject.n} ve {d.latency.partner.n} yanıt · {dateShort(d.first)} – {dateShort(d.last)}
              </p>
            </>
          ) : (
            <p>Bire bir sohbet yok.</p>
          )}
        </Card>
        <Card className="p-4 space-y-4">
          <h3>
            <Activity />
            Etkinlik ısı haritası
          </h3>
          <p className="text-muted">Tüm sohbetlerde gönderilen {num(p.messages)} mesaj · gün ve saat</p>
          <Heatmap heat={p.heat} />
        </Card>
      </div>
      <Card className="p-4 space-y-3">
        <h3>
          <ChartNoAxesCombined />
          Duygusal ifade eğilimi
        </h3>
        <p className="text-muted">
          Tüm sohbetlerde, ayın metinlerinde <b className="text-accent">yakınlık</b> ve <b className="text-warn">çatışma</b>{' '}
          ifadelerine rastlanma oranı. Sözlük tahminidir. Bir mesaj iki gruba da girebilir. İroni ve bağlam değerlendirilmez.
        </p>
        {!rows.length && <p>Metin yok.</p>}
        {(all ? rows : rows.slice(-12)).map((r) => (
          <div key={r.month} className="grid grid-cols-[7rem_1fr] items-center gap-2 text-xs">
            <span>
              {month(r.month)}
              <br />
              {num(r.total)} metin
            </span>
            <div>
              {[r.warm, r.conflict].map((v, i) => (
                <div key={i} className="flex items-center gap-2" aria-label={(i ? 'Çatışma' : 'Yakınlık') + ' ' + v}>
                  <div className="bg-raised flex-1 rounded">
                    <div
                      className={i ? 'bg-warn h-1.5 rounded' : 'bg-accent h-1.5 rounded'}
                      style={{ width: (v / r.total) * 100 + '%' }}
                    />
                  </div>
                  <span className="w-24 text-right tabular-nums">
                    {v} · {pct(v / r.total, 1)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
        {rows.length > 12 && (
          <button className="text-accent" onClick={() => setAll(!all)}>
            {all ? 'Son 12 aktif ay' : 'Tüm ayları göster'}
          </button>
        )}
      </Card>
      {!masked && (
        <Card className="grid gap-5 lg:grid-cols-3 p-4">
          <Terms title="Sık sözcükler" items={p.language.top_words} />
          <Terms title="Olası hitaplar · ilk sözcük, sözlük eşleşmesi" items={p.expressions.addresses} />
          <Terms title="Emojiler" items={p.language.top_emoji} />
        </Card>
      )}
    </div>
  )
}
