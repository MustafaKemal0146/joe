package analytics

import (
	"fmt"
	"sort"

	"github.com/MustafaKemal0146/joe/internal/model"
	"github.com/MustafaKemal0146/joe/internal/store"
)

type ExpressionMonth struct {
	Month    string `json:"month"`
	Total    int    `json:"total"`
	Warm     int    `json:"warm"`
	Conflict int    `json:"conflict"`
}
type Expressions struct {
	Weeks     []Count           `json:"weeks"`
	Months    []ExpressionMonth `json:"months"`
	Addresses []Count           `json:"addresses"`
}

// Yalnızca yerel profil görünümünde kullanılır. İlk sözcük olası hitaptır.
func ExpressionCounts(msgs []store.MessageRow, opt Options) Expressions {
	weeks := map[string]int{}
	byMonth := map[string]ExpressionMonth{}
	addresses := map[string]int{}
	loc := opt.loc()
	for _, m := range msgs {
		y, w := m.TS.In(loc).ISOWeek()
		weeks[fmt.Sprintf("%04d · %02d", y, w)]++
		if (m.Kind != model.KindText && m.Kind != model.KindShare) || m.Text == "" {
			continue
		}
		k := m.TS.In(loc).Format("2006-01")
		x := byMonth[k]
		x.Month = k
		x.Total++
		if affectionIn(m.Text) {
			x.Warm++
		}
		if conflictIn(m.Text) {
			x.Conflict++
		}
		byMonth[k] = x
		switch w := firstWord(m.Text); w {
		case "canim", "askim", "hayatim", "tatlim", "sevgilim", "kanka", "kardesim", "abi", "abla", "dostum", "hocam", "anne", "baba", "bebegim", "guzelim", "arkadasim":
			addresses[w]++
		}
	}
	out := Expressions{Addresses: top(addresses, 12)}
	for k, n := range weeks {
		out.Weeks = append(out.Weeks, Count{Key: k, Count: n})
	}
	sort.Slice(out.Weeks, func(i, j int) bool { return out.Weeks[i].Key < out.Weeks[j].Key })
	for _, x := range byMonth {
		out.Months = append(out.Months, x)
	}
	sort.Slice(out.Months, func(i, j int) bool { return out.Months[i].Month < out.Months[j].Month })
	return out
}
