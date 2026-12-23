package server

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/MustafaKemal0146/joe/internal/council"
	"github.com/MustafaKemal0146/joe/internal/llm"
	"github.com/MustafaKemal0146/joe/internal/store"
)

func TestLiveBoardCountsAttemptsAndIdleAndForgetsFinishedRuns(t *testing.T) {
	now := time.Unix(1000, 0)
	b := liveBoard{now: func() time.Time { return now }}
	b.update("x", "persona", "freud", llm.StreamEvent{Phase: llm.PhaseConnecting}) // başlamamış oturum: yok sayılır
	if _, _, ok := b.snapshot("x"); ok {
		t.Fatal("başlamamış oturumun canlı durumu olmamalı")
	}
	b.begin("x")
	b.update("x", "persona", "freud", llm.StreamEvent{Phase: llm.PhaseConnecting})
	now = now.Add(2 * time.Second)
	b.update("x", "persona", "freud", llm.StreamEvent{Phase: llm.PhaseThinking, ReasoningChars: 40})
	now = now.Add(3 * time.Second)
	// onarım çağrısı: yeni bağlantı, sayaçlar o çağrıdan başlar, aşamanın süresi sürer
	b.update("x", "persona", "freud", llm.StreamEvent{Phase: llm.PhaseConnecting})
	b.update("x", "persona", "freud", llm.StreamEvent{Phase: llm.PhaseWriting, ContentChars: 7})
	now = now.Add(4 * time.Second)
	elapsed, steps, ok := b.snapshot("x")
	if !ok || len(steps) != 1 {
		t.Fatalf("durum: %v %+v", ok, steps)
	}
	st := steps[0]
	if elapsed != 9000 || st.ElapsedMS != 9000 || st.IdleMS != 4000 || st.Attempt != 2 || st.Phase != "writing" || st.ContentChars != 7 || st.ReasoningChars != 0 {
		t.Fatalf("adım: elapsed=%d %+v", elapsed, st)
	}
	b.end("x")
	if _, _, ok := b.snapshot("x"); ok {
		t.Fatal("biten oturumun canlı durumu silinmeli")
	}
}

func TestETAIsMedianOfSameKindAndDepthAndNeedsThreeSamples(t *testing.T) {
	base := time.Unix(0, 0)
	mk := func(id, kind, depth string, min int) store.CouncilSession {
		est := ""
		if depth != "" {
			est = `{"depth":"` + depth + `"}`
		}
		return store.CouncilSession{ID: id, Kind: kind, Status: store.CouncilDone, EstimateRaw: json.RawMessage(est), CreatedAt: base, UpdatedAt: base.Add(time.Duration(min) * time.Minute)}
	}
	cur := store.CouncilSession{ID: "cur", Kind: "single"}
	list := []store.CouncilSession{mk("a", "single", "", 4), mk("b", "single", "normal", 6), mk("c", "pair", "", 1), mk("d", "single", "derin", 30)}
	if _, n, ok := eta(list, cur); ok || n != 2 {
		t.Fatalf("iki örnekle tahmin olmamalı: n=%d ok=%v", n, ok)
	}
	list = append(list, mk("e", "single", "", 100), mk("cur", "single", "", 1))
	med, n, ok := eta(list, cur)
	if !ok || n != 3 || med != (6*time.Minute).Milliseconds() {
		t.Fatalf("ortanca: %d n=%d ok=%v", med, n, ok)
	}
	list = append(list, mk("f", "single", "", 8))
	if med, _, _ := eta(list, cur); med != (7 * time.Minute).Milliseconds() {
		t.Fatalf("çift sayıda örnekte ortanca: %d", med)
	}
}

// streamLLM, OpenAI uyumlu bir akış sunucusudur. Persona çağrısında düşünme verisi yollayıp hold kapanana kadar
// bekler; silent ise başlıktan sonra hiç veri göndermez. Diğer aşamalar hemen yanıtlanır.
func streamLLM(t *testing.T, hold chan struct{}, silent bool) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		var req struct {
			Messages []struct{ Content string } `json:"messages"`
		}
		json.Unmarshal(body, &req)
		system, user := req.Messages[0].Content, req.Messages[len(req.Messages)-1].Content
		w.Header().Set("Content-Type", "text/event-stream")
		fl := w.(http.Flusher)
		send := func(delta map[string]any) {
			b, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": delta}}})
			fmt.Fprintf(w, "data: %s\n\n", b)
			fl.Flush()
		}
		finish := func(content string) {
			send(map[string]any{"content": content})
			b, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": map[string]any{}, "finish_reason": "stop"}}, "usage": map[string]int{"prompt_tokens": 800, "completion_tokens": 200}})
			fmt.Fprintf(w, "data: %s\n\ndata: [DONE]\n\n", b)
			fl.Flush()
		}
		f := &fakeLLM{}
		want, _, _ := f.Complete(r.Context(), system, user, 0)
		if want != fakePersona {
			finish(want)
			return
		}
		w.WriteHeader(200)
		fl.Flush()
		if !silent {
			send(map[string]any{"reasoning_content": "düşünüyorum"})
		}
		select {
		case <-hold:
		case <-r.Context().Done():
			return
		}
		finish(want)
	}))
	t.Cleanup(srv.Close)
	return srv
}

type liveResp struct {
	Running bool `json:"running"`
	Session struct {
		Status string `json:"status"`
	} `json:"session"`
	Live *struct {
		ElapsedMS int64      `json:"elapsed_ms"`
		Steps     []liveStep `json:"steps"`
		ETA       *struct {
			MedianMS int64 `json:"median_ms"`
			Samples  int   `json:"samples"`
		} `json:"eta"`
	} `json:"live"`
}

func getLive(t *testing.T, h http.Handler, id string) liveResp {
	t.Helper()
	rec := do(h, "GET", "/api/council/"+id, nil, nil)
	var out liveResp
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("yanıt: %v %s", err, rec.Body)
	}
	return out
}

func startStreamingCouncil(t *testing.T, hold chan struct{}, silent bool) (*Server, http.Handler, string) {
	t.Helper()
	srv, h, _, me, _ := councilFixture(t)
	up := streamLLM(t, hold, silent)
	srv.CallerFactory = func(provider, model string) (council.Caller, error) {
		return council.LLMCaller{Transport: llm.NewOpenAI(up.URL, "k"), Model: model}, nil
	}
	body := map[string]any{"subject_id": me.ID, "persona_ids": []string{"freud"}}
	pl := plan(t, h, body)
	body["approval_id"] = pl["approval_id"]
	rec := do(h, "POST", "/api/council", body, nil)
	if rec.Code != 202 {
		t.Fatalf("başlatma: %d %s", rec.Code, rec.Body)
	}
	var started struct{ ID string }
	json.Unmarshal(rec.Body.Bytes(), &started)
	return srv, h, started.ID
}

func waitFor(t *testing.T, what string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatalf("beklenen durum gelmedi: %s", what)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestCouncilGetShowsLiveThinkingThenDropsItWhenDone(t *testing.T) {
	hold := make(chan struct{})
	srv, h, id := startStreamingCouncil(t, hold, false)
	var got liveResp
	waitFor(t, "freud düşünüyor", func() bool {
		got = getLive(t, h, id)
		if got.Live == nil {
			return false
		}
		for _, s := range got.Live.Steps {
			if s.Stage == "persona" && s.PersonaID == "freud" && s.Phase == "thinking" {
				return true
			}
		}
		return false
	})
	st := got.Live.Steps[0]
	if !got.Running || st.ReasoningChars != len([]rune("düşünüyorum")) || st.ContentChars != 0 || st.Attempt != 1 || got.Live.ElapsedMS < 0 {
		t.Fatalf("canlı durum: %+v %+v", got, st)
	}
	if got.Live.ETA != nil {
		t.Fatalf("geçmiş oturum yokken tahmin uydurulmamalı: %+v", got.Live.ETA)
	}
	close(hold)
	srv.WaitCouncil()
	got = getLive(t, h, id)
	if got.Session.Status != "done" || got.Running || got.Live != nil {
		t.Fatalf("bitince canlı durum kalkmalı: %+v", got)
	}
}

func TestCouncilCancelDuringSilentThinking(t *testing.T) {
	hold := make(chan struct{})
	defer close(hold)
	srv, h, id := startStreamingCouncil(t, hold, true)
	// başlıklar geldi, veri yok: bu "düşünüyor" sayılır, sayaç sıfır kalır
	waitFor(t, "bağlandı, sessiz düşünüyor", func() bool {
		got := getLive(t, h, id)
		return got.Live != nil && len(got.Live.Steps) == 1 && got.Live.Steps[0].Phase == "thinking" && got.Live.Steps[0].ReasoningChars == 0
	})
	time.Sleep(150 * time.Millisecond) // sessizlik: kesilmemeli
	if got := getLive(t, h, id); !got.Running {
		t.Fatalf("sessiz düşünme kesilmemeli: %+v", got)
	}
	if rec := do(h, "POST", "/api/council/"+id+"/cancel", nil, nil); rec.Code/100 != 2 {
		t.Fatalf("iptal: %d %s", rec.Code, rec.Body)
	}
	srv.WaitCouncil()
	got := getLive(t, h, id)
	if got.Running || got.Live != nil || !strings.Contains("canceled failed", got.Session.Status) {
		t.Fatalf("iptal sonrası: %+v", got)
	}
}
