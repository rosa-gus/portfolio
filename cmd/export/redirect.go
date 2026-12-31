package main

import (
	"fmt"
	"html/template"
	"os"
	"path/filepath"
)

var legacyRedirect = template.Must(template.New("legacy-redirect").Parse(`<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Página movida</title>
<link rel="canonical" href="{{.}}">
<script>window.location.replace({{.}} + window.location.search + window.location.hash);</script>
</head>
<body><p>Esta página mudou de endereço. <a href="{{.}}">Continuar para a página</a>.</p></body>
</html>
`))

func writeLegacyRedirect(filename, target string) error {
	if err := os.MkdirAll(filepath.Dir(filename), 0o755); err != nil {
		return fmt.Errorf("create redirect directory: %w", err)
	}
	file, err := os.Create(filename)
	if err != nil {
		return fmt.Errorf("create redirect: %w", err)
	}
	renderErr := legacyRedirect.Execute(file, target)
	closeErr := file.Close()
	if renderErr != nil {
		return fmt.Errorf("render redirect: %w", renderErr)
	}
	return closeErr
}
