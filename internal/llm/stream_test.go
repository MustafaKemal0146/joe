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
	srv := stallServer(t, sse(`{"type":"message_start","message":{"usage":{"input_tokens":5}}}`))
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
