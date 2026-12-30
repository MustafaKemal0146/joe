import { useConfirm } from '@/components/Confirm'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import { ChatData, synthesis } from '@/components/ChatData'
import { commands, localWidget, modes, read, write } from '@/lib/chat'
import {
  Activity,
  AtSign,
  Brain,
  ChartColumn,
  ChevronDown,
  Copy,
  EyeOff,
  History,
  Maximize2,
  Minimize2,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  ArrowUp,
  Check,
  Loader2,
  MessageSquarePlus,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import Onboarding from '@/components/Onboarding'
import { Button, Card, Spinner } from '@/components/ui'
import { api } from '@/lib/api'
import { cn } from '@/lib/cn'
import { useAsync, useData } from '@/lib/data'
import { dateTime, dateShort, usd } from '@/lib/fmt'
import { go, href } from '@/lib/router'
import type { ChatPreview, ChatRequest, ChatAction, ChatDetail, ChatMessage } from '@/lib/types'

function group(iso: string) {
  const today = new Date(),
    yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  const d = new Date(iso).toDateString()
  return d === today.toDateString() ? 'Bugün' : d === yesterday.toDateString() ? 'Dün' : 'Önceki günler'
}

export default function JoePage({ id }: { id?: string }) {
  const [version, refresh] = useState(0)
  const list = useAsync(() => api.chats(), [id, version])
  const [history, showHistory] = useState(false)
  const [focus, setFocus] = useState(false)
  const [query, search] = useState('')
  const [filter, filterPerson] = useState(0)
  const { people } = useData()
  const rows = (list.data ?? []).filter(
    (c) =>
      (!filter || c.person_id === filter || read<number>('person' + c.id, 0) === filter) &&
      c.title.toLocaleLowerCase('tr').includes(query.toLocaleLowerCase('tr')),
  )
  const { toast, sources, loaded } = useData()
  const confirm = useConfirm()
  const creating = useRef(false)
  // Hiç veri yokken sihirbaz kendiliğinden açılır; sonradan düğmeyle yeniden açılır. Sohbete dosya bırakmak da açar.
  const [wizard, setWizard] = useState(false)
  const auto = useRef(false)
  useEffect(() => {
    const check = () => {
      if (window.location.hash.includes('sihirbaz=1')) {
        setDropped([])
        setWizard(true)
      }
    }
    check()
    window.addEventListener('hashchange', check)
    return () => window.removeEventListener('hashchange', check)
  }, [])
  useEffect(() => {
    if (loaded && !auto.current) {
      auto.current = true
      if (sources.length === 0) setWizard(true)
    }
  }, [loaded, sources.length])
  const [dropped, setDropped] = useState<File[]>([])

  async function create(person = 0) {
    if (creating.current) return // StrictMode çift çalıştırmasında ikinci sohbet açılmasın
    creating.current = true
    try {
      const c = await api.createChat('', person)
      showHistory(false)
      go(`/joe/${c.id}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Açılamadı', 'bad')
    } finally {
      creating.current = false
    }
  }
  // /joe → en son sohbet ya da yenisi
  useEffect(() => {
    if (id || !list.data) return
    if (list.data.length > 0) go(`/joe/${list.data[0]!.id}`)
    else void create()
  }, [id, list.data]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!id) return list.error ? <p>{list.error}</p> : <Spinner />
  return (
    <div
      className={cn('joe-room', focus && 'focused', history && !focus && 'with-history')}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault()
          setDropped([...e.dataTransfer.files])
          setWizard(true)
        }
      }}
    >
      {history && !focus && (
        <aside className="chat-history space-y-2">
          <div className="flex items-center justify-between">
            <b>Sohbet geçmişi</b>
            <button aria-label="Geçmişi kapat" onClick={() => showHistory(false)}>
              <X size={17} />
            </button>
          </div>
          <label className="flex items-center gap-2 bg-raised rounded-xl p-2">
            <Search size={15} />
            <input className="min-w-0 w-full" placeholder="Başlık ara" value={query} onChange={(e) => search(e.target.value)} />
          </label>
          <select
            aria-label="Kişiye göre filtrele"
            className="w-full"
            value={filter}
            onChange={(e) => filterPerson(+e.target.value)}
          >
            <option value="0">Tüm sohbetler</option>
            {people.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <Button className="w-full" onClick={() => void create(filter)}>
            <MessageSquarePlus className="size-4" /> Yeni sohbet
          </Button>
          <Button
            className="w-full"
            onClick={() => {
              setDropped([])
              setWizard(true)
            }}
          >
            <Wand2 className="size-4" /> Kurulum sihirbazı
          </Button>
          <ul className="space-y-1">
            {rows.length === 0 && <li>Kayıt bulunamadı.</li>}
            {rows.map((c, i) => (
              <li key={c.id}>
                {(!i || group(rows[i - 1]!.updated_at) !== group(c.updated_at)) && (
                  <h4 className="pt-4 pb-2 text-xs text-muted">{group(c.updated_at)}</h4>
                )}

                <div className="group flex items-center">
                  <a
                    onClick={() => showHistory(false)}
                    href={href(`/joe/${c.id}`)}
                    className={cn(
                      'min-w-0 flex-1 rounded-xl px-3 py-2 text-[13px]',
                      c.id === id ? 'bg-raised font-medium' : 'text-muted hover:bg-raised',
                    )}
                  >
                    <div className="truncate">{c.title}</div>
                    <div className="text-[11.5px] text-faint">
                      {dateShort(c.updated_at)} · {usd(c.spent_usd)}
                    </div>
                  </a>
                  <button
                    aria-label="Başlığı düzenle"
                    className="p-1 text-muted"
                    onClick={async () => {
                      const title = window.prompt('Sohbet başlığı', c.title)?.trim()
                      if (!title) return
                      try {
                        await api.renameChat(c.id, title)
                        refresh((x) => x + 1)
                      } catch {
                        toast('Başlık değişmedi', 'bad')
                      }
                    }}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    aria-label="Sohbeti sil"
                    className="p-1.5 text-faint hover:text-bad"
                    onClick={async () => {
                      if (
                        !(await confirm({
                          title: 'Bu sohbet silinsin mi?',
                          message: 'Sohbetin tüm mesajları silinir.',
                          confirmLabel: 'Sohbeti sil',
                        }))
                      )
                        return
                      try {
                        await api.deleteChat(c.id)
                        for (const k of ['draft', 'stars', 'cap', 'person']) localStorage.removeItem(k + c.id)
                        const remaining = (list.data ?? []).filter((x) => x.id !== c.id)
                        list.setData(remaining)
                        if (c.id === id) {
                          if (remaining.length) go('/joe/' + remaining[0]!.id)
                          else await create()
                        }
                      } catch (e) {
                        toast(e instanceof Error ? e.message : 'Silinemedi', 'bad')
                      }
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </aside>
      )}
      <div className="chat-main">
        <div className="room-controls no-print">
          <button
            title="Sohbet geçmişi"
            aria-label="Sohbet geçmişi"
            onClick={() => {
              setFocus(false)
              showHistory(!history || focus)
            }}
          >
            <History size={17} /> <span>Geçmiş</span>
          </button>
          <button title="Yeni sohbet" aria-label="Yeni sohbet" onClick={() => void create()}>
            <Plus size={17} />
            <span>Yeni sohbet</span>
          </button>
          <button title="Kurulum sihirbazı" aria-label="Kurulum sihirbazı" onClick={() => setWizard(true)}>
            <Wand2 size={16} />
          </button>
          <button className="ml-auto" aria-label="Odak modu" aria-pressed={focus} onClick={() => setFocus(!focus)}>
            {focus ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
        {wizard && (
          <Onboarding
            key={dropped.map((f) => f.name + f.size).join('|')}
            initialFiles={dropped}
            onClose={() => {
              setWizard(false)
              setDropped([])
            }}
          />
        )}
        <Conversation
          id={id}
          key={id}
          title={rows.find((c) => c.id === id)?.title}
          onTitle={() => refresh((x) => x + 1)}
          onCreate={create}
        />
      </div>
    </div>
  )
}

type Plan = { body: ChatRequest; plan: ChatPreview }
export function Conversation({
  id,
  onTitle,
  title,
  onCreate,
}: {
  id: string
  onTitle: () => void
  title?: string
  onCreate?: (person: number) => void
}) {
  const { toast, reload, people, sources } = useData()
  const [detail, setDetail] = useState<ChatDetail | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [text, setText] = useState(() => read('draft' + id, '') as string)
  const [mode, setMode] = useState('Normal')
  const [pid, select] = useState<number>(() => read('person' + id, 0))
  const [rid, report] = useState('')
  const [panel, show] = useState('')
  const [model, setModel] = useState('')
  const [mask, setMask] = useState(true)
  const [past, setPast] = useState(true)
  const [cap, limit] = useState<number>(() => read('cap' + id, -1))
  const [preview, review] = useState<Plan | null>(null)
  const [stars, star] = useState<number[]>(() => read('stars' + id, []))
  const [only, filter] = useState(false)
  const [temp, privateMode] = useState(false)
  const [ephemeral, change] = useState<ChatMessage[]>([])
  const [memory, remember] = useState('')
  const [file, attach] = useState<{ name: string; summary: string; content: string; excerpt: string } | null>(null)
  const [selection, setSelection] = useState('')
  const [memVersion, update] = useState(0)
  const [edit, setEdit] = useState('')
  const [editing, setEditing] = useState(-1)
  const [section, choose] = useState(0)
  const end = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  const settings = useAsync(() => api.settings(), [])
  const reports = useAsync(() => api.councils(), [])
  const person = pid || (!temp && detail?.session.person_id) || 0
  const selected = people.find((p) => p.id === person)
  const notesKey = 'joe-memory:' + person
  const notes = useAsync(() => Promise.resolve(read<string[]>(notesKey, [])), [notesKey, memVersion])
  const list = (reports.data ?? []).filter((c) => c.kind !== 'ask' && (!person || c.subject_ids.includes(person)))
  const saved = useAsync(() => (rid ? api.council(rid) : Promise.resolve(null)), [rid])
  const synthesisData = saved.data?.session.id === rid ? synthesis(saved.data) : undefined
  const sections = synthesisData?.sections ?? []
  const load = useCallback(async () => {
    try {
      setDetail(await api.chat(id))
      setError('')
    } catch {
      setError('Sohbet okunamadı.')
    }
  }, [id])
  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    if (!temp) write('draft' + id, text)
  }, [text, id, temp])
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [detail?.messages.length, ephemeral.length, busy, temp])
  useEffect(() => {
    if (!busy || temp) return
    const t = setInterval(load, 1400)
    return () => clearInterval(t)
  }, [busy, temp, load])
  const config = settings.data
  const current = model || config?.chat_model || config?.active_model || ''
  const max = detail?.cap_usd ?? 0
  const budget = cap < 0 ? max : Math.min(max, cap)
  const local = temp || mode === 'Yerel'
  const msgs = temp ? ephemeral : (detail?.messages ?? [])
  const name = (i: number) => people.find((p) => p.id === i)?.name ?? 'Kişi'
  function pick(i: number) {
    select(i)
    report('')
    choose(0)
    remember('')
    setEditing(-1)
    setEdit('')
    if (!temp) write('person' + id, i)
    show('')
    input.current?.focus()
  }
  function switchTemp() {
    if (busy) return
    if (!temp && text.trim() === '/gizli') write('draft' + id, '')
    setText(temp ? read('draft' + id, '') : '')
    change([])
    privateMode(!temp)
    setMode('Normal')
    attach(null)
    setSelection('')
    remember('')
    report('')
    show('')
    filter(false)
    select(temp ? read('person' + id, 0) : 0)
  }
  function saveNotes(values: string[]) {
    if (!write(notesKey, values)) {
      toast('Hafıza kaydedilemedi', 'bad')
      return
    }
    remember('')
    update((i) => i + 1)
    setEditing(-1)
    setEdit('')
  }
  function draft(v: string) {
    setText(v)
    show('')
    input.current?.focus()
  }
  function selectReport(v: string) {
    report(v)
    choose(0)
    show('')
    input.current?.focus()
  }
  async function act(a: ChatAction, ok: boolean) {
    try {
      setDetail(ok ? await api.confirmAction(id, a.id) : await api.rejectAction(id, a.id))
      if (ok) await reload()
    } catch {
      toast('İşlem başarısız', 'bad')
      await load()
    }
  }
  async function send(approved?: Plan) {
    if (busy || !text.trim()) return
    const v = text.trim()
    const cmd = v.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i').replace(/^\//, '')
    if (cmd === 'gizli') {
      switchTemp()
      return
    }
    if (cmd === 'hafiza') {
      setText('')
      show('memory')
      return
    }
    if (v.startsWith('/') && !commands.includes(cmd) && !localWidget(v, true)) {
      show('commands')
      return
    }
    const widget = localWidget(v, local)
    const needsPerson = ['ozet', 'istatistik', 'timeline', 'karsilastir'].includes(widget)
    const needsReport = ['konsey', 'kanit'].includes(widget)
    if (needsPerson && !selected) {
      show('context')
      toast('Önce bir kişi seç.')
      return
    }
    if (needsReport && !rid) {
      show('context')
      toast('Kayıtlı bir rapor seç.')
      return
    }
    if (!local && !widget && ['Konsey', 'Kanıt'].includes(mode) && !rid) {
      show('context')
      toast('Bu mod için kayıtlı bir rapor seç.')
      return
    }
    if (!widget && rid && !synthesisData && !local) {
      toast('Rapor yüklenemedi veya sentezi yok.', 'bad')
      return
    }
    setBusy(true)
    show('')
    try {
      if (temp) {
        let result = 'Yerel görünüm · Güncel kayıtlar'
        if (!widget) {
          result =
            cmd === 'kisiler'
              ? people.map((p) => p.name).join(', ') || 'Kişi yok.'
              : cmd === 'kaynaklar'
                ? sources.map((s) => s.label).join(', ') || 'Kaynak yok.'
                : cmd === 'harcama'
                  ? 'Toplam harcama ' + usd((await api.ledger()).total_usd)
                  : 'Geçici sohbet yalnızca yerel komutları destekler. / ile listeyi açabilirsin.'
        }
        const base = { created_at: new Date().toISOString(), session_id: '', cost_usd: 0 }
        change((a) => [
          ...a,
          { ...base, id: a.length, role: 'user', content: v },
          { ...base, id: a.length + 1, role: 'assistant', content: result, meta: { local: true, widget, person, report: rid } },
        ])
        setText('')
        return
      }
      let request = approved?.body
      if (!request) {
        const context: string[] = []
        if (!widget && !local) {
          if (mode !== 'Normal')
            context.push(
              'Yanıt biçimi: ' +
                mode +
                '. ' +
                ({
                  'Psikolojik yorum': 'Kayıtlı bulgulardaki alternatif açıklamaları tanı koymadan açıkla.',
                  'İlişki analizi': 'İletişim dengesi ve belirsizlikleri açıkla.',
                  'Veri analisti': 'Metrikleri tabloyla açıkla.',
                  Kanıt: 'Yalnızca verilen kanıt numaralarını kullan. Dayanak yoksa belirt.',
                  Konsey: 'Seçilen kayıtlı değerlendirmeyi özetle. Yeni analiz başlatma.',
                }[mode] ?? ''),
            )
          if (selected) {
            const p = await api.profile(person)
            context.push(
              'Seçili kişi #' +
                person +
                ' · ' +
                p.messages +
                ' mesaj · ' +
                p.active_days +
                ' aktif gün · medyan yanıt (sn): ' +
                (p.latency.n ? p.latency.median : 'bilinmiyor') +
                ' · bire bir sohbetler (en fazla 5): ' +
                JSON.stringify(
                  p.partners?.slice(0, 5).map((d) => ({ mesaj: d.messages, baslatma: d.starts, medyan: d.latency })),
                ),
            )
          }
          if (rid && synthesisData) {
            const sec = sections[section]
            context.push(
              'Kayıtlı rapor: ' +
                (sec
                  ? sec.title + '\n' + sec.text + '\nKanıt kimlikleri: ' + (sec.evidence ?? []).join(', ')
                  : (synthesisData.summary ?? '')
                ).slice(0, 4000),
            )
          }
          if (memory) context.push('Onaylanmış not: ' + memory)
          if (file) context.push(file.summary + (file.excerpt ? '\nKullanıcının seçtiği kesit: ' + file.excerpt : ''))
        }
        const body: ChatRequest = {
          text: v.startsWith('/') && !widget ? cmd : v,
          widget,
          person,
          report: rid,
          local: local || !!widget || v.startsWith('/'),
          mask: mask || !!file?.excerpt,
          context: context.join('\n'),
          model: current,
          cap: budget,
          no_history: !past,
        }
        const plan = await api.previewChat(id, body)
        request = { ...body, revision: plan.revision, provider: plan.provider, model: plan.estimate.model || current }
        if (!plan.local) {
          review({ body: request, plan })
          return
        }
        request.local = true
      }
      review(null)
      const answer = await api.sendChat(id, request)
      if (answer.error) toast(answer.error, 'bad')
      else {
        setText('')
        setSelection('')
        attach(null)
        remember('')
      }
      await load()
      onTitle()
      filter(false)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'İstek başarısız', 'bad')
    } finally {
      setBusy(false)
    }
  }
  if (!detail) return error ? <Card className="p-4">{error}</Card> : <Spinner />
  const actions = new Map(detail.actions.map((a) => [a.id, a]))
  const models = Array.from(
    new Set(
      [current, config?.active_model, config?.chat_model, ...(config?.models[config.active_provider] ?? [])].filter(
        Boolean,
      ) as string[],
    ),
  )
  const toggle = (s: string) => show(panel === s ? '' : s)
  const suggestions = [
    { icon: Users, title: 'İletişim dengesi', hint: 'Kim daha çok sohbet başlatıyor?', value: '/istatistik' },
    {
      icon: Brain,
      title: 'Konsey raporum',
      hint: list.length ? 'Kayıtlı görüşleri ve kanıtları aç' : 'Kayıtlı raporlara göz at',
      value: '/konsey',
    },
    { icon: ChartColumn, title: 'Dönemleri karşılaştır', hint: 'Mesaj sayılarındaki değişimi gör', value: '/karsilastir' },
    { icon: Activity, title: 'Zaman çizelgesi', hint: 'Önemli anlara geri dön', value: '/timeline' },
  ]
  return (
    <div className={cn('joe-talk', !onCreate && 'compact')}>
      <div className="talk-title no-print">
        <b className="truncate">{temp ? 'Geçici sohbet' : title || detail.session.title}</b>
        {!temp && (
          <button title="Favoriler" aria-pressed={only} onClick={() => filter(!only)}>
            <Star size={15} fill={only ? 'currentColor' : 'none'} />
            {stars.length || ''}
          </button>
        )}
        <button onClick={() => toggle('options')}>
          <ShieldCheck size={14} />
          {temp ? 'Kayıt yok' : usd(detail.session.spent_usd) + ' / ' + usd(budget)}
        </button>
      </div>
      <div className="talk-scroll">
        {!msgs.length && !only ? (
          <div className="welcome">
            <div className="joe-orb">
              <Sparkles size={27} />
            </div>
            <h2>{temp ? 'Geçici sohbet' : selected ? selected.name + ' hakkında konuşalım' : 'Merhaba, ben Joe.'}</h2>
            <p>{temp ? 'Yalnızca yerel komutlar. Çıkınca bu mesajlar silinir.' : 'Bugün neyi anlamak istiyorsun?'}</p>
            <div className="prompts">
              {suggestions.map((x) => (
                <button
                  key={x.value}
                  onClick={() => {
                    draft(x.value)
                    if (x.value === '/konsey' ? !rid : !person) show('context')
                  }}
                >
                  <x.icon size={19} />
                  <span>
                    <strong>{x.title}</strong>
                    <small>{x.hint}</small>
                  </span>
                </button>
              ))}
            </div>
            {people.length > 0 && (
              <div className="who">
                {people.slice(0, 4).map((p) => (
                  <button key={p.id} aria-pressed={p.id === person} onClick={() => pick(p.id)}>
                    @ {p.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="transcript">
            {only && !stars.length && <p>Mesajın altındaki yıldızla favorilere ekle.</p>}
            {msgs.map((m, i) =>
              only && !stars.includes(m.id) ? null : (
                <div className="turn" key={m.id}>
                  <Bubble m={m} actions={actions} onAct={act} />
                  {m.meta?.widget && (
                    <ChatData
                      meta={m.meta}
                      ask={() => {
                        if (m.meta?.person) pick(m.meta.person)
                        if (!temp) setMode(m.meta?.report ? 'Konsey' : 'Veri analisti')
                        if (m.meta?.report) selectReport(m.meta.report)
                        draft('Bu bulguları nasıl yorumlamalıyım?')
                      }}
                    />
                  )}
                  {(m.role === 'user' || m.role === 'assistant') && (
                    <div className={cn('msg-actions no-print', m.role === 'user' && 'justify-end')}>
                      {m.meta?.local && <span className="text-ok">Yerel · Ücretsiz</span>}
                      <button
                        aria-label="Kopyala"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(m.content)
                            toast('Kopyalandı')
                          } catch {
                            toast('Kopyalanamadı', 'bad')
                          }
                        }}
                      >
                        <Copy size={14} />
                      </button>
                      <button
                        aria-label={m.role === 'user' ? 'Düzenle' : 'Yeniden sor'}
                        onClick={() =>
                          draft(
                            m.role === 'user'
                              ? m.content
                              : (msgs
                                  .slice(0, i)
                                  .reverse()
                                  .find((x) => x.role === 'user')?.content ?? ''),
                          )
                        }
                      >
                        {m.role === 'user' ? <Pencil size={14} /> : <RotateCcw size={14} />}
                      </button>
                      {!temp && (
                        <>
                          <button
                            aria-label="Favori"
                            aria-pressed={stars.includes(m.id)}
                            onClick={() => {
                              const next = stars.includes(m.id) ? stars.filter((n) => n !== m.id) : [...stars, m.id]
                              if (write('stars' + id, next)) star(next)
                            }}
                          >
                            <Star size={14} fill={stars.includes(m.id) ? 'currentColor' : 'none'} />
                          </button>
                          <button
                            aria-label="Hafızaya ekle"
                            onClick={() => {
                              setEdit(m.content.slice(0, 800))
                              setEditing(-1)
                              show('memory')
                            }}
                          >
                            <Brain size={14} />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ),
            )}
            {busy && (
              <p className="flex items-center gap-2">
                <Loader2 size={16} className="spin" />
                {status(msgs)}
              </p>
            )}
            <div ref={end} />
          </div>
        )}
      </div>
      <div className="composer no-print">
        {panel && (
          <div className="chat-pop">
            <div className="flex justify-between items-center">
              <b>
                {
                  {
                    context: 'Kişi veya rapor seç',
                    memory: 'Hafıza · ' + (selected?.name ?? 'Genel'),
                    commands: 'Hızlı komutlar',
                    options: 'Gönderim ve gizlilik',
                    file: 'Dosya · yerel önizleme',
                  }[panel]
                }
              </b>
              <button aria-label="Paneli kapat" onClick={() => show('')}>
                <X size={16} />
              </button>
            </div>
            {panel === 'file' && file && (
              <>
                <p>
                  {file.summary} Varsayılan olarak yalnızca sayılar eklenir. İstersen metinde en fazla 800 karakter seçip ekle.
                  Seçilen kesit maskelenerek gönderim öncesinde gösterilir.
                </p>
                <textarea
                  aria-label="Dosya içeriği"
                  className="min-h-32"
                  readOnly
                  value={file.content}
                  onSelect={(e) => {
                    const el = e.currentTarget
                    const n = el.selectionEnd - el.selectionStart
                    if (n > 800) {
                      setSelection('')
                      toast('En çok 800 karakter seç.', 'bad')
                      return
                    }
                    if (n) setSelection(el.value.slice(el.selectionStart, el.selectionEnd))
                  }}
                />
                <div className="flex flex-wrap">
                  <Button
                    size="sm"
                    disabled={!selection.trim()}
                    onClick={() => {
                      attach({ ...file, excerpt: selection })
                      setSelection('')
                      show('')
                    }}
                  >
                    Seçimi ekle ({selection.length})
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      attach({ ...file, excerpt: '' })
                      setSelection('')
                      show('')
                    }}
                  >
                    Yalnızca sayılar
                  </Button>
                </div>
              </>
            )}
            {panel === 'context' && (
              <>
                {people.map((p) => (
                  <div className="flex gap-2 items-center" key={p.id}>
                    <button className="flex-1" onClick={() => pick(p.id)}>
                      @ {p.name}
                    </button>
                    {onCreate && !temp && <button onClick={() => onCreate(p.id)}>Yeni kişi sohbeti</button>}
                  </div>
                ))}
                {!people.length && <a href="#/kaynaklar">Kaynak ekle →</a>}
                {person > 0 && !detail.session.person_id && <button onClick={() => pick(0)}>Kişi seçimini kaldır</button>}
                <b>Kayıtlı Konsey raporları</b>
                {list.map((c) => (
                  <button key={c.id} onClick={() => selectReport(c.id)}>
                    {c.subject_ids.map(name).join(' × ')} · {dateTime(c.created_at)}
                  </button>
                ))}
                {!list.length && <a href="#/konsey">Kayıt bulunamadı · Konsey’e git →</a>}
              </>
            )}
            {panel === 'commands' && (
              <div className="grid grid-cols-2 gap-1">
                {commands.map((c) => (
                  <button
                    key={c}
                    onClick={() => {
                      if (c === 'gizli') switchTemp()
                      else if (c === 'hafiza') {
                        setText('')
                        show('memory')
                      } else draft('/' + c)
                    }}
                  >
                    /{c}
                  </button>
                ))}
              </div>
            )}
            {panel === 'memory' &&
              (temp ? (
                <p>Geçici sohbette hafıza kapalı.</p>
              ) : (
                <>
                  <p>Bu tarayıcıda şifrelenmeden saklanır. Yalnızca “Kullan” ile seçtiğin not önizlemeye girer.</p>
                  {notes.data?.map((n, i) => (
                    <div key={i} className="rounded-lg p-2 bg-raised">
                      <p>{n}</p>
                      <div className="flex">
                        <button
                          onClick={() => {
                            remember(n)
                            show('')
                          }}
                        >
                          Kullan
                        </button>
                        <button
                          onClick={() => {
                            setEditing(i)
                            setEdit(n)
                          }}
                        >
                          Düzenle
                        </button>
                        <button onClick={() => saveNotes(notes.data!.filter((_, j) => j !== i))}>Sil</button>
                      </div>
                    </div>
                  ))}
                  <textarea
                    aria-label="Hafıza notu"
                    maxLength={800}
                    value={edit}
                    onChange={(e) => setEdit(e.target.value)}
                    placeholder="Hatırlanacak bilgiyi yaz…"
                  />
                  <Button
                    size="sm"
                    disabled={!edit.trim()}
                    onClick={() =>
                      saveNotes(
                        editing < 0
                          ? [...(notes.data ?? []), edit.trim()]
                          : (notes.data ?? []).map((n, i) => (editing === i ? edit.trim() : n)),
                      )
                    }
                  >
                    Onayla ve kaydet
                  </Button>
                </>
              ))}
            {panel === 'options' && (
              <>
                {!temp && (
                  <>
                    <label>
                      Bu sohbetin tavanı · USD (en fazla {max}){' '}
                      <input
                        type="number"
                        min="0"
                        max={max}
                        step="0.01"
                        value={budget}
                        onChange={(e) => {
                          const n = Math.min(max, Math.max(0, +e.target.value))
                          limit(n)
                          write('cap' + id, n)
                        }}
                      />
                    </label>
                    <label>
                      <input type="checkbox" checked={mask} onChange={() => setMask(!mask)} /> İletişim bilgilerini maskele ve
                      araçları kapat
                    </label>
                    <label>
                      <input type="checkbox" checked={past} onChange={() => setPast(!past)} /> Son 12 uygun mesajı bağlama ekle
                    </label>
                    <button onClick={() => show('memory')}>
                      <Brain size={15} /> Hafızayı yönet
                    </button>
                  </>
                )}
                <button onClick={switchTemp}>
                  <EyeOff size={15} />
                  {temp ? 'Geçici mesajları sil ve dön' : 'Geçici sohbet başlat'}
                </button>
              </>
            )}
          </div>
        )}
        <div className="chips">
          {selected && <button onClick={() => toggle('context')}>@ {selected.name}</button>}
          {rid && (
            <>
              <button onClick={() => selectReport('')}>Konsey · {saved.data && dateTime(saved.data.session.created_at)} ×</button>
              {sections.length > 0 && (
                <select aria-label="Rapor bölümü" value={section} onChange={(e) => choose(+e.target.value)}>
                  {sections.map((s, i) => (
                    <option key={i} value={i}>
                      {s.title}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}
          {memory && <button onClick={() => remember('')}>Hafıza ×</button>}
          {file && (
            <>
              <button onClick={() => toggle('file')}>
                {file.name} · {file.excerpt ? 'Kesit' : 'Özet'}
              </button>
              <button
                aria-label="Eki kaldır"
                onClick={() => {
                  attach(null)
                  setSelection('')
                  show('')
                }}
              >
                ×
              </button>
            </>
          )}
        </div>
        <textarea
          ref={input}
          value={text}
          onChange={(e) => {
            const v = e.target.value
            setText(v)
            if (/(^|\s)@$/.test(v)) {
              setText(v.slice(0, -1))
              show('context')
            } else if (v === '/') show('commands')
            else if (panel === 'commands') show('')
          }}
          rows={1}
          maxLength={4000}
          placeholder="Joe’ya yaz…   @ kişi veya rapor   / komut"
          aria-label="Mesaj"
          disabled={busy}
          onKeyDown={(e) => {
            if (e.key === 'Escape') show('')
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }}
        />
        <div className="compose-tools">
          <button aria-label="Kişi veya rapor" onClick={() => toggle('context')}>
            <AtSign size={18} />
          </button>
          <button aria-label="Komutlar" onClick={() => toggle('commands')}>
            /
          </button>
          {!temp && (
            <>
              <input
                ref={upload}
                hidden
                type="file"
                accept=".txt,.md,.csv"
                onChange={async (e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (!f) return
                  if (f.size > 5000000 || !/[.](txt|csv|md)$/i.test(f.name)) {
                    toast('En çok 5 MB TXT, CSV veya MD ekle.', 'bad')
                    return
                  }
                  try {
                    const content = await f.text()
                    const summary =
                      'Dosya özeti: ' +
                      content.split(/\r?\n/).length +
                      ' satır, ' +
                      content.split(/\s+/).filter(Boolean).length +
                      ' kelime, ' +
                      content.length +
                      ' karakter.'
                    attach({ name: f.name, summary, content, excerpt: '' })
                    setSelection('')
                    show('file')
                  } catch {
                    toast('Dosya okunamadı', 'bad')
                  }
                }}
              />
              <button
                aria-label="Dosya özeti ekle"
                title="TXT, CSV, MD · özet veya seçili kesit"
                onClick={() => upload.current?.click()}
              >
                <Paperclip size={17} />
              </button>
              <button aria-label="Hafıza" onClick={() => toggle('memory')}>
                <Brain size={17} />
              </button>
              <select
                aria-label="Yanıt modu"
                value={mode}
                onChange={(e) => {
                  const v = e.target.value
                  setMode(v)
                  if (['Konsey', 'Kanıt'].includes(v) && !rid) show('context')
                }}
              >
                {modes.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </>
          )}
          <button aria-label="Gönderim ayarları" onClick={() => toggle('options')}>
            <ShieldCheck size={16} />
            <ChevronDown size={12} />
          </button>
          {!local && (
            <select aria-label="Model" className="ml-auto" value={current} onChange={(e) => setModel(e.target.value)}>
              {models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          )}
          <button className="send" disabled={busy || !text.trim()} aria-label="Gönder" onClick={() => void send()}>
            {busy ? <Loader2 size={17} className="spin" /> : <ArrowUp size={19} />}
          </button>
        </div>
      </div>
      <div className="chat-hint no-print">
        {local || localWidget(text, false) ? 'Yerel · Ücretsiz' : 'Model isteklerinde önce önizleme'} ·{' '}
        {temp ? 'Çıkınca silinir' : 'Shift + Enter ile yeni satır'}
        {temp && <button onClick={switchTemp}>Çık</button>}
      </div>
      {preview && (
        <PreviewDialog
          preview={preview}
          spent={detail.session.spent_usd}
          cancel={() => review(null)}
          accept={() => void send(preview)}
        />
      )}
    </div>
  )
}
function PreviewDialog({
  preview: { plan: p, body },
  spent,
  cancel,
  accept,
}: {
  preview: Plan
  spent: number
  cancel: () => void
  accept: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  const over = body.cap <= spent || spent + p.estimate.high_usd > body.cap
  return (
    <dialog className="chat-preview" ref={ref} onCancel={cancel}>
      <h2>Gönderim önizlemesi</h2>
      <p>
        {p.provider} · {p.estimate.model} ·{' '}
        {p.estimate.known ? 'İlk çağrı tahmini $' + p.estimate.high_usd.toFixed(5) : 'Fiyat bilinmiyor'}
      </p>
      <p>
        {p.tools
          ? 'Araçlar açık. Ek çağrılar kişi adları ve metrikler içerebilir, toplam maliyet artabilir.'
          : 'Araçlar kapalı. E-posta, telefon ve benzeri bilgiler maskelenir. Adları ve kalan bilgileri kontrol et.'}
      </p>
      <div>
        {p.messages.map((m, i) => (
          <div key={i}>
            <b>{m.role === 'assistant' ? 'Joe' : 'Sen / Bağlam'}</b>
            <p className="whitespace-pre-wrap">{m.content}</p>
          </div>
        ))}
      </div>
      {over && <p className="text-warn">Sohbet tavanı yetersiz.</p>}
      <footer className="flex gap-2 justify-end">
        <Button onClick={cancel}>Vazgeç</Button>
        <Button disabled={over} variant="primary" onClick={accept}>
          Onayla ve gönder
        </Button>
      </footer>
    </dialog>
  )
}
/** Son araç adımından canlı durum yazısı üretir. */
function status(msgs: ChatMessage[]): string {
  const last = msgs[msgs.length - 1]
  if (last?.role === 'tool') return `${last.meta?.tool ?? 'araç'} çalıştı, yanıt yazılıyor…`
  return 'düşünüyor…'
}

function Bubble({
  m,
  actions,
  onAct,
}: {
  m: ChatMessage
  actions: Map<string, ChatAction>
  onAct: (a: ChatAction, ok: boolean) => void
}) {
  if (m.role === 'tool') return <div className="text-center text-[11.5px] text-faint">araç çalıştı: {m.meta?.tool}</div>
  if (m.role === 'notice')
    return <div className="rounded-xl bg-raised px-3 py-2 text-center text-[12.5px] text-muted">{m.content}</div>
  const mine = m.role === 'user'
  return (
    <div className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
      <div className={cn('max-w-[85%] space-y-2', mine && 'items-end')}>
        {m.content && (
          <div
            className={cn(
              'whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-[14px]',
              mine ? 'bg-accent text-accent-fg' : 'bg-raised',
              m.meta?.safety && 'border border-warn/40',
            )}
          >
            {mine ? (
              m.content
            ) : (
              <div className="chat-markdown">
                <Markdown
                  remarkPlugins={[gfm]}
                  skipHtml
                  components={{ img: () => null, a: ({ children }) => <span>{children}</span> }}
                >
                  {m.content}
                </Markdown>
              </div>
            )}
          </div>
        )}
        {(m.meta?.cards ?? []).map((c, i) =>
          c.type === 'nav' ? (
            <a
              key={i}
              href={href(c.to ?? '/')}
              className="inline-flex rounded-full border border-accent/40 px-3 py-1 text-[13px] text-accent hover:bg-accent-soft"
            >
              {c.label} →
            </a>
          ) : (
            <ActionCard key={i} card={c} a={actions.get(c.action_id ?? '')} onAct={onAct} />
          ),
        )}
        {!mine && m.cost_usd > 0 && <div className="text-[11px] text-faint">{usd(m.cost_usd)}</div>}
      </div>
    </div>
  )
}

function ActionCard({
  card,
  a,
  onAct,
}: {
  card: { summary?: string; danger?: boolean }
  a?: ChatAction
  onAct: (a: ChatAction, ok: boolean) => void
}) {
  const danger = card.danger
  const done = a && a.status !== 'pending'
  return (
    <div className={cn('rounded-2xl border p-3 text-[13px]', danger ? 'border-bad/50 bg-bad/8' : 'border-line bg-surface')}>
      <div className={cn('mb-1 text-[11.5px] font-semibold uppercase tracking-wide', danger ? 'text-bad' : 'text-muted')}>
        {danger ? 'Geri alınamaz işlem — onayın gerekir' : 'Onayın gerekir'}
      </div>
      <p>{card.summary}</p>
      {a && !done && (
        <div className="mt-2.5 flex gap-2">
          <Button size="sm" variant={danger ? 'danger' : 'primary'} onClick={() => onAct(a, true)}>
            <Check className="size-3.5" /> Onayla
          </Button>
          <Button size="sm" onClick={() => onAct(a, false)}>
            <X className="size-3.5" /> Reddet
          </Button>
        </div>
      )}
      {a && done && (
        <div className="mt-2 text-[12px] text-muted">
          {a.status === 'done'
            ? '✓ Yapıldı'
            : a.status === 'rejected'
              ? '✗ Reddedildi'
              : a.status === 'failed'
                ? `Başarısız: ${a.result}`
                : 'İşleniyor…'}
        </div>
      )}
    </div>
  )
}
