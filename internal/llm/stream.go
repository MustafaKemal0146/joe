package llm

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"sync/atomic"
	"time"
)

// DefaultIdleTimeout iki yerde işler, ikisinde de "hiçbir şey gelmiyor" demektir:
//
//  1. İstek gönderildikten sonra yanıt başlıkları bu süre içinde gelmezse (sağlayıcı hiç cevap vermiyor).
//  2. Model veri akıtmaya başladıktan sonra (düşünce, metin ya da araç çağrısı parçası) akış bu süre
//     boyunca durursa (yarıda kalmış, takılmış akış).
//
// Düşünme süresine sınır YOKTUR: başlıklar geldikten sonra model ilk parçayı göndermeden düşünüyorsa
// (düşüncesini akıtmayan akıl yürüten modeller sessizce dakikalarca düşünebilir) uygulama beklemeyi
// kesmez. O aralıkta ölü bağlantıyı taşıma katmanı yakalar (HTTP/2 ping, TCP keepalive; bkz.
// newStreamClient) ve kullanıcı her an iptal edebilir.
const DefaultIdleTimeout = 120 * time.Second

// ErrIncompleteStream sağlayıcı akışı, bitiş işareti ([DONE], finish_reason ya da message_stop)
// gelmeden kapandı demektir. Yarım yanıt başarılı yanıt gibi döndürülmez.
var ErrIncompleteStream = errors.New("sağlayıcı yanıtı tamamlanmadan kesildi (akış sonu işareti gelmedi)")

// ErrIdleTimeout sağlayıcı belirlenen süre boyunca hiçbir veri göndermedi demektir.
var ErrIdleTimeout = errors.New("sağlayıcı yanıt vermeyi bıraktı")

// Akış aşamaları (StreamEvent.Phase).
const (
	PhaseConnecting = "connecting" // istek gönderildi, yanıt başlıkları bekleniyor
	PhaseThinking   = "thinking"   // bağlantı kuruldu; model düşünüyor (düşünce akıtıyorsa sayılır)
	PhaseWriting    = "writing"    // cevap metni ya da araç çağrısı geliyor
)

// StreamEvent bir çağrının canlı durumudur. Sayılar o ana kadar gelen karakterlerdir; tahmin içermez.
type StreamEvent struct {
	Phase          string
	ReasoningChars int
	ContentChars   int
}

type progressKey struct{}

// WithProgress, bu bağlamla yapılan akış çağrılarının canlı durumunu fn'e bildirir. fn akış
// goroutine'inden, sırayla çağrılır; hızlı olmalı ve kilitlenmemeli.
func WithProgress(ctx context.Context, fn func(StreamEvent)) context.Context {
	return context.WithValue(ctx, progressKey{}, fn)
}

// progressMeter bir akışın canlı durumunu tutar ve bildirir (bildirim yoksa hiçbir şey yapmaz).
type progressMeter struct {
	fn func(StreamEvent)
	ev StreamEvent
}

func newProgressMeter(ctx context.Context) *progressMeter {
	fn, _ := ctx.Value(progressKey{}).(func(StreamEvent))
	m := &progressMeter{fn: fn, ev: StreamEvent{Phase: PhaseConnecting}}
	m.emit()
	return m
}

func (m *progressMeter) emit() {
	if m.fn != nil {
		m.fn(m.ev)
	}
}

func (m *progressMeter) connected() { m.ev.Phase = PhaseThinking; m.emit() }

func (m *progressMeter) reasoning(s string) {
	m.ev.ReasoningChars += len([]rune(s))
	if m.ev.Phase == PhaseConnecting {
		m.ev.Phase = PhaseThinking
	}
	m.emit()
}

func (m *progressMeter) content(s string) {
	m.ev.ContentChars += len([]rune(s))
	m.ev.Phase = PhaseWriting
	m.emit()
}

// idleWatch, istek bağlamını "hiçbir şey gelmiyor" durumunda iptal eden zamanlayıcıdır. Başlıklar
// gelene kadar çalışır; başlıklar gelince durur (düşünme süresi sınırsız); ilk anlamlı parçayla yeniden
// kurulur ve sonra gelen her satırda sıfırlanır.
type idleWatch struct {
	d      time.Duration
	timer  *time.Timer
	cancel context.CancelFunc
	fired  atomic.Bool
	armed  bool
}

// watchIdle parent'tan türeyen bir bağlam döndürür; d <= 0 ise DefaultIdleTimeout. stop mutlaka çağrılmalıdır.
func watchIdle(parent context.Context, d time.Duration) (context.Context, *idleWatch) {
	if d <= 0 {
		d = DefaultIdleTimeout
	}
	ctx, cancel := context.WithCancel(parent)
	w := &idleWatch{d: d, cancel: cancel, armed: true}
	w.timer = time.AfterFunc(d, func() {
		w.fired.Store(true)
		cancel()
	})
	return ctx, w
}

// connected yanıt başlıkları geldiğinde çağrılır: model düşünürken uygulama süre tutmaz.
func (w *idleWatch) connected() {
	if !w.fired.Load() {
		w.timer.Stop()
		w.armed = false
	}
}

// line akıştan herhangi bir satır (canlı tutma yorumları dahil) geldiğinde çağrılır. data anlamlı bir
// parçaysa (düşünce, metin, araç çağrısı) süre o andan itibaren işlemeye başlar.
func (w *idleWatch) line(data bool) {
	if w.fired.Load() {
		return
	}
	if data {
		w.armed = true
	}
	if w.armed {
		w.timer.Reset(w.d)
	}
}

// stop zamanlayıcıyı durdurur ve türetilmiş bağlamı serbest bırakır.
func (w *idleWatch) stop() {
	w.timer.Stop()
	w.cancel()
}

// err, bağlamın zamanlayıcı yüzünden iptal edildiği durumda açıklayıcı hatayı döndürür; aksi hâlde nil.
func (w *idleWatch) err() error {
	if w.fired.Load() {
		return fmt.Errorf("%w: %s boyunca veri gelmedi", ErrIdleTimeout, w.d)
	}
	return nil
}

// Taşıma katmanı canlılık denetimi: bağlantı ölürse (ağ koptu, NAT kaydı düştü, sunucu makinesi
// kapandı) düşünme ne kadar uzun sürerse sürsün istek hata ile biter. Bunlar uygulamanın veri
// beklemesini sınırlamaz: canlı bir sunucu ping'e cevap verir ve model dilediği kadar düşünür.
const (
	h2PingAfter   = 30 * time.Second // bu kadar çerçeve gelmezse HTTP/2 ping gönder
	h2PingTimeout = 15 * time.Second // ping cevabı bu sürede gelmezse bağlantıyı kapat
	tcpKeepIdle   = 30 * time.Second
	tcpKeepIntvl  = 10 * time.Second
	tcpKeepCount  = 3
)

// newStreamClient akış çağrıları için istemci üretir: toplam süre sınırı yoktur, ölü bağlantı taşıma
// katmanında (HTTP/2 ping + TCP keepalive) yakalanır.
func newStreamClient() *http.Client {
	tr := http.DefaultTransport.(*http.Transport).Clone()
	d := &net.Dialer{
		Timeout:         30 * time.Second,
		KeepAliveConfig: net.KeepAliveConfig{Enable: true, Idle: tcpKeepIdle, Interval: tcpKeepIntvl, Count: tcpKeepCount},
	}
	tr.DialContext = d.DialContext
	tr.ForceAttemptHTTP2 = true
	tr.HTTP2 = &http.HTTP2Config{SendPingTimeout: h2PingAfter, PingTimeout: h2PingTimeout}
	return &http.Client{Transport: tr}
}
