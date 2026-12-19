package views

import (
	"bytes"
	"context"
	"strings"
	"testing"

	"portfolio/internal/portfolio"
)

func TestRenderMarkdownContentAndLinkPolicy(t *testing.T) {
	t.Parallel()

	source := strings.Join([]string{
		"Text with *italics* and **emphasis**.",
		"",
		"[Internal](/case/example), [fragment](#detail), [external](https://example.com/docs), [email](mailto:hello@example.com), and [dangerous](javascript:alert(1)).",
		"",
		"<script>alert('do not render')</script>",
	}, "\n")

	var output bytes.Buffer
	err := renderMarkdown(
		portfolio.MarkdownDocument{Source: source},
		"/portfolio",
		"article-example",
	).Render(context.Background(), &output)
	if err != nil {
		t.Fatalf("renderMarkdown() returned an error: %v", err)
	}

	html := output.String()
	assertContains(t, html, `<em>italics</em>`)
	assertContains(t, html, `<strong>emphasis</strong>`)
	assertContains(t, html, `href="/portfolio/case/example"`)
	assertContains(t, html, `href="#detail"`)
	assertContains(t, html, `href="https://example.com/docs" target="_blank" rel="noreferrer noopener"`)
	assertContains(t, html, `<span class="project-content__external-marker" aria-hidden="true"> <span class="ui-arrow ui-arrow--redirect">↑</span></span>`)
	assertContains(t, html, `class="visually-hidden"`)
	assertContains(t, html, `href="mailto:hello@example.com"`)
	assertContains(t, html, `dangerous`)
	assertNotContains(t, html, `javascript:`)
	assertNotContains(t, html, `<script>`)
}

func TestRenderMarkdownAutolinksUseTheSamePolicy(t *testing.T) {
	t.Parallel()

	var output bytes.Buffer
	err := renderMarkdown(
		portfolio.MarkdownDocument{Source: `<https://example.com/docs>`},
		"",
		"article-example",
	).Render(context.Background(), &output)
	if err != nil {
		t.Fatalf("renderMarkdown() returned an error: %v", err)
	}

	assertContains(t, output.String(), `target="_blank" rel="noreferrer noopener"`)
}

func TestArticleMarkdownTooltipsAndFootnotes(t *testing.T) {
	t.Parallel()

	document := portfolio.Document{
		Slug: "definitions", Title: "Definitions", Kind: portfolio.DocumentArticle,
		Content: portfolio.MarkdownDocument{Source: `Term[^tip-term], again[^tip-term], reference[^source], formatted[^tip-rich], long[^tip-long].

[^tip-term]: A definition with &lt;script&gt; and an é.
[^source]: A regular note.
[^tip-rich]: A note with [a link](/case/example).
[^tip-long]: ` + strings.Repeat("long ", 40)},
	}
	var output bytes.Buffer
	if err := ArticlePage(portfolio.Profile, document, "/portfolio", "https://example.com").Render(context.Background(), &output); err != nil {
		t.Fatal(err)
	}
	html := output.String()
	assertContains(t, html, `id="article-definitions-tip-1-1"`)
	assertContains(t, html, `class="markdown-tooltip__trigger" href="#article-definitions-tip-1-1" data-tooltip-inline-trigger aria-label="Ver definição" aria-describedby="article-definitions-tip-1-1-tooltip">?</a>`)
	assertContains(t, html, `aria-describedby="article-definitions-tip-1-2-tooltip"`)
	assertContains(t, html, `id="article-definitions-fn:1"`)
	assertContains(t, html, `href="#article-definitions-fnref:1" class="footnote-backref" title="Voltar à referência" role="doc-backlink"><span class="ui-arrow ui-arrow--left" aria-hidden="true">↑`+"\uFE0E"+`</span></a>`)
	const definition = `A definition with &lt;script&gt; and an é.`
	assertContains(t, html, `<span class="tooltip__description">`+definition+`</span>`)
	if count := strings.Count(html, definition); count != 2 {
		t.Errorf("definition appears %d times, want exactly two tooltips", count)
	}
	assertNotContains(t, html, `<script> and an é.`)
	for _, index := range []string{"1", "2", "3"} {
		assertContains(t, html, `href="#article-definitions-fn:`+index+`" class="footnote-ref" role="doc-noteref">`+index+`</a>`)
	}
	assertNotContains(t, html, `id="article-definitions-fn:4"`)
	assertContains(t, html, `href="/portfolio/case/example"`)
}

func TestMondoCaseRendersGNOMEDefinition(t *testing.T) {
	t.Parallel()

	project, ok := portfolio.FindProject("mondo-send")
	if !ok {
		t.Fatal("Mondó project not found")
	}
	var output bytes.Buffer
	if err := ProjectContent(project, "/portfolio").Render(context.Background(), &output); err != nil {
		t.Fatal(err)
	}
	html := output.String()
	assertContains(t, html, `GNOME<sup class="markdown-tooltip" id="case-context-tip-1-1"`)
	assertContains(t, html, `href="#case-context-tip-1-1"`)
	assertContains(t, html, `<span class="tooltip__description">Ambiente de desktop para Linux`)
	assertNotContains(t, html, `class="footnotes"`)
}

func TestResolveMarkdownLink(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name        string
		destination string
		wantHref    string
		wantAllowed bool
		wantNewTab  bool
	}{
		{name: "internal", destination: "/case/example", wantHref: "/portfolio/case/example", wantAllowed: true},
		{name: "relative", destination: "details", wantHref: "details", wantAllowed: true},
		{name: "fragment", destination: "#detail", wantHref: "#detail", wantAllowed: true},
		{name: "https", destination: "https://example.com", wantHref: "https://example.com", wantAllowed: true, wantNewTab: true},
		{name: "email", destination: "mailto:hello@example.com", wantHref: "mailto:hello@example.com", wantAllowed: true},
		{name: "javascript", destination: "javascript:alert(1)"},
		{name: "data URL", destination: "data:text/html,content"},
		{name: "protocol-relative URL", destination: "//example.com"},
		{name: "backslash", destination: `https:\\example.com`},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()
			got := resolveMarkdownLink("/portfolio", test.destination)
			if got.href != test.wantHref || got.allowed != test.wantAllowed || got.externalTab != test.wantNewTab {
				t.Errorf("resolveMarkdownLink() = %#v", got)
			}
		})
	}
}

func assertContains(t *testing.T, value, expected string) {
	t.Helper()
	if !strings.Contains(value, expected) {
		t.Errorf("output does not contain %q:\n%s", expected, value)
	}
}

func assertNotContains(t *testing.T, value, unexpected string) {
	t.Helper()
	if strings.Contains(value, unexpected) {
		t.Errorf("output contains %q:\n%s", unexpected, value)
	}
}
