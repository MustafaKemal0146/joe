package council

import (
	"context"

	"github.com/MustafaKemal0146/joe/internal/llm"
)

// ProgressFunc bir aşamanın canlı akış durumunu bildirir. stage persona | moderator | synthesis | verify |
// digest | answer; personaID persona ve dönem özetinde dolu, öbürlerinde boştur. Çağrı akış goroutine'inden
// gelir, hızlı dönmelidir.
type ProgressFunc func(sessionID, stage, personaID string, ev llm.StreamEvent)

// track, bağlama bu aşamanın ilerleme dinleyicisini ekler. Progress tanımlı değilse bağlam aynen döner.
func (e *Engine) track(ctx context.Context, sessionID, stage, personaID string) context.Context {
	fn := e.Progress
	if fn == nil {
		return ctx
	}
	return llm.WithProgress(ctx, func(ev llm.StreamEvent) { fn(sessionID, stage, personaID, ev) })
}
