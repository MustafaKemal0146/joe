package llm

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// Bağlantı [DONE] ve finish_reason gelmeden kapanırsa yarım metin başarı sayılmamalı.
func TestOpenAITruncatedStreamIsAnError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		io.WriteString(w, sse(`{"choices":[{"delta":{"content":"{\"observations\": ["}}]}`))
	}))
	defer srv.Close()
	_, _, done, err := collect(t, NewOpenAI(srv.URL, "").Stream(context.Background(), Request{Model: "m"}))
	if done != nil || !errors.Is(err, ErrIncompleteStream) {
		t.Fatalf("yarım akış hata olmalı: done=%v err=%v", done, err)
	}
	if _, _, err := Complete(context.Background(), NewOpenAI(srv.URL, ""), Request{Model: "m"}); !errors.Is(err, ErrIncompleteStream) {
		t.Fatalf("Complete de hatayı iletmeli: %v", err)
	}
}

// [DONE] göndermeyen ama finish_reason bildiren sağlayıcılar tamamlanmış sayılır.
func TestOpenAIFinishReasonWithoutDoneIsComplete(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		io.WriteString(w, sse(`{"choices":[{"delta":{"content":"tamam"},"finish_reason":"stop"}]}`))
	}))
	defer srv.Close()
	text, _, done, err := collect(t, NewOpenAI(srv.URL, "").Stream(context.Background(), Request{Model: "m"}))
	if err != nil || done == nil || text != "tamam" {
		t.Fatalf("text=%q done=%v err=%v", text, done, err)
	}
}

func TestAnthropicTruncatedStreamIsAnError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		io.WriteString(w, sse(
			`{"type":"message_start","message":{"usage":{"input_tokens":5}}}`,
			`{"type":"content_block_start","index":0,"content_block":{"type":"text"}}`,
			`{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"yarım"}}`,
		))
	}))
	defer srv.Close()
	_, _, done, err := collect(t, NewAnthropic(srv.URL, "k").Stream(context.Background(), Request{Model: "claude-sonnet-4-5"}))
	if done != nil || !errors.Is(err, ErrIncompleteStream) {
		t.Fatalf("yarım akış hata olmalı: done=%v err=%v", done, err)
	}
}

// stallServer bir parça yollayıp susar (bağlantı açık kalır).
func stallServer(t *testing.T, first string) *httptest.Server {
	t.Helper()
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		io.WriteString(w, first)
		w.(http.Flusher).Flush()
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	t.Cleanup(func() { close(release); srv.Close() })
	return srv
}

func TestOpenAIStalledStreamTimesOut(t *testing.T) {
	srv := stallServer(t, sse(`{"choices":[{"delta":{"content":"a"}}]}`))
	tr := NewOpenAI(srv.URL, "")
	tr.IdleTimeout = 150 * time.Millisecond
	start := time.Now()
	_, _, err := Complete(context.Background(), tr, Request{Model: "m"})
	if !errors.Is(err, ErrIdleTimeout) {
		t.Fatalf("zaman aşımı hatası bekleniyordu: %v", err)
	}
	if el := time.Since(start); el > 3*time.Second {
		t.Fatalf("çağrı çok geç bitti: %s", el)
	}
}

func TestAnthropicStalledStreamTimesOut(t *testing.T) {
	srv := stallServer(t, sse(`{"type":"message_start","message":{"usage":{"input_tokens":5}}}`,
		`{"type":"content_block_start","index":0,"content_block":{"type":"thinking"}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"düşünüyorum"}}`))
	tr := NewAnthropic(srv.URL, "k")
	tr.IdleTimeout = 150 * time.Millisecond
	if _, _, err := Complete(context.Background(), tr, Request{Model: "claude-sonnet-4-5"}); !errors.Is(err, ErrIdleTimeout) {
		t.Fatalf("zaman aşımı hatası bekleniyordu: %v", err)
	}
}

// Başlık hiç gelmezse de zaman aşımı işler.
func TestNoResponseHeadersTimesOut(t *testing.T) {
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	defer func() { close(release); srv.Close() }()
	tr := NewOpenAI(srv.URL, "")
	tr.IdleTimeout = 150 * time.Millisecond
	if _, _, err := Complete(context.Background(), tr, Request{Model: "m"}); !errors.Is(err, ErrIdleTimeout) {
		t.Fatalf("zaman aşımı hatası bekleniyordu: %v", err)
	}
}

// Yavaş ama canlı akış (canlı tutma satırları), toplamı zaman aşımından uzun sürse de kesilmez.
func TestSlowButAliveStreamIsNotCut(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		fl := w.(http.Flusher)
		for i := 0; i < 8; i++ {
			io.WriteString(w, ": canlı\n\n")
			fl.Flush()
			time.Sleep(50 * time.Millisecond)
		}
		io.WriteString(w, sse(`{"choices":[{"delta":{"content":"bitti"},"finish_reason":"stop"}]}`, `[DONE]`))
	}))
	defer srv.Close()
	tr := NewOpenAI(srv.URL, "")
	tr.IdleTimeout = 200 * time.Millisecond // toplam süre ≈400 ms, ama hiçbir boşluk 200 ms'yi geçmiyor
	text, _, err := Complete(context.Background(), tr, Request{Model: "m"})
	if err != nil || text != "bitti" {
		t.Fatalf("text=%q err=%v", text, err)
	}
}

// Kullanıcı iptali zaman aşımı gibi raporlanmaz.
func TestParentCancelIsNotReportedAsTimeout(t *testing.T) {
	srv := stallServer(t, sse(`{"choices":[{"delta":{"content":"a"}}]}`))
	ctx, cancel := context.WithCancel(context.Background())
	tr := NewOpenAI(srv.URL, "")
	tr.IdleTimeout = 5 * time.Second
	time.AfterFunc(100*time.Millisecond, cancel)
	_, _, err := Complete(ctx, tr, Request{Model: "m"})
	if errors.Is(err, ErrIdleTimeout) {
		t.Fatalf("iptal zaman aşımı sayılmamalı: %v", err)
	}
}

// silentThenServer başlıkları hemen yollar, wait kadar hiçbir şey göndermez (sessiz düşünme), sonra rest'i yollar.
func silentThenServer(t *testing.T, first string, wait time.Duration, rest string) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(200)
		if first != "" {
			io.WriteString(w, first)
		}
		w.(http.Flusher).Flush()
		select {
		case <-time.After(wait):
		case <-r.Context().Done():
			return
		}
		io.WriteString(w, rest)
	}))
	t.Cleanup(srv.Close)
	return srv
}

// Düşüncesini akıtmayan model, başlıklardan sonra zaman aşımından uzun susup cevap verirse kesilmez.
func TestSilentThinkingAfterHeadersIsNotCut(t *testing.T) {
	srv := silentThenServer(t, "", 500*time.Millisecond,
		sse(`{"choices":[{"delta":{"content":"düşündüm"},"finish_reason":"stop"}]}`, `[DONE]`))
	tr := NewOpenAI(srv.URL, "")
	tr.IdleTimeout = 150 * time.Millisecond
	text, _, err := Complete(context.Background(), tr, Request{Model: "m"})
	if err != nil || text != "düşündüm" {
		t.Fatalf("sessiz düşünme kesilmemeli: text=%q err=%v", text, err)
	}
}

// Yalnızca rol bildiren boş ilk parça süreyi başlatmaz (bazı sağlayıcılar düşünmeden önce bunu yollar).
func TestEmptyRoleChunkDoesNotStartTheClock(t *testing.T) {
	srv := silentThenServer(t, sse(`{"choices":[{"delta":{"role":"assistant","content":""}}]}`), 500*time.Millisecond,
		sse(`{"choices":[{"delta":{"content":"tamam"},"finish_reason":"stop"}]}`, `[DONE]`))
	tr := NewOpenAI(srv.URL, "")
	tr.IdleTimeout = 150 * time.Millisecond
	if text, _, err := Complete(context.Background(), tr, Request{Model: "m"}); err != nil || text != "tamam" {
		t.Fatalf("text=%q err=%v", text, err)
	}
}

func TestAnthropicSilentThinkingIsNotCut(t *testing.T) {
	srv := silentThenServer(t, sse(`{"type":"message_start","message":{"usage":{"input_tokens":5}}}`), 500*time.Millisecond, sse(
		`{"type":"content_block_start","index":0,"content_block":{"type":"text"}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"cevap"}}`,
		`{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":2}}`,
		`{"type":"message_stop"}`))
	tr := NewAnthropic(srv.URL, "k")
	tr.IdleTimeout = 150 * time.Millisecond
	if text, _, err := Complete(context.Background(), tr, Request{Model: "claude-sonnet-4-5"}); err != nil || text != "cevap" {
		t.Fatalf("text=%q err=%v", text, err)
	}
}

// Sessiz düşünme sırasında kullanıcı iptal edebilir.
func TestCancelDuringSilentThinking(t *testing.T) {
	srv := silentThenServer(t, "", 10*time.Second, "")
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(150*time.Millisecond, cancel)
	start := time.Now()
	Complete(ctx, NewOpenAI(srv.URL, ""), Request{Model: "m"})
	if el := time.Since(start); el > 3*time.Second {
		t.Fatalf("iptal çağrıyı hemen bitirmeli: %s", el)
	}
}

// Canlı durum bildirimleri gerçek akışı izler: bağlanıyor → düşünüyor (düşünce sayacı) → yazıyor (metin sayacı).
func TestProgressEventsFollowTheStream(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		io.WriteString(w, sse(
			`{"choices":[{"delta":{"reasoning_content":"abc"}}]}`,
			`{"choices":[{"delta":{"reasoning_content":"de"}}]}`,
			`{"choices":[{"delta":{"content":"şçğ"}}]}`,
			`{"choices":[{"delta":{"content":"x"},"finish_reason":"stop"}]}`,
			`[DONE]`))
	}))
	defer srv.Close()
	var evs []StreamEvent
	ctx := WithProgress(context.Background(), func(e StreamEvent) { evs = append(evs, e) })
	if _, _, err := Complete(ctx, NewOpenAI(srv.URL, ""), Request{Model: "m"}); err != nil {
		t.Fatal(err)
	}
	if len(evs) < 4 || evs[0].Phase != PhaseConnecting || evs[1].Phase != PhaseThinking {
		t.Fatalf("aşamalar: %+v", evs)
	}
	last := evs[len(evs)-1]
	if last.Phase != PhaseWriting || last.ReasoningChars != 5 || last.ContentChars != 4 {
		t.Fatalf("son durum yanlış (karakter, bayt değil): %+v", last)
	}
	for i := 1; i < len(evs); i++ {
		if evs[i].ReasoningChars < evs[i-1].ReasoningChars || evs[i].ContentChars < evs[i-1].ContentChars {
			t.Fatalf("sayaçlar geri gitmemeli: %+v", evs)
		}
	}
}

// Akış istemcisinde toplam süre sınırı yoktur; ölü bağlantı HTTP/2 ping ve TCP keepalive ile yakalanır.
func TestStreamClientHasNoTotalTimeoutButLivenessChecks(t *testing.T) {
	c := newStreamClient()
	if c.Timeout != 0 {
		t.Fatalf("toplam süre sınırı olmamalı: %s", c.Timeout)
	}
	tr := c.Transport.(*http.Transport)
	if tr.HTTP2 == nil || tr.HTTP2.SendPingTimeout <= 0 || tr.HTTP2.PingTimeout <= 0 {
		t.Fatalf("HTTP/2 ping ayarı yok: %+v", tr.HTTP2)
	}
	if tr.ResponseHeaderTimeout != 0 {
		t.Fatal("başlık süresi uygulamanın zamanlayıcısında; taşımada ayrı sınır olmamalı")
	}
	if NewOpenAI("http://x", "").HTTP.Timeout != 0 || NewAnthropic("http://x", "").HTTP.Timeout != 0 {
		t.Fatal("aktarımlar akış istemcisini kullanmalı")
	}
}
