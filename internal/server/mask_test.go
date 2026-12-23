package server

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/MustafaKemal0146/joe/internal/council"
	"github.com/MustafaKemal0146/joe/internal/llm"
)

// Varsayılan: maskeleme kapalı, metin olduğu gibi gider ve plan bunu açıkça bildirir.
func TestCouncilDefaultIsUnmasked(t *testing.T) {
	_, h, _, me, _ := councilFixture(t)
	pl := plan(t, h, map[string]any{"subject_id": me.ID, "persona_ids": []string{"freud"}, "goal": "Beni 0532 111 22 33 ara."})
	prev, _ := pl["preview"].(string)
	if pl["masked"] != false {
		t.Fatalf("varsayılan maskesiz olmalı: masked=%v", pl["masked"])
	}
	if !strings.Contains(prev, "0532 111 22 33") || !strings.Contains(prev, "Ayşe") || strings.Contains(prev, "[TEL-") || strings.Contains(prev, "[AD-") {
		t.Fatalf("maskesiz önizleme ham olmalı:\n%.600s", prev)
	}
	if pl["mask_report"] != nil {
		t.Fatalf("maskesizde maske raporu olmamalı: %v", pl["mask_report"])
	}
}

// Düğme açıkken adlar, @hesaplar, telefon ve kartlar etiketlenir.
func TestCouncilMaskedReplacesNamesHandlesPhonesCards(t *testing.T) {
	_, h, _, me, _ := councilFixture(t)
	goal := "Ayşe neden @ayse.k hesabından yazıyor? 0532-111-22-33 ve 4111 1111 1111 1111 de var."
	pl := plan(t, h, map[string]any{"subject_id": me.ID, "persona_ids": []string{"freud"}, "goal": goal, "mask": true})
	prev, _ := pl["preview"].(string)
	if pl["masked"] != true {
		t.Fatalf("masked=true olmalı: %v", pl["masked"])
	}
	for _, leak := range []string{"Ayşe", "ayse.k", "111-22-33", "4111 1111"} {
		if strings.Contains(prev, leak) {
			t.Fatalf("%q sızdı:\n%.800s", leak, prev)
		}
	}
	for _, tag := range []string{"[AD-", "[HESAP-", "[TEL-", "[KART-"} {
		if !strings.Contains(prev, tag) {
			t.Fatalf("%s etiketi bekleniyordu:\n%.800s", tag, prev)
		}
	}
	rep, _ := pl["mask_report"].(map[string]any)
	if rep["AD"] == nil || rep["KART"] == nil {
		t.Fatalf("maske raporu yeni türleri saymalı: %v", rep)
	}
}

// Maskesiz plana verilen onay, maskeli başlatmada kullanılamaz (onay gösterilen metne bağlıdır).
func TestApprovalIsBoundToMaskChoice(t *testing.T) {
	_, h, _, me, _ := councilFixture(t)
	body := map[string]any{"subject_id": me.ID, "persona_ids": []string{"freud"}}
	pl := plan(t, h, body)
	body["approval_id"] = pl["approval_id"]
	body["mask"] = true
	if rec := do(h, "POST", "/api/council", body, nil); rec.Code != 409 {
		t.Fatalf("maske seçimi değişince onay reddedilmeli: %d %s", rec.Code, rec.Body)
	}
}

// echoAD persona çıktısına paketteki ilk [AD-n] etiketini koyar: model yer tutucuyla cevap verir.
type echoAD struct{ fakeLLM }

func (e *echoAD) Complete(ctx context.Context, system, user string, max int) (string, llm.Usage, error) {
	out, u, err := e.fakeLLM.Complete(ctx, system, user, max)
	tag := "[AD-1]"
	if i := strings.Index(user, "[AD-"); i >= 0 {
		if j := strings.Index(user[i:], "]"); j > 0 {
			tag = user[i : i+j+1]
		}
	}
	return strings.Replace(out, "Mesajlaşma akşam saatlerinde yoğun.", tag+" akşam saatlerinde yazıyor.", 1), u, err
}

// Maskeli oturumun çıktısı yerel arayüzde gerçek adla görünür; kayıt ve sağlayıcıya giden metin maskeli kalır.
func TestMaskedOutputsAreUnmaskedOnlyForDisplay(t *testing.T) {
	srv, h, _, me, _ := councilFixture(t)
	e := &echoAD{}
	srv.CallerFactory = func(provider, model string) (council.Caller, error) { return e, nil }
	body := map[string]any{"subject_id": me.ID, "persona_ids": []string{"freud"}, "mask": true}
	pl := plan(t, h, body)
	body["approval_id"] = pl["approval_id"]
	rec := do(h, "POST", "/api/council", body, nil)
	if rec.Code != 202 {
		t.Fatalf("başlatma: %d %s", rec.Code, rec.Body)
	}
	var st struct{ ID string }
	json.Unmarshal(rec.Body.Bytes(), &st)
	srv.WaitCouncil()

	sess, err := srv.Store.Council(st.ID)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(sess.PackText, "Ayşe") {
		t.Fatal("kayıtlı paket metni maskeli olmalı")
	}
	raw, _ := srv.Store.Outputs(st.ID)
	stored := ""
	for _, o := range raw {
		stored += string(o.Output)
	}
	if !strings.Contains(stored, "[AD-") {
		t.Fatalf("kayıtlı çıktı maskeli kalmalı: %s", stored)
	}

	rec = do(h, "GET", "/api/council/"+st.ID, nil, nil)
	if rec.Code != 200 {
		t.Fatalf("get: %d", rec.Code)
	}
	shown := rec.Body.String()
	if strings.Contains(shown, "[AD-") || !strings.Contains(shown, "Ayşe akşam saatlerinde yazıyor") {
		t.Fatalf("arayüze giden çıktı geri çözülmeli: %.600s", shown)
	}
	rec = do(h, "GET", "/api/council/"+st.ID+"/report.md", nil, nil)
	if strings.Contains(rec.Body.String(), "[AD-") {
		t.Fatalf("rapor da geri çözülmeli: %.400s", rec.Body.String())
	}
}
