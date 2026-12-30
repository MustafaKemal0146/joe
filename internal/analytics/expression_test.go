package analytics

import (
	"github.com/MustafaKemal0146/joe/internal/model"
	"github.com/MustafaKemal0146/joe/internal/store"
	"testing"
	"time"
)

func TestExpressionCounts(t *testing.T) {
	m := func(day int, text string) store.MessageRow {
		return store.MessageRow{Message: model.Message{Kind: model.KindText, TS: time.Date(2026, 1, day, 22, 0, 0, 0, time.UTC), Text: text}}
	}
	r := ExpressionCounts([]store.MessageRow{m(31, "Canım, ❤️ ❤️"), m(2, "yeter artık"), m(2, "merhaba canım"), m(2, "")}, Options{Loc: time.FixedZone("TR", 10800)})
	if len(r.Months) != 2 || r.Months[0] != (ExpressionMonth{"2026-01", 2, 1, 1}) || r.Months[1] != (ExpressionMonth{"2026-02", 1, 1, 0}) || len(r.Addresses) != 1 || r.Addresses[0].Count != 1 {
		t.Fatalf("%+v", r)
	}
}
