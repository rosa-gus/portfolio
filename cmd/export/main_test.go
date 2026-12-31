package main

import (
	"encoding/xml"
	"errors"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"portfolio/web"
)

func TestExportCanonicalURLsServePagesWithoutRedirect(t *testing.T) {
	t.Chdir(t.TempDir())
	const origin = "https://example.com"
	const basePath = "/portfolio"
	output, err := exportSite(t.Context(), config{origin: origin, basePath: basePath, output: "public"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(output, "portfolio", "index.html")); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("subpath export must not generate legacy redirects: %v", err)
	}

	sitemap, err := os.ReadFile(filepath.Join(output, "sitemap.xml"))
	if err != nil {
		t.Fatal(err)
	}
	var urls sitemapURLSet
	if err := xml.Unmarshal(sitemap, &urls); err != nil {
		t.Fatal(err)
	}
	if len(urls.URLs) < 2 || urls.URLs[0].Location != origin+basePath+"/" {
		t.Fatalf("sitemap should include the home directory URL and case studies, got %v", urls.URLs)
	}
	notFound, err := os.ReadFile(filepath.Join(output, "404.html"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(notFound), `href="/portfolio/#case"`) ||
		!strings.Contains(string(notFound), `src="/portfolio/not-found/reticula.webm"`) ||
		!strings.Contains(string(notFound), `data-not-found-light="/portfolio/not-found/lanterna.webm"`) ||
		strings.Contains(string(sitemap), "/404.html") {
		t.Fatal("expected the 404 export to use the base path and stay out of the sitemap")
	}
	for _, name := range []string{"reticula.webm", "reticula-poster.webp", "lanterna.webm"} {
		if _, err := os.Stat(filepath.Join(output, "not-found", name)); err != nil {
			t.Errorf("missing 404 media %s: %v", name, err)
		}
	}

	server := http.StripPrefix(basePath, http.FileServer(http.Dir(output)))
	for _, entry := range urls.URLs {
		if !strings.HasPrefix(entry.Location, origin+basePath+"/") || !strings.HasSuffix(entry.Location, "/") {
			t.Errorf("sitemap URL should point to an exported directory: %s", entry.Location)
			continue
		}
		response := httptest.NewRecorder()
		server.ServeHTTP(response, httptest.NewRequest(http.MethodGet, entry.Location, nil))
		if response.Code != http.StatusOK {
			t.Errorf("%s returned HTTP %d (Location: %s)", entry.Location, response.Code, response.Header().Get("Location"))
			continue
		}
		if !strings.Contains(response.Body.String(), `<link rel="canonical" href="`+entry.Location+`">`) {
			t.Errorf("canonical tag does not match sitemap URL %s", entry.Location)
		}
	}
}

func TestRootExportRedirectsEveryLegacyPage(t *testing.T) {
	t.Chdir(t.TempDir())
	const origin = "https://rosa-gus.github.io"
	output, err := exportSite(t.Context(), config{origin: origin, output: "public"})
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(output, "sitemap.xml"))
	if err != nil {
		t.Fatal(err)
	}
	var sitemap sitemapURLSet
	if err := xml.Unmarshal(data, &sitemap); err != nil {
		t.Fatal(err)
	}
	if len(sitemap.URLs) < 2 {
		t.Fatal("expected Home and content pages")
	}
	server := http.FileServer(http.Dir(output))
	for _, entry := range sitemap.URLs {
		target, err := url.Parse(entry.Location)
		if err != nil {
			t.Fatal(err)
		}
		if strings.HasPrefix(target.Path, "/portfolio/") {
			t.Fatalf("legacy redirect leaked into sitemap: %s", entry.Location)
		}
		response := httptest.NewRecorder()
		server.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/portfolio"+target.Path+"?open=contact-card", nil))
		if response.Code != http.StatusOK {
			t.Fatalf("legacy page %s returned %d", target.Path, response.Code)
		}
		for _, want := range []string{
			`<link rel="canonical" href="` + entry.Location + `">`,
			`window.location.replace("` + entry.Location + `" + window.location.search + window.location.hash);`,
			`<a href="` + entry.Location + `">`,
		} {
			if !strings.Contains(response.Body.String(), want) {
				t.Errorf("legacy page %s missing %s", target.Path, want)
			}
		}
	}
}

func TestCopyStaticDoesNotPublishViteManifest(t *testing.T) {
	t.Parallel()

	source := fstest.MapFS{
		web.AssetManifestFilename: {Data: []byte(`{"entry":{"isEntry":true}}`)},
		"assets/app-hash.js":      {Data: []byte("export {}")},
	}
	destination := t.TempDir()
	if err := copyStatic(source, destination); err != nil {
		t.Fatalf("copyStatic() returned an error: %v", err)
	}

	output := os.DirFS(destination)
	if _, err := fs.Stat(output, web.AssetManifestFilename); err == nil {
		t.Fatal("copyStatic() published the internal Vite manifest")
	} else if !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("stat manifest: %v", err)
	}
	if _, err := fs.Stat(output, "assets/app-hash.js"); err != nil {
		t.Fatalf("copied asset is missing: %v", err)
	}
}
