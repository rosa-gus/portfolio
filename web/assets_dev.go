//go:build portfolio_dev

package web

import (
	"io/fs"
	"os"
)

func Static() fs.FS {
	return os.DirFS("web/assets")
}

func Assets() AppAssets {
	return AppAssets{Script: "/web/scripts/main.ts", DevClient: "/@vite/client"}
}
