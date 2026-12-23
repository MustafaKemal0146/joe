package llm

import (
	"context"
	"errors"
	"fmt"
	"sync/atomic"
	"time"
)

// DefaultIdleTimeout, sağlayıcıdan hiçbir bayt gelmeden geçebilecek en uzun süredir. İstek
// gönderildiği andan itibaren işler (başlıkların gelmesini beklemek dahil) ve akıştan gelen her
// satırda (SSE yorum/canlı tutma satırları dahil) sıfırlanır. Düşünen modeller de düşünce
// parçalarını akıttığı için uzun bir yanıt bu süreye takılmaz; yalnızca gerçekten susan bir
// bağlantı kesilir.
const DefaultIdleTimeout = 120 * time.Second

// ErrIncompleteStream sağlayıcı akışı, bitiş işareti ([DONE], finish_reason ya da message_stop)
// gelmeden kapandı demektir. Yarım yanıt başarılı yanıt gibi döndürülmez.
var ErrIncompleteStream = errors.New("sağlayıcı yanıtı tamamlanmadan kesildi (akış sonu işareti gelmedi)")

// ErrIdleTimeout sağlayıcı belirlenen süre boyunca hiçbir veri göndermedi demektir.
var ErrIdleTimeout = errors.New("sağlayıcı yanıt vermeyi bıraktı")

// idleWatch, istek bağlamını sağlayıcı sustuğunda iptal eden bir zamanlayıcıdır.
type idleWatch struct {
	d      time.Duration
	timer  *time.Timer
	cancel context.CancelFunc
	fired  atomic.Bool
}

// watchIdle parent'tan türeyen ve d boyunca touch çağrılmazsa iptal edilen bir bağlam döndürür.
// d <= 0 ise DefaultIdleTimeout kullanılır. stop mutlaka çağrılmalıdır.
func watchIdle(parent context.Context, d time.Duration) (context.Context, *idleWatch) {
	if d <= 0 {
		d = DefaultIdleTimeout
	}
	ctx, cancel := context.WithCancel(parent)
	w := &idleWatch{d: d, cancel: cancel}
	w.timer = time.AfterFunc(d, func() {
		w.fired.Store(true)
		cancel()
	})
	return ctx, w
}

// touch sağlayıcıdan veri geldiğini bildirir ve süreyi baştan başlatır.
func (w *idleWatch) touch() {
	if !w.fired.Load() {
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
