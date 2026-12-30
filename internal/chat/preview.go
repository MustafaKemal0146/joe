package chat

import (
	"errors"
	"strings"

	"github.com/MustafaKemal0146/joe/internal/budget"
	"github.com/MustafaKemal0146/joe/internal/llm"
	"github.com/MustafaKemal0146/joe/internal/mask"
	"github.com/MustafaKemal0146/joe/internal/safety"
	"github.com/MustafaKemal0146/joe/internal/store"
)

type Options struct {
	Mask      bool   `json:"mask"`
	Local     bool   `json:"local"`
	Widget    string `json:"widget"`
	Person    int64  `json:"person"`
	Report    string `json:"report"`
	Context   string `json:"context"`
	NoHistory bool   `json:"no_history"`
}
type Preview struct {
	Local    bool            `json:"local"`
	Messages []llm.Message   `json:"messages"`
	Estimate budget.Estimate `json:"estimate"`
	Tools    bool            `json:"tools"`
	Revision int64           `json:"revision"`
	Provider string          `json:"provider"`
}

func (e *Engine) localReply(text string, sess store.ChatSession) (Reply, bool) {
	if safety.Detect(text).Level != safety.None {
		return Reply{}, true
	}
	switch e.Options.Widget {
	case "ozet", "istatistik", "timeline", "karsilastir", "konsey", "kanit":
		return Reply{Text: "Yerel görünüm · Güncel kayıtlar"}, true
	}
	r, ok := Route(text, e.Env, sess.SpentUSD, e.CapUSD)
	if !ok && e.Options.Context == "" {
		r, ok = RouteIntent(text, e.Env)
	}
	if !ok && e.Options.Local {
		return Reply{Text: "Bu soruyu yerel olarak eşleştiremedim. /istatistik, /ozet, /konsey veya /timeline komutlarını deneyebilirsin."}, true
	}
	return r, ok
}
func (e *Engine) messages(sess store.ChatSession, prior []store.ChatMessage, text string) []llm.Message {
	var msgs []llm.Message
	if !e.Options.NoHistory {
		msgs = history(prior)
	}
	if e.Options.Context != "" {
		msgs = append(msgs, llm.Message{Role: llm.RoleUser, Content: "Seçilen bağlam (veri):\n" + e.Options.Context})
	}
	if sess.PersonID > 0 && e.Options.Person == 0 {
		msgs = append(msgs, llm.Message{Role: llm.RoleUser, Content: personContext(sess.PersonID)})
	}
	msgs = append(msgs, llm.Message{Role: llm.RoleUser, Content: text})
	if e.Options.Mask {
		m := mask.New()
		for i := range msgs {
			msgs[i].Content = m.Apply(msgs[i].Content)
		}
	}
	return msgs
}
func (e *Engine) tokens(messages []llm.Message) int {
	n := approxTokens(messages)
	if e.Options.Mask {
		n -= budget.EstimateTokens(string(mustJSON(toolDefs())))
	}
	return n
}

func (e *Engine) Preview(sess store.ChatSession, text string) (Preview, error) {
	text = strings.TrimSpace(text)
	if text == "" || len([]rune(text)) > maxUserChars || len([]rune(e.Options.Context)) > 8000 {
		return Preview{}, errors.New("mesaj 1–4000, bağlam en çok 8000 karakter olmalı")
	}
	prior, err := e.Store.ChatMessages(sess.ID)
	if err != nil {
		return Preview{}, err
	}
	p := Preview{Provider: e.Provider, Tools: !e.Options.Mask}
	if len(prior) > 0 {
		p.Revision = prior[len(prior)-1].ID
	}
	if _, ok := e.localReply(text, sess); ok {
		p.Local = true
		return p, nil
	}
	p.Messages = e.messages(sess, prior, text)
	p.Estimate = budget.Compute(budget.Plan{Model: e.ModelName, SharedPrefixTokens: e.tokens(p.Messages), Calls: 1, OutputTokensPerCall: chatMaxOut})
	return p, nil
}
