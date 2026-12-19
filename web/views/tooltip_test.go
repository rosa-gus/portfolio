package views

import (
	"bytes"
	"context"
	"testing"
)

func TestTooltipDescriptionWithoutTitle(t *testing.T) {
	var output bytes.Buffer
	if err := Tooltip("duotone-definition", "", "An image made with two colors.").Render(context.Background(), &output); err != nil {
		t.Fatal(err)
	}
	html := output.String()
	assertContains(t, html, `role="tooltip" id="duotone-definition"`)
	assertContains(t, html, `<span class="tooltip__description">An image made with two colors.</span>`)
	assertNotContains(t, html, `class="tooltip__title"`)
}
