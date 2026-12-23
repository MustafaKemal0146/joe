package mask

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestNamesAndPartsShareOnePlaceholder(t *testing.T) {
	m := New()
	m.AddNames("Ayşe Kaya", "Ben")
	got := m.Apply("Ayşe Kaya dün yazdı. Ayşe'nin sesi yorgundu, Kaya ailesi de oradaydı. Ben de geldim.")
	if strings.Contains(got, "Ayşe") || strings.Contains(got, "Kaya") {
		t.Fatalf("ad sızdı: %s", got)
	}
	if strings.Count(got, "[AD-1]") != 3 || strings.Contains(got, "[AD-2]") {
		t.Fatalf("tam ad ve parçaları aynı yer tutucuyu almalı: %s", got)
	}
	if !strings.Contains(got, "Ben de geldim") {
		t.Fatalf("\"Ben\" sıradan sözcük olarak kalmalı: %s", got)
	}
	if UnmaskWith(m.Table(), "[AD-1] geldi") != "Ayşe Kaya geldi" {
		t.Fatal("geri çözme tam adı vermeli")
	}
}

func TestNamesRespectCaseAndWordBoundary(t *testing.T) {
	m := New()
	m.AddNames("Can Yılmaz")
	got := m.Apply("Can geldi ama hiç canı yoktu, can sıkıntısı. Cankurtaran da yoktu.")
	if !strings.HasPrefix(got, "[AD-1] geldi") {
		t.Fatalf("büyük harfli ad maskelenmeli: %s", got)
	}
	for _, keep := range []string{"canı", "can sıkıntısı", "Cankurtaran"} {
		if !strings.Contains(got, keep) {
			t.Fatalf("%q sözcüğü bozulmamalı: %s", keep, got)
		}
	}
}

func TestMentionsMaskedButAppTagsKept(t *testing.T) {
	m := New()
	m.KeepMentions("jung")
	got := m.Apply("@ayse.kaya. ile @Mehmet_34 konuştu; @jung ne der? e-posta x@y.com")
	if strings.Contains(got, "ayse.kaya") || strings.Contains(got, "Mehmet_34") {
		t.Fatalf("@hesap sızdı: %s", got)
	}
	if !strings.Contains(got, "@jung") {
		t.Fatalf("mercek etiketi korunmalı: %s", got)
	}
	if !strings.Contains(got, "[HESAP-1].") {
		t.Fatalf("cümle sonu noktası korunmalı: %s", got)
	}
	if !strings.Contains(got, "[EPOSTA-1]") {
		t.Fatalf("e-posta e-posta olarak maskelenmeli: %s", got)
	}
}

func TestCardNeedsLuhn(t *testing.T) {
	got := New().Apply("kart 4111 1111 1111 1111 ve 4111-1111-1111-1112")
	if strings.Contains(got, "4111 1111 1111 1111") || !strings.Contains(got, "[KART-1]") {
		t.Fatalf("geçerli kart maskelenmeli: %s", got)
	}
	if !strings.Contains(got, "4111-1111-1111-1112") {
		t.Fatalf("sağlaması tutmayan sayı kalmalı: %s", got)
	}
}

func TestDashedPhoneMaskedDatesKept(t *testing.T) {
	m := New()
	for _, s := range []string{"+90 (532) 123-45-67", "0532-123-45-67", "0 532 123 45 67"} {
		if out := m.Apply("ara " + s); !strings.Contains(out, "[TEL-") {
			t.Errorf("telefon maskelenmedi %q → %q", s, out)
		}
	}
	for _, keep := range []string{"12.05.2024 tarihinde", "2024-05-12 tarihinde 3 kişi", "12/05/2024"} {
		if got := New().Apply(keep); got != keep {
			t.Errorf("tarih bozulmamalı: %q → %q", keep, got)
		}
	}
}

func TestUnmaskJSONEscapesValues(t *testing.T) {
	m := New()
	m.AddNames(`Ali "Deli" Veli`)
	doc, _ := json.Marshal(map[string]string{"text": m.Apply(`Ali "Deli" Veli aradı`)})
	back := UnmaskJSON(m.Table(), doc)
	var v map[string]string
	if err := json.Unmarshal(back, &v); err != nil {
		t.Fatalf("geri çözülen JSON bozuldu: %v %s", err, back)
	}
	if v["text"] != `Ali "Deli" Veli aradı` {
		t.Fatalf("geri çözme yanlış: %q", v["text"])
	}
}

func TestNilAndEmptyTablesAreNoOps(t *testing.T) {
	if UnmaskWith(nil, "[AD-1]") != "[AD-1]" || string(UnmaskJSON(nil, []byte(`{"a":1}`))) != `{"a":1}` {
		t.Fatal("boş tablo metni değiştirmemeli")
	}
}
