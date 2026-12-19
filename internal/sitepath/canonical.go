package sitepath

import "context"

type canonicalURLKey struct{}

// WithCanonicalURL sets the public URL of a page when it differs from the server route.
func WithCanonicalURL(ctx context.Context, url string) context.Context {
	return context.WithValue(ctx, canonicalURLKey{}, url)
}

func CanonicalURL(ctx context.Context, fallback string) string {
	if url, ok := ctx.Value(canonicalURLKey{}).(string); ok {
		return url
	}
	return fallback
}
