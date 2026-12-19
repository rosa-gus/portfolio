package views

import (
	"context"
	"html"
	"net/url"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/a-h/templ"
	"github.com/yuin/goldmark/ast"
	footnoteast "github.com/yuin/goldmark/extension/ast"
	"github.com/yuin/goldmark/renderer"
	"github.com/yuin/goldmark/util"
)

var kindMarkdownTooltip = ast.NewNodeKind("MarkdownTooltip")

type markdownTooltip struct {
	footnoteast.FootnoteLink
	description string
}

func (*markdownTooltip) Kind() ast.NodeKind { return kindMarkdownTooltip }

func addMarkdownTooltips(root ast.Node, source []byte) {
	list, ok := root.LastChild().(*footnoteast.FootnoteList)
	if !ok {
		return
	}
	descriptions := make(map[int]string)
	for child := list.FirstChild(); child != nil; child = child.NextSibling() {
		note := child.(*footnoteast.Footnote)
		if key, ok := strings.CutPrefix(string(note.Ref), "tip-"); ok && key != "" {
			if description := markdownTooltipDescription(note, source); description != "" {
				descriptions[note.Index] = description
			}
		}
	}
	if len(descriptions) == 0 {
		return
	}

	var references []*footnoteast.FootnoteLink
	var backlinks []*footnoteast.FootnoteBacklink
	_ = ast.Walk(root, func(node ast.Node, entering bool) (ast.WalkStatus, error) {
		if !entering {
			return ast.WalkContinue, nil
		}
		switch reference := node.(type) {
		case *footnoteast.FootnoteLink:
			references = append(references, reference)
			for parent := reference.Parent(); parent != nil && parent.Type() == ast.TypeInline; parent = parent.Parent() {
				if parent.Kind() == ast.KindLink {
					// Keep the note when its reference cannot contain a second link.
					delete(descriptions, reference.Index)
					break
				}
			}
		case *footnoteast.FootnoteBacklink:
			backlinks = append(backlinks, reference)
		}
		return ast.WalkContinue, nil
	})

	indices := make(map[int]int)
	for child := list.FirstChild(); child != nil; {
		note := child.(*footnoteast.Footnote)
		child = child.NextSibling()
		if descriptions[note.Index] != "" {
			list.RemoveChild(list, note)
			continue
		}
		index := len(indices) + 1
		indices[note.Index] = index
		note.Index = index
	}
	list.Count = len(indices)
	if list.Count == 0 {
		root.RemoveChild(root, list)
	}

	for _, reference := range references {
		description := descriptions[reference.Index]
		if description == "" {
			reference.Index = indices[reference.Index]
			continue
		}
		replacement := &markdownTooltip{description: description}
		replacement.Index = reference.Index
		replacement.RefIndex = reference.RefIndex
		reference.Parent().ReplaceChild(reference.Parent(), reference, replacement)
	}
	for _, backlink := range backlinks {
		backlink.Index = indices[backlink.Index]
	}
}

func markdownTooltipDescription(note *footnoteast.Footnote, source []byte) string {
	paragraph, ok := note.FirstChild().(*ast.Paragraph)
	if !ok || paragraph.NextSibling() != nil {
		return ""
	}
	var text strings.Builder
	for child := paragraph.FirstChild(); child != nil; child = child.NextSibling() {
		switch part := child.(type) {
		case *ast.Text:
			if part.HardLineBreak() {
				return ""
			}
			text.Write(util.UnescapePunctuations(part.Value(source)))
			if part.SoftLineBreak() {
				text.WriteByte(' ')
			}
		case *footnoteast.FootnoteBacklink:
			// Goldmark appends these to the last paragraph of the note.
		default:
			return ""
		}
	}
	description := strings.Join(strings.Fields(html.UnescapeString(text.String())), " ")
	if utf8.RuneCountInString(description) > 160 {
		return ""
	}
	return description
}

type markdownTooltipRenderer struct {
	ctx    context.Context
	prefix string
}

func (r *markdownTooltipRenderer) RegisterFuncs(registerer renderer.NodeRendererFuncRegisterer) {
	registerer.Register(kindMarkdownTooltip, r.render)
}

func (r *markdownTooltipRenderer) render(writer util.BufWriter, _ []byte, node ast.Node, entering bool) (ast.WalkStatus, error) {
	if !entering {
		return ast.WalkContinue, nil
	}
	reference := node.(*markdownTooltip)
	referenceID := r.prefix + "tip-" + strconv.Itoa(reference.Index) + "-" + strconv.Itoa(reference.RefIndex+1)
	triggerURL := url.URL{Fragment: referenceID}
	return ast.WalkContinue, markdownTooltipReference(referenceID, templ.SafeURL(triggerURL.String()), reference.description).Render(r.ctx, writer)
}
