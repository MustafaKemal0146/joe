package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"regexp"
	"strings"
	"testing"
)

func TestSiteListsArePinnedToACommitAndChecksum(t *testing.T) {
	commit, sum := regexp.MustCompile(`^[0-9a-f]{40}$`), regexp.MustCompile(`^[0-9a-f]{64}$`)
	for _, sl := range siteLists {
		if !commit.MatchString(sl.Commit) || !sum.MatchString(sl.SHA256) {
			t.Errorf("%s sabitlenmemiş: commit=%q özet=%q", sl.ID, sl.Commit, sl.SHA256)
		}
		u := sl.URL()
		if !strings.HasPrefix(u, "https://raw.githubusercontent.com/"+sl.Repo+"/"+sl.Commit+"/") || strings.Contains(u, "/main/") || strings.Contains(u, "/master/") {
			t.Errorf("%s adresi değişmez sürüme işaret etmeli: %s", sl.ID, u)
		}
	}
	srv, h := newServer(t)
	srv.DataDir = t.TempDir()
	if exp := srv.expectedSum(siteLists[0]); exp != siteLists[0].SHA256 {
		t.Fatalf("resmî adreste sabit özet beklenir: %q", exp)
	}
	var out struct {
		Lists []struct {
			ID, Source, Version string
		}
	}
	json.Unmarshal(do(h, "GET", "/api/osint/sites", nil, nil).Body.Bytes(), &out)
	for i, l := range out.Lists {
		if l.Source != siteLists[i].URL() || l.Version != siteLists[i].Commit[:12] {
			t.Errorf("liste durumu sürümü göstermeli: %+v", l)
		}
	}
}

func TestSiteListWithWrongChecksumIsRejectedAndLocalListKept(t *testing.T) {
	srv, h, site := osintFixture(t)
	body, _ := http.Get(site.URL + "/list.json")
	raw := make([]byte, 0, 4096)
	buf := make([]byte, 4096)
	for {
		n, err := body.Body.Read(buf)
		raw = append(raw, buf[:n]...)
		if err != nil {
			break
		}
	}
	body.Body.Close()

	srv.OSINTListSums = map[string]string{"wmn": sha256Hex(string(raw))}
	if rec := do(h, "POST", "/api/osint/sites/update", nil, nil); rec.Code != 200 {
		t.Fatalf("doğru özet kabul edilmeli: %d %s", rec.Code, rec.Body)
	}
	before, _ := os.ReadFile(srv.siteListPath("wmn"))

	srv.OSINTListSums["wmn"] = strings.Repeat("0", 64)
	rec := do(h, "POST", "/api/osint/sites/update", nil, nil)
	if rec.Code != 502 || !strings.Contains(rec.Body.String(), "sabitlenen sürümle eşleşmiyor") {
		t.Fatalf("yanlış özet reddedilmeli: %d %s", rec.Code, rec.Body)
	}
	after, _ := os.ReadFile(srv.siteListPath("wmn"))
	if string(before) != string(after) || len(after) == 0 {
		t.Fatal("reddedilen indirme yerel listeyi değiştirmemeli")
	}
}

func TestProfileScanUsesSmallPerPageLimits(t *testing.T) {
	srv, _ := newServer(t)
	p, l := srv.profileFetcher(), srv.listFetcher()
	if p.MaxBytes > 1<<20 || p.Timeout > profileTimeout || p.MaxBytes >= l.MaxBytes {
		t.Fatalf("profil sınırı küçük olmalı: profil %d/%v, liste %d/%v", p.MaxBytes, p.Timeout, l.MaxBytes, l.Timeout)
	}
	if int64(scanConcurrency)*p.MaxBytes > 16<<20 {
		t.Fatalf("aynı anda tutulabilecek sayfa belleği sınırlı olmalı: %d", int64(scanConcurrency)*p.MaxBytes)
	}
}

// Çok büyük bir profil sayfası taramayı bozmaz: ilk 1 MB okunur, işaret orada varsa hesap bulunur, gerisi atılır.
func TestHugeProfilePageIsReadOnlyUpToTheLimit(t *testing.T) {
	srv, h := newServer(t)
	site := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/list.json":
			w.Write([]byte(`{"sites":[{"name":"Dev","uri_check":"http://` + r.Host + `/u/{account}","e_code":200,"e_string":"profil","m_code":404,"cat":"social"}]}`))
		case "/u/ayse":
			w.Write([]byte("profil "))
			chunk := []byte(strings.Repeat("x", 64<<10))
			for i := 0; i < 160; i++ { // 10 MB
				if _, err := w.Write(chunk); err != nil {
					return
				}
			}
		default:
			http.Error(w, "yok", 404)
		}
	}))
	defer site.Close()
	srv.DataDir = t.TempDir()
	srv.OSINTListURL = site.URL + "/list.json"
	srv.OSINTPolicy = func(a netip.Addr) bool { return a.IsLoopback() }
	if rec := do(h, "POST", "/api/osint/sites/update", nil, nil); rec.Code != 200 {
		t.Fatalf("liste: %d %s", rec.Code, rec.Body)
	}
	rec := do(h, "POST", "/api/osint/runs", map[string]any{"username": "ayse", "acknowledge": true}, nil)
	var started struct{ ID string }
	json.Unmarshal(rec.Body.Bytes(), &started)
	got := waitRun(t, srv, h, started.ID)
	run := got["run"].(map[string]any)
	if run["status"] != "done" || run["found"].(float64) != 1 {
		t.Fatalf("büyük sayfa: %v", run)
	}
}
