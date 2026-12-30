import { go } from '@/lib/router'
import { useRef, useState } from 'react'
import { Bookmark, NotebookPen, MessagesSquare, GitCompareArrows } from 'lucide-react'
import { api } from '@/lib/api'
import { useAsync, useData } from '@/lib/data'
import { dateTime } from '@/lib/fmt'
import type { CouncilDetail, SynthesisOutput, ModeratorOutput } from '@/lib/types'
import { Button, Card, Spinner, ErrorNote, inputCls } from './ui'

function synthesis(d: CouncilDetail) {
  return d.outputs.find((o) => o.stage === 'synthesis' && o.status === 'done')?.output as SynthesisOutput | undefined
}
export function ReportTools({ detail }: { detail: CouncilDetail }) {
  const id = detail.session.id
  const key = 'joe:rapor:' + id
  const { toast, people } = useData()
  const sections = synthesis(detail)?.sections ?? []
  const [saved, setSaved] = useState<{ marks: number[]; note: string }>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? 'null') ?? { marks: [], note: '' }
    } catch {
      return { marks: [], note: '' }
    }
  })
  const [note, setNote] = useState(saved.note)
  function save(value: typeof saved) {
    try {
      localStorage.setItem(key, JSON.stringify(value))
      setSaved(value)
      toast('Bu tarayıcıya kaydedildi.')
    } catch {
      toast('Kaydedilemedi.', 'bad')
    }
  }
  const [compare, setCompare] = useState('')
  const list = useAsync(() => api.councils(), [])
  const others = (list.data ?? []).filter((c) => c.id !== id && c.kind !== 'ask' && ['done', 'partial'].includes(c.status))
  return (
    <Card className="p-4 mb-4 space-y-3 text-sm no-print">
      <div className="flex flex-wrap gap-2">
        {sections.map((s, i) => (
          <button
            key={i}
            onClick={() => {
              const el = document.getElementById('bolum' + i) as HTMLDetailsElement
              el.open = true
              el.scrollIntoView({ block: 'start' })
            }}
            className="rounded-lg bg-raised px-3 py-2 hover:text-accent"
          >
            {saved.marks.includes(i) && '★ '}
            {s.title}
          </button>
        ))}
      </div>
      <details>
        <summary>
          <Bookmark />
          Yer imleri ({saved.marks.length}) ve notlar
        </summary>
        <div className="flex flex-wrap gap-2 my-3">
          {sections.map((s, i) => (
            <Button
              key={i}
              size="sm"
              aria-pressed={saved.marks.includes(i)}
              onClick={() =>
                save({ ...saved, marks: saved.marks.includes(i) ? saved.marks.filter((n) => n !== i) : [...saved.marks, i] })
              }
            >
              {saved.marks.includes(i) ? '★' : '☆'} {s.title}
            </Button>
          ))}
        </div>
        <label>
          Özel not · yalnızca bu tarayıcıda, şifrelenmeden saklanır. PDF’ye eklenmez.
          <textarea className={inputCls + ' my-2 min-h-24'} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <Button size="sm" onClick={() => save({ ...saved, note })}>
          <NotebookPen className="size-4" />
          Notu kaydet
        </Button>
      </details>
      <details>
        <summary>
          <GitCompareArrows />
          Geçmiş raporla karşılaştır
        </summary>
        {list.loading ? (
          <Spinner />
        ) : list.error ? (
          <ErrorNote>{list.error}</ErrorNote>
        ) : others.length ? (
          <select
            aria-label="Geçmiş rapor"
            className={inputCls + ' mt-3'}
            value={compare}
            onChange={(e) => setCompare(e.target.value)}
          >
            <option value="">Kayıt seç</option>
            {others.map((c) => (
              <option key={c.id} value={c.id}>
                {dateTime(c.created_at)} ·{' '}
                {c.subject_ids.map((i) => people.find((p) => p.id === i)?.name ?? '—').join(' × ')} · {c.model}
              </option>
            ))}
          </select>
        ) : (
          <p className="mt-2 text-muted">Karşılaştırmak için ikinci bir kayıtlı analiz gerekiyor.</p>
        )}
        {compare && <Compare current={detail} id={compare} key={compare} />}
      </details>
    </Card>
  )
}
function Compare({ current, id }: { current: CouncilDetail; id: string }) {
  const other = useAsync(() => api.council(id), [id])
  if (other.error) return <ErrorNote>{other.error}</ErrorNote>
  if (!other.data) return <Spinner />
  return (
    <div className="grid md:grid-cols-2 gap-3 mt-3">
      {[current, other.data].map((d) => {
        const s = synthesis(d)
        const mod = d.outputs.find((o) => o.stage === 'moderator' && o.status === 'done')?.output as
          ModeratorOutput | undefined
        return (
          <article className="rounded-xl bg-raised p-4 space-y-2" key={d.session.id}>
            <b>
              {dateTime(d.session.created_at)} · {d.session.model}
            </b>
            <p>
              {d.outputs.filter((o) => o.stage === 'persona' && o.status === 'done').length} mercek ·{' '}
              {mod
                ? (mod.agreements?.length ?? 0) + ' uzlaşı, ' + (mod.disagreements?.length ?? 0) + ' ayrışma'
                : 'Moderatör kaydı yok'}
            </p>
            {!s ? (
              'Sentez kaydı yok'
            ) : (
              <>
                {s.summary && <p>{s.summary}</p>}
                {s.sections?.map((x, i) => (
                  <details key={i}>
                    <summary>{x.title}</summary>
                    {x.text}
                  </details>
                ))}
                {s.convergences?.map((x, i) => (
                  <p key={i}>Ortak · {x.text}</p>
                ))}
                {s.divergences?.map((x, i) => (
                  <p key={i}>Ayrışma · {x.text}</p>
                ))}
              </>
            )}
          </article>
        )
      })}
    </div>
  )
}
export function Copilot({ title, text }: { title: string; text: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function send() {
    if (!draft.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      const chat = await api.createChat('Konsey bölümü')
      const reply = await api.sendChat(chat.id, draft)
      if (reply.error) {
        setError(reply.error)
        return
      }
      go('/joe/' + chat.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gönderilemedi')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button
        size="sm"
        className="mt-3"
        onClick={() => {
          setDraft(('Şu bölümü sadeleştir ve alternatif açıklamaları belirt.\n' + title + '\n' + text).slice(0, 3500))
          ref.current?.showModal()
        }}
      >
        <MessagesSquare className="size-4" />
        Joe Copilot’a sor
      </Button>
      <dialog
        ref={ref}
        className="m-auto p-5 bg-surface text-fg rounded-xl max-w-lg w-[94%] backdrop:bg-black/60"
        onCancel={(e) => {
          if (busy) e.preventDefault()
        }}
      >
        <h3>Joe Copilot</h3>
        <p className="text-sm my-3">
          İlk 3.500 karaktere kadar taslak hazırlandı. Kişisel bilgileri çıkarıp sorunu düzenle. Gönderdiğinde yeni Joe
          sohbeti açılır ve sağlayıcı ücret alabilir.
        </p>
        <textarea
          aria-label="Soru taslağı"
          className={inputCls + ' min-h-56'}
          maxLength={4000}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex justify-end gap-2 mt-3">
          <Button disabled={busy} onClick={() => ref.current?.close()}>
            Vazgeç
          </Button>
          <Button busy={busy} disabled={!draft.trim()} variant="primary" onClick={send}>
            Gönder
          </Button>
        </div>
      </dialog>
    </>
  )
}
