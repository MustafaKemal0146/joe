package council

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"sort"
	"sync"
	"testing"

	"github.com/MustafaKemal0146/joe/internal/llm"
	"github.com/MustafaKemal0146/joe/internal/store"
)

// sseFake, sahte çağırıcının yanıtlarını gerçek bir OpenAI uyumlu akışla (önce düşünce, sonra cevap) sunar;
// böylece motor gerçek akış katmanından geçer.
func sseFake(t *testing.T, f *fake) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		var req struct {
			Messages []struct{ Content string } `json:"messages"`
		}
		json.Unmarshal(body, &req)
		out, _, _ := f.Complete(r.Context(), req.Messages[0].Content, req.Messages[1].Content, 0)
		w.Header().Set("Content-Type", "text/event-stream")
		for _, d := range []map[string]any{{"reasoning_content": "düşün"}, {"content": out}} {
			b, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": d}}})
			fmt.Fprintf(w, "data: %s\n\n", b)
		}
		b, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": map[string]any{}, "finish_reason": "stop"}}, "usage": map[string]int{"prompt_tokens": 1000, "completion_tokens": 300}})
		fmt.Fprintf(w, "data: %s\n\ndata: [DONE]\n\n", b)
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestProgressIsReportedPerStageAndPersona(t *testing.T) {
	eng, st, id, f := setup(t, "freud", "jung")
	up := sseFake(t, f)
	eng.Caller = LLMCaller{Transport: llm.NewOpenAI(up.URL, "k"), Model: eng.Model}
	var mu sync.Mutex
	last := map[string]llm.StreamEvent{}
	eng.Progress = func(sid, stage, pid string, ev llm.StreamEvent) {
		if sid != id {
			t.Errorf("yanlış oturum: %s", sid)
		}
		mu.Lock()
		last[stage+"|"+pid] = ev
		mu.Unlock()
	}
	if err := eng.Run(context.Background(), id); err != nil {
		t.Fatal(err)
	}
	if s, _ := st.Council(id); s.Status != store.CouncilDone {
		t.Fatalf("durum %s (%s)", s.Status, s.Error)
	}
	var keys []string
	for k, ev := range last {
		keys = append(keys, k)
		if ev.Phase != llm.PhaseWriting || ev.ReasoningChars != len([]rune("düşün")) || ev.ContentChars == 0 {
			t.Errorf("%s son durum: %+v", k, ev)
		}
	}
	sort.Strings(keys)
	want := []string{"moderator|", "persona|freud", "persona|jung", "synthesis|", "verify|"}
	if fmt.Sprint(keys) != fmt.Sprint(want) {
		t.Fatalf("aşamalar: %v, beklenen %v", keys, want)
	}
}

func TestNoProgressFuncIsHarmless(t *testing.T) {
	eng, _, id, f := setup(t, "freud")
	up := sseFake(t, f)
	eng.Caller = LLMCaller{Transport: llm.NewOpenAI(up.URL, "k"), Model: eng.Model}
	if err := eng.Run(context.Background(), id); err != nil {
		t.Fatal(err)
	}
}
