// Package mask, LLM sağlayıcısına gitmeden önce kişisel tanımlayıcıları tutarlı yer
// tutuculara çevirir ([TEL-1], [EPOSTA-2]…). Aynı değer her yerde aynı yer tutucuyu alır;
// geri çözme tablosu yalnızca bellekte ve yerelde kalır.
package mask

import (
	"encoding/json"
	"fmt"
	"net/netip"
	"regexp"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Kind maskelenen değerin türüdür.
type Kind string

const (
	Email  Kind = "EPOSTA"
	Phone  Kind = "TEL"
	IP     Kind = "IP"
	Geo    Kind = "KONUM"
	IBAN   Kind = "IBAN"
	TCKN   Kind = "TCKN"
	Handle Kind = "HESAP"
	// Name kişi adlarıdır (gönderen adları ve AddNames ile bildirilen adlar).
	Name Kind = "AD"
	// Card Luhn sağlaması tutan kart numaralarıdır.
	Card Kind = "KART"
)

// AllKinds varsayılan olarak açık olan türlerdir.
var AllKinds = []Kind{Email, Phone, IP, Geo, IBAN, TCKN, Handle, Name, Card}

// Masker tek bir gönderim için tutarlı maskeleme yapar. Eşzamanlı kullanılmaz.
type Masker struct {
	enabled map[Kind]bool
	byValue map[string]string // "KIND|değer" → yer tutucu
	table   map[string]string // yer tutucu → değer
	counts  map[Kind]int
	// names aranacak ad parçası → kişinin tam adı. Parçalar uzundan kısaya denenir.
	names map[string]string
	// keepMentions maskelenmeyecek @adlar (ör. uygulamanın kendi @mercek etiketleri), küçük harfle.
	keepMentions map[string]bool
}

// KeepMentions verilen @adları maskelemez (ör. "@jung" gibi mercek etiketleri kişi hesabı değildir).
func (m *Masker) KeepMentions(names ...string) {
	if m.keepMentions == nil {
		m.keepMentions = map[string]bool{}
	}
	for _, n := range names {
		m.keepMentions[strings.ToLower(strings.TrimPrefix(n, "@"))] = true
	}
}

// New belirtilen türler için bir Masker üretir; boşsa tümü açıktır.
func New(kinds ...Kind) *Masker {
	if len(kinds) == 0 {
		kinds = AllKinds
	}
	m := &Masker{enabled: map[Kind]bool{}, byValue: map[string]string{}, table: map[string]string{}, counts: map[Kind]int{}, names: map[string]string{}}
	for _, k := range kinds {
		m.enabled[k] = true
	}
	return m
}

func (m *Masker) placeholder(k Kind, value string) string {
	key := string(k) + "|" + value
	if p, ok := m.byValue[key]; ok {
		return p
	}
	m.counts[k]++
	p := fmt.Sprintf("[%s-%d]", k, m.counts[k])
	m.byValue[key] = p
	m.table[p] = value
	return p
}

var (
	reEmail  = regexp.MustCompile(`[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}`)
	reHandle = regexp.MustCompile(`(?i)\b((?:https?://)?(?:www\.)?(?:instagram\.com|twitter\.com|x\.com|tiktok\.com/@?|facebook\.com|github\.com|gitlab\.com)/)(?:_u/)?([A-Za-z0-9._]{2,40})`)
	reIPv4   = regexp.MustCompile(`\b(?:\d{1,3}\.){3}\d{1,3}\b`)
	reIPv6   = regexp.MustCompile(`(?i)\b(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{1,4}\b|\b(?:[0-9a-f]{1,4}:){1,7}:(?:[0-9a-f]{1,4})?\b`)
	reGeo    = regexp.MustCompile(`[-+]?\d{1,2}\.\d{4,}\s*,\s*[-+]?\d{1,3}\.\d{4,}`)
	reIBAN   = regexp.MustCompile(`\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,4})?\b`)
	reTCKN   = regexp.MustCompile(`\b[1-9]\d{10}\b`)
	rePhone  = regexp.MustCompile(`(?:\+|00)?\d[\d\s().\-]{7,17}\d`)
	// reDottedDate yalnızca noktalı ya da eğik çizgili tarihtir (12.05.2024, 2024/05/12). Tireli
	// "123-45-67" telefonlarda çok yaygın olduğu için tarih sayılmaz.
	reDottedDate = regexp.MustCompile(`\d{1,4}[./]\d{1,2}[./]\d{2,4}`)
	reISODate    = regexp.MustCompile(`(?:19|20)\d{2}-\d{1,2}-\d{1,2}`)
	reCard       = regexp.MustCompile(`\b\d(?:[ \-]?\d){12,18}\b`)
	// reMention metin içindeki @kullanıcıadı'dır (e-postalar önce maskelendiği için onlarla karışmaz).
	reMention = regexp.MustCompile(`(^|[^\pL\pN_@./])@([A-Za-z0-9._]{2,30})`)
)

// nameStop tek başına ad olarak bildirilse bile maskelenmeyen yaygın sözcüklerdir (ör. WhatsApp'ta
// "Ben" görünen sahip). Yanlışlıkla sıradan cümle başlarını maskelemesin diye.
var nameStop = map[string]bool{"ben": true, "sen": true, "biz": true, "siz": true, "onlar": true, "instagram user": true, "kullanıcı": true, "me": true, "you": true}

// AddNames maskelenecek kişi adlarını bildirir. Tam ad ve en az 3 harfli her ad parçası (yalnızca
// büyük harfle başlıyorsa) aranır; hepsi aynı kişinin tek yer tutucusuna çevrilir. Eşleşme büyük/küçük
// harfe duyarlıdır ve sözcük sınırı ister ("Ayşe'nin" maskelenir, küçük harfli "can" sözcüğü maskelenmez).
func (m *Masker) AddNames(names ...string) {
	for _, n := range names {
		full := strings.Join(strings.Fields(n), " ")
		if full == "" || nameStop[strings.ToLower(full)] || strings.HasPrefix(full, "[") {
			continue
		}
		if _, ok := m.names[full]; !ok {
			m.names[full] = full
		}
		parts := strings.Fields(full)
		if len(parts) < 2 {
			continue
		}
		for _, p := range parts {
			r := []rune(p)
			if len(r) < 3 || !unicode.IsUpper(r[0]) || nameStop[strings.ToLower(p)] {
				continue
			}
			if _, ok := m.names[p]; !ok {
				m.names[p] = full
			}
		}
	}
}

func isWordRune(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) || r == '_' }

// applyNames bildirilen adları sözcük sınırına bakarak yer tutucuya çevirir.
func (m *Masker) applyNames(text string) string {
	if len(m.names) == 0 {
		return text
	}
	keys := make([]string, 0, len(m.names))
	for k := range m.names {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		if len(keys[i]) != len(keys[j]) {
			return len(keys[i]) > len(keys[j])
		}
		return keys[i] < keys[j]
	})
	for _, k := range keys {
		var b strings.Builder
		rest := text
		changed := false
		for {
			i := strings.Index(rest, k)
			if i < 0 {
				break
			}
			before, _ := utf8.DecodeLastRuneInString(rest[:i])
			after, _ := utf8.DecodeRuneInString(rest[i+len(k):])
			okBefore := i == 0 || !isWordRune(before)
			okAfter := i+len(k) == len(rest) || !isWordRune(after)
			b.WriteString(rest[:i])
			if okBefore && okAfter {
				b.WriteString(m.placeholder(Name, m.names[k]))
				changed = true
			} else {
				b.WriteString(k)
			}
			rest = rest[i+len(k):]
		}
		if changed {
			b.WriteString(rest)
			text = b.String()
		}
	}
	return text
}

func luhnValid(d string) bool {
	if len(d) < 13 || len(d) > 19 {
		return false
	}
	sum, alt := 0, false
	for i := len(d) - 1; i >= 0; i-- {
		v := int(d[i] - '0')
		if alt {
			v *= 2
			if v > 9 {
				v -= 9
			}
		}
		sum += v
		alt = !alt
	}
	return sum%10 == 0
}

func digitsOf(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func tcknValid(d string) bool {
	if len(d) != 11 || d[0] == '0' {
		return false
	}
	var odd, even, sum int
	for i := 0; i < 9; i++ {
		v := int(d[i] - '0')
		sum += v
		if i%2 == 0 {
			odd += v
		} else {
			even += v
		}
	}
	d10 := (((odd*7)-even)%10 + 10) % 10
	sum += int(d[9] - '0')
	return d10 == int(d[9]-'0') && sum%10 == int(d[10]-'0')
}

func ibanValid(s string) bool {
	s = strings.ReplaceAll(s, " ", "")
	if len(s) < 15 || len(s) > 34 {
		return false
	}
	r := s[4:] + s[:4]
	rem := 0
	for _, c := range r {
		var v int
		switch {
		case c >= '0' && c <= '9':
			v = int(c - '0')
			rem = (rem*10 + v) % 97
		case c >= 'A' && c <= 'Z':
			v = int(c-'A') + 10
			rem = (rem*100 + v) % 97
		default:
			return false
		}
	}
	return rem == 1
}

func publicOrAny(s string) bool {
	_, err := netip.ParseAddr(s)
	return err == nil
}

// Apply metindeki tanımlayıcıları maskeler.
func (m *Masker) Apply(text string) string {
	if m.enabled[Email] {
		text = reEmail.ReplaceAllStringFunc(text, func(s string) string { return m.placeholder(Email, strings.ToLower(s)) })
	}
	if m.enabled[Handle] {
		text = reHandle.ReplaceAllStringFunc(text, func(s string) string {
			sub := reHandle.FindStringSubmatch(s)
			return sub[1] + m.placeholder(Handle, strings.ToLower(sub[2]))
		})
		text = reMention.ReplaceAllStringFunc(text, func(s string) string {
			sub := reMention.FindStringSubmatch(s)
			user := strings.TrimRight(sub[2], ".")
			tail := sub[2][len(user):]
			if m.keepMentions[strings.ToLower(user)] {
				return s
			}
			return sub[1] + m.placeholder(Handle, strings.ToLower(user)) + tail
		})
	}
	if m.enabled[Card] {
		text = reCard.ReplaceAllStringFunc(text, func(s string) string {
			if d := digitsOf(s); luhnValid(d) {
				return m.placeholder(Card, d)
			}
			return s
		})
	}
	if m.enabled[Geo] {
		text = reGeo.ReplaceAllStringFunc(text, func(s string) string { return m.placeholder(Geo, strings.Join(strings.Fields(s), "")) })
	}
	if m.enabled[IP] {
		text = reIPv4.ReplaceAllStringFunc(text, func(s string) string {
			if publicOrAny(s) {
				return m.placeholder(IP, s)
			}
			return s
		})
		text = reIPv6.ReplaceAllStringFunc(text, func(s string) string {
			if publicOrAny(s) {
				return m.placeholder(IP, strings.ToLower(s))
			}
			return s
		})
	}
	if m.enabled[IBAN] {
		text = reIBAN.ReplaceAllStringFunc(text, func(s string) string {
			if ibanValid(s) {
				return m.placeholder(IBAN, strings.ReplaceAll(s, " ", ""))
			}
			return s
		})
	}
	if m.enabled[TCKN] {
		text = reTCKN.ReplaceAllStringFunc(text, func(s string) string {
			if tcknValid(s) {
				return m.placeholder(TCKN, s)
			}
			return s
		})
	}
	if m.enabled[Phone] {
		text = replaceWithContext(text, rePhone, func(s, before, after string) string {
			d := digitsOf(s)
			if len(d) < 10 || len(d) > 15 || reDottedDate.MatchString(s) || reISODate.MatchString(s) || strings.Contains(s, ":") ||
				strings.HasPrefix(after, ":") || strings.HasSuffix(before, ":") {
				return s
			}
			// Biçimlendirilmemiş uzun sayılar (zaman damgası, kimlik) telefon sayılmaz:
			// ya ayırıcı içermeli ya da + / 0 / 90 ile başlamalı.
			plain := strings.Trim(s, " ")
			if !strings.ContainsAny(plain, " ()-.+") && !(strings.HasPrefix(d, "0") || strings.HasPrefix(d, "90") || strings.HasPrefix(d, "5")) {
				return s
			}
			lead, trail := s[:len(s)-len(strings.TrimLeft(s, " "))], s[len(strings.TrimRight(s, " ")):]
			return lead + m.placeholder(Phone, d) + trail
		})
	}
	if m.enabled[Name] {
		text = m.applyNames(text)
	}
	return text
}

// Unmask yer tutucuları orijinal değerlere çevirir (yalnızca yerelde, arayüz için).
func (m *Masker) Unmask(text string) string {
	if len(m.table) == 0 {
		return text
	}
	keys := make([]string, 0, len(m.table))
	for k := range m.table {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool { return len(keys[i]) > len(keys[j]) })
	pairs := make([]string, 0, len(keys)*2)
	for _, k := range keys {
		pairs = append(pairs, k, m.table[k])
	}
	return strings.NewReplacer(pairs...).Replace(text)
}

// Table yer tutucu → özgün değer tablosunun bir kopyasıdır. Yalnızca yerelde (arayüzde geri çözmek
// için) saklanır; sağlayıcıya asla gönderilmez.
func (m *Masker) Table() map[string]string {
	out := make(map[string]string, len(m.table))
	for k, v := range m.table {
		out[k] = v
	}
	return out
}

// UnmaskWith verilen tabloyla metindeki yer tutucuları özgün değerlere çevirir.
func UnmaskWith(table map[string]string, text string) string {
	if len(table) == 0 {
		return text
	}
	return (&Masker{table: table}).Unmask(text)
}

// UnmaskJSON bir JSON belgesindeki yer tutucuları, değerleri JSON dizesi içinde güvenle kaçışlayarak
// geri çevirir (ör. adda tırnak varsa belge bozulmaz).
func UnmaskJSON(table map[string]string, doc []byte) []byte {
	if len(table) == 0 || len(doc) == 0 {
		return doc
	}
	esc := make(map[string]string, len(table))
	for k, v := range table {
		b, _ := json.Marshal(v)
		esc[k] = string(b[1 : len(b)-1])
	}
	return []byte(UnmaskWith(esc, string(doc)))
}

// Report hangi türden kaç farklı değerin maskelendiğini döndürür.
func (m *Masker) Report() map[Kind]int {
	out := map[Kind]int{}
	for k, v := range m.counts {
		out[k] = v
	}
	return out
}

// replaceWithContext eşleşmenin önündeki ve sonundaki karakteri de görerek değiştirir.
func replaceWithContext(text string, re *regexp.Regexp, f func(match, before, after string) string) string {
	idx := re.FindAllStringIndex(text, -1)
	if len(idx) == 0 {
		return text
	}
	var b strings.Builder
	last := 0
	for _, ix := range idx {
		b.WriteString(text[last:ix[0]])
		b.WriteString(f(text[ix[0]:ix[1]], text[:ix[0]], text[ix[1]:]))
		last = ix[1]
	}
	b.WriteString(text[last:])
	return b.String()
}
