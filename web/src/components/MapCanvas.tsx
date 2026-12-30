import { useState, useId, useRef, useEffect } from 'react'
import {
  ArrowUpRight,
  ChartNoAxesColumn,
  Clock3,
  Expand,
  MessageCircle,
  MessagesSquare,
  Minimize2,
  Network,
  UserRound,
  UsersRound,
} from 'lucide-react'
import { GraphView } from './Graph'
import { api } from '@/lib/api'
import { useAsync } from '@/lib/data'
import { num, month, dateShort, duration, platformName } from '@/lib/fmt'
import type { Graph, GraphNode, Partner } from '@/lib/types'
import './map.css'

type Props = { graph: Graph; selected: string | null; onSelect: (id: string | null) => void; personal?: boolean }

export function MapCanvas({ graph, selected, onSelect, personal }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [expanded, expand] = useState(false)
  useEffect(() => {
    const onChange = () => expand(document.fullscreenElement === ref.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  const pair = graph.nodes.length === 2 && graph.edges.length === 1
  const [a, b] = [...graph.nodes].sort((a, b) => Number(b.is_owner) - Number(a.is_owner))
  const x = a?.person_id,
    y = b?.person_id
  const comparison = useAsync(() => (pair && x && y ? api.compare(x, y) : Promise.resolve(null)), [pair, x, y])
  const d = !comparison.loading && !comparison.error ? comparison.data?.direct : null
  const grad = useId()
  const edge = graph.edges[0]
  const total = edge && Object.values(edge.breakdown).reduce((sum, n) => sum + n, 0)
  return (
    <div className="map-module">
      <div
        ref={ref}
        className={'map-field ' + (pair ? 'duet' : '')}
        onDoubleClick={(e) => {
          if (e.target === e.currentTarget) onSelect(null)
        }}
      >
        <div className="map-tools">
          <span>
            <UsersRound size={15} />
            {num(graph.nodes.length)} kişi
          </span>
          <span>
            <Network size={15} />
            {num(graph.edges.length)} bağlantı
          </span>
          {document.fullscreenEnabled && (
            <button
              aria-label={expanded ? 'Tam ekrandan çık' : 'Tam ekran'}
              title="Tam ekran"
              onClick={() => {
                if (document.fullscreenElement) void document.exitFullscreen()
                else void ref.current?.requestFullscreen()
              }}
            >
              {expanded ? <Minimize2 size={17} /> : <Expand size={17} />}
            </button>
          )}
        </div>
        {pair && a && b ? (
          <div className="duet-stage" onClick={() => onSelect(null)}>
            <svg aria-hidden="true" viewBox="0 0 1000 260" preserveAspectRatio="none">
              <defs>
                <linearGradient id={grad} gradientUnits="userSpaceOnUse" x1="230" x2="770">
                  <stop stopColor="#4f9eff" />
                  <stop offset="1" stopColor="#ac82ff" />
                </linearGradient>
              </defs>
              {[-1, 1].map((k) => (
                <path
                  key={k}
                  d={`M230 130 C430 ${130 + k * 122} 570 ${130 + k * 122} 770 130`}
                  fill="none"
                  stroke={`url(#${grad})`}
                  opacity=".42"
                  strokeDasharray="5 7"
                  strokeWidth="1.4"
                />
              ))}
              <path d="M230 130 H770" stroke={`url(#${grad})`} strokeWidth="3" />
            </svg>
            {[a, b].map((n, i) => (
              <button
                key={n.id}
                className={'orb-node ' + (i ? 'violet' : 'blue')}
                aria-pressed={selected === n.id}
                onClick={(ev) => {
                  ev.stopPropagation()
                  if (personal && n.is_owner && n.person_id) {
                    window.location.hash = '/kisi/' + n.person_id
                    return
                  }
                  onSelect(selected === n.id ? null : n.id)
                }}
              >
                <span className="orb-face">
                  <UserRound strokeWidth={1.7} />
                </span>
                <span className="orb-name" title={n.label}>
                  {n.label}
                </span>
              </button>
            ))}
            <div className="duet-count">
              <MessagesSquare size={17} />
              <b>{num(d?.total ?? total ?? 0)}</b>
              <small>{d ? 'mesaj' : 'etkileşim'}</small>
            </div>
          </div>
        ) : (
          <div className="network-stage">
            <GraphView graph={graph} selected={selected} onSelect={onSelect} />
          </div>
        )}
        <div className="map-note">
          {d ? (
            <>
              {platformName(d.platform)} · {dateShort(d.first)} – {dateShort(d.last)}
            </>
          ) : pair ? (
            'Haritada sayılan etkileşimler'
          ) : (
            'Çizgi kalınlığı etkileşim gücünü gösterir.'
          )}
        </div>
      </div>
      {d && a && b ? (
        <DirectPanel key={d.conv_id} d={d} a={a} b={b} />
      ) : (
        <div className="map-help">
          {personal ? 'Çevredeki bir kişiyi seçerek bağlarını incele.' : 'Kişi ayrıntıları için haritadaki bir ismi seç.'}
        </div>
      )}
    </div>
  )
}

function DirectPanel({ d, a, b }: { d: Partner; a: GraphNode; b: GraphNode }) {
  const rows = (d.monthly ?? []).slice(-12)
  const peak = Math.max(1, ...rows.map((r) => r.subject + r.partner))
  const [active, setActive] = useState<number | null>(null)
  const r = rows[active ?? rows.length - 1]
  const format = (v: number) => (v === 0 ? '0 sn' : duration(v))
  return (
    <div className="direct-panel">
      <div className="direct-title">
        <h3>
          <ChartNoAxesColumn size={18} />
          İletişim dengesi
        </h3>
        <a href={`#/karsilastir?a=${a.person_id}&b=${b.person_id}`}>
          Karşılaştır <ArrowUpRight size={15} />
        </a>
      </div>
      <p>
        En çok mesaj içeren bire bir sohbet · <a href={'#/sohbet/' + d.conv_id}>Sohbeti aç</a>
      </p>
      <div className="duet-legend">
        <span>{a.label}</span>
        <span>{b.label}</span>
      </div>
      <div className="duet-charts">
        <div className="pair-metrics">
          {[
            { icon: MessageCircle, label: 'Mesaj', v: d.messages },
            { icon: MessagesSquare, label: 'Sohbet başlatma', v: d.starts },
            {
              icon: Clock3,
              label: 'Medyan yanıt',
              v: { subject: d.latency.subject.median, partner: d.latency.partner.median },
              time: true,
            },
          ].map(({ icon: Icon, label, v, time }) => {
            const left = v.subject,
              right = v.partner
            const missing = time && (!d.latency.subject.n || !d.latency.partner.n)
            return (
              <div key={label}>
                <div className="metric-caption">
                  <b>{time ? (d.latency.subject.n ? format(left) : '—') : num(left)}</b>
                  <span>
                    <Icon size={14} />
                    {label}
                  </span>
                  <b>{time ? (d.latency.partner.n ? format(right) : '—') : num(right)}</b>
                </div>
                <div className="metric-track">
                  {!missing && left + right > 0 && (
                    <>
                      <i style={{ width: (left / (left + right)) * 100 + '%' }} />
                      <i style={{ width: (right / (left + right)) * 100 + '%' }} />
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
        {r && (
          <div className="pair-trend">
            <div>Son {rows.length} aktif ay · Mesajlar</div>
            {rows.length <= 3 ? (
              <div className="short-trend">
                {rows.map((v) => (
                  <div key={v.month}>
                    <div className="month-readout">
                      {month(v.month)} <b>{num(v.subject)}</b>
                      <b>{num(v.partner)}</b>
                    </div>
                    <div className="metric-track">
                      <i style={{ width: (100 * v.subject) / peak + '%' }} />
                      <i style={{ width: (100 * v.partner) / peak + '%' }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div className="month-bars" onMouseLeave={() => setActive(null)}>
                  {rows.map((v, i) => (
                    <button
                      key={v.month}
                      aria-label={month(v.month) + ' · ' + num(v.subject + v.partner) + ' mesaj'}
                      aria-pressed={v === r}
                      onFocus={() => setActive(i)}
                      onClick={() => setActive(i)}
                      onMouseEnter={() => setActive(i)}
                    >
                      <i style={{ height: (100 * v.partner) / peak + '%' }} />
                      <i style={{ height: (100 * v.subject) / peak + '%' }} />
                    </button>
                  ))}
                </div>
                <div className="month-readout" aria-live="polite">
                  {month(r.month)} <b>{num(r.subject)}</b>
                  <b>{num(r.partner)}</b>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function MapSummary({
  graph,
  choose,
  kinds,
}: {
  graph: Graph
  choose: (id: string) => void
  kinds: Record<string, string>
}) {
  const incoming =
    graph.nodes.length === 2 &&
    graph.nodes.filter((n) => n.is_owner).length === 1 &&
    graph.edges.length === 1 &&
    graph.edges.every((e) => e.in + e.out === Object.values(e.breakdown).reduce((sum, v) => sum + v, 0))
  const counts = new Map<string, number>()
  for (const e of graph.edges) for (const [k, v] of Object.entries(e.breakdown)) counts.set(k, (counts.get(k) ?? 0) + v)
  const rows = [...counts].sort((a, b) => b[1] - a[1])
  return (
    <div className="map-summary">
      <h3>
        <UsersRound size={17} />
        Haritadaki kişiler
      </h3>
      <div className="map-directory">
        {graph.nodes.map((n, i) => (
          <button
            key={n.id}
            className={n.is_owner || (!i && !graph.nodes.some((v) => v.is_owner)) ? 'blue' : 'violet'}
            onClick={() => choose(n.id)}
          >
            <span>
              <UserRound size={19} />
            </span>
            <div>
              <b>{n.label}</b>
              <small>{n.is_owner ? 'Hesap sahibi' : n.person_id ? 'Kişi dosyası' : 'Hesap'}</small>
            </div>
            <ArrowUpRight size={16} />
          </button>
        ))}
      </div>
      <h3>
        <Network size={17} />
        Haritadaki etkileşimler
      </h3>
      {rows.map(([k, v]) => (
        <div key={k} className="map-kind">
          <span>{k === 'dm' && incoming ? 'Gelen mesaj' : (kinds[k] ?? k)}</span>
          <b>{num(v)}</b>
        </div>
      ))}
      {incoming && counts.has('dm') && (
        <p>Bu sayı hesap sahibine gelen mesajları gösterir. Sohbet toplamına gönderilenler de dahildir.</p>
      )}
    </div>
  )
}
