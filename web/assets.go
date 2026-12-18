package web

const AssetManifestFilename = "vite-manifest.json"

type AppAssets struct {
	Script      string
	Stylesheets []string
	DevClient   string
}
