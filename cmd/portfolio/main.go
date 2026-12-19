package main

import (
	"context"
	"errors"
	"log"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/a-h/templ"
	"portfolio/internal/portfolio"
	"portfolio/internal/sitepath"
	"portfolio/web"
	"portfolio/web/views"
)

func main() {
	origin, err := sitepath.NormalizeOrigin(envOrDefault("SITE_ORIGIN", "http://localhost:8080"))
	if err != nil {
		log.Fatal(err)
	}
	publicURL := sitepath.PublicURL(origin, "")

	server := &http.Server{
		Addr:              envOrDefault("SITE_ADDR", ":8080"),
		Handler:           newHandler(publicURL),
		ReadHeaderTimeout: 5 * time.Second,
	}

	go func() {
		slog.Info("portfolio available", "url", publicURL)
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("server stopped unexpectedly", "error", err)
			os.Exit(1)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := server.Shutdown(ctx); err != nil {
		slog.Error("failed to shut down server", "error", err)
	}
}

func newHandler(publicURL string) http.Handler {
	mux := http.NewServeMux()

	mux.Handle("GET /assets/", http.FileServerFS(web.Static()))
	mux.Handle("GET /favicon/", http.FileServerFS(web.Static()))
	mux.Handle("GET /projects/", http.FileServerFS(web.Static()))
	mux.Handle("GET /ski/", http.FileServerFS(web.Static()))

	mux.HandleFunc("GET /manifest.json", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, web.Static(), "manifest.json")
	})
	mux.HandleFunc("GET /about.jpeg", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, web.Static(), "about.jpeg")
	})
	mux.HandleFunc("GET /cerejeira-light.png", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, web.Static(), "cerejeira-light.png")
	})
	mux.HandleFunc("GET /cerejeira-dark.png", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, web.Static(), "cerejeira-dark.png")
	})
	mux.HandleFunc("GET /about-reticula.webm", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, web.Static(), "about-reticula.webm")
	})
	mux.HandleFunc("GET /about-reticula-poster.webp", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, web.Static(), "about-reticula-poster.webp")
	})
	mux.HandleFunc("GET /about-reticula-mobile.webm", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, web.Static(), "about-reticula-mobile.webm")
	})
	mux.HandleFunc("GET /about-reticula-mobile-poster.webp", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, web.Static(), "about-reticula-mobile-poster.webp")
	})
	mux.HandleFunc("GET /og-image.png", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, web.Static(), "og-image.png")
	})
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		servePage(w, r, views.Home(portfolio.Profile, portfolio.Projects, portfolio.HomeArchive, "", publicURL), "The page could not be rendered.")
	})
	mux.HandleFunc("GET /case/{slug}", func(w http.ResponseWriter, r *http.Request) {
		project, ok := portfolio.FindProject(r.PathValue("slug"))
		if !ok {
			http.NotFound(w, r)
			return
		}
		servePage(w, r, views.ProjectPage(portfolio.Profile, project, "", publicURL), "The project could not be rendered.")
	})

	serveArticle := func(w http.ResponseWriter, r *http.Request) {
		document, ok := portfolio.FindArticle(r.PathValue("slug"))
		if !ok {
			http.NotFound(w, r)
			return
		}
		if path, hasSlash := strings.CutSuffix(r.URL.Path, "/"); hasSlash {
			canonical := *r.URL
			canonical.Path = path
			canonical.RawPath = ""
			http.Redirect(w, r, canonical.RequestURI(), http.StatusPermanentRedirect)
			return
		}
		servePage(w, r, views.ArticlePage(portfolio.Profile, document, "", publicURL), "The article could not be rendered.")
	}
	mux.HandleFunc("GET /article/{slug}", serveArticle)
	mux.HandleFunc("GET /article/{slug}/{$}", serveArticle)

	return mux
}

func servePage(w http.ResponseWriter, r *http.Request, page templ.Component, errorMessage string) {
	templ.Handler(page, templ.WithErrorHandler(func(r *http.Request, err error) http.Handler {
		slog.ErrorContext(r.Context(), "page rendering failed", "path", r.URL.Path, "error", err)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Error(w, errorMessage, http.StatusInternalServerError)
		})
	})).ServeHTTP(w, r)
}

func envOrDefault(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}
