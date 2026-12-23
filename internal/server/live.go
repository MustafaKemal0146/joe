package server

import (
	"encoding/json"
	"sort"
	"sync"
	"time"

	"github.com/MustafaKemal0146/joe/internal/llm"
	"github.com/MustafaKemal0146/joe/internal/store"
)

// liveStep bir aşamanın (bir mercek, moderatör, sentez...) o anki akış durumudur. Yalnızca bellekte tutulur:
// gerçekten gelen verinin sayacıdır, tahmini yüzde değildir.
type liveStep struct {
	Stage          string `json:"stage"`
	PersonaID      string `json:"persona_id"`
	Phase          string `json:"phase"` // connecting | thinking | writing
	ReasoningChars int    `json:"reasoning_chars"`
	ContentChars   int    `json:"content_chars"`
	Attempt        int    `json:"attempt"` // aynı aşamadaki kaçıncı çağrı (yeniden deneme, onarım)
	ElapsedMS      int64  `json:"elapsed_ms"`
	IdleMS         int64  `json:"idle_ms"` // son veriden bu yana geçen süre

	started, updated time.Time
}

type liveRun struct {
	started time.Time
	steps   map[string]*liveStep
}

// liveBoard çalışan oturumların canlı durumlarını tutar.
type liveBoard struct {
	mu   sync.Mutex
	runs map[string]*liveRun
	now  func() time.Time // testler için
}

func (b *liveBoard) clock() time.Time {
	if b.now != nil {
		return b.now()
	}
	return time.Now()
}

func (b *liveBoard) begin(id string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.runs == nil {
		b.runs = map[string]*liveRun{}
	}
	b.runs[id] = &liveRun{started: b.clock(), steps: map[string]*liveStep{}}
}

func (b *liveBoard) end(id string) {
	b.mu.Lock()
	delete(b.runs, id)
	b.mu.Unlock()
}

func (b *liveBoard) update(id, stage, personaID string, ev llm.StreamEvent) {
	b.mu.Lock()
	defer b.mu.Unlock()
	run := b.runs[id]
	if run == nil {
		return
	}
	now := b.clock()
	key := stage + "|" + personaID
	st := run.steps[key]
	if st == nil {
		st = &liveStep{Stage: stage, PersonaID: personaID, started: now}
		run.steps[key] = st
	}
	if ev.Phase == llm.PhaseConnecting {
		st.Attempt++
	}
	st.Phase, st.ReasoningChars, st.ContentChars, st.updated = ev.Phase, ev.ReasoningChars, ev.ContentChars, now
}

// snapshot oturumun canlı durumunu döndürür; oturum çalışmıyorsa ok=false.
func (b *liveBoard) snapshot(id string) (elapsedMS int64, steps []liveStep, ok bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	run := b.runs[id]
	if run == nil {
		return 0, nil, false
	}
	now := b.clock()
	steps = make([]liveStep, 0, len(run.steps))
	for _, st := range run.steps {
		c := *st
		c.ElapsedMS = now.Sub(st.started).Milliseconds()
		c.IdleMS = now.Sub(st.updated).Milliseconds()
		steps = append(steps, c)
	}
	sort.Slice(steps, func(i, j int) bool {
		if steps[i].Stage != steps[j].Stage {
			return steps[i].Stage < steps[j].Stage
		}
		return steps[i].PersonaID < steps[j].PersonaID
	})
	return now.Sub(run.started).Milliseconds(), steps, true
}

// etaMinSamples tahmin göstermek için gereken en az geçmiş oturum sayısıdır.
const etaMinSamples = 3

// eta, aynı türde ve derinlikte biten geçmiş oturumların sürelerinin ortancasıdır. Yeterli örnek yoksa ok=false;
// bu bir tahmindir, arayüz onu öyle etiketler. Süre oturumun oluşturulmasından son güncellemesine kadardır, bu yüzden
// yarıda kalıp sonradan devam ettirilen oturumlar ortancayı yukarı çeker; ortanca, tek tük uç değerlerden az etkilenir.
func eta(list []store.CouncilSession, cur store.CouncilSession) (medianMS int64, samples int, ok bool) {
	depth := depthOf(cur)
	var durs []int64
	for _, c := range list {
		if c.ID == cur.ID || c.Status != store.CouncilDone || c.Kind != cur.Kind || depthOf(c) != depth {
			continue
		}
		if d := c.UpdatedAt.Sub(c.CreatedAt).Milliseconds(); d > 0 {
			durs = append(durs, d)
		}
	}
	if len(durs) < etaMinSamples {
		return 0, len(durs), false
	}
	sort.Slice(durs, func(i, j int) bool { return durs[i] < durs[j] })
	n := len(durs)
	if n%2 == 1 {
		return durs[n/2], n, true
	}
	return (durs[n/2-1] + durs[n/2]) / 2, n, true
}

func depthOf(c store.CouncilSession) string {
	var o struct {
		Depth string `json:"depth"`
	}
	_ = json.Unmarshal(c.EstimateRaw, &o)
	if o.Depth == "" {
		return "normal"
	}
	return o.Depth
}
