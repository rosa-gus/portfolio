package main

import (
	"encoding/xml"
	"fmt"
	"os"
	"path/filepath"
)

type sitemapEntry struct {
	Location string `xml:"loc"`
}

type sitemapURLSet struct {
	XMLName xml.Name       `xml:"http://www.sitemaps.org/schemas/sitemap/0.9 urlset"`
	URLs    []sitemapEntry `xml:"url"`
}

func writeCrawlFiles(output, publicURL string, entries []sitemapEntry) error {
	sitemap, err := xml.MarshalIndent(sitemapURLSet{URLs: entries}, "", "  ")
	if err != nil {
		return fmt.Errorf("encode sitemap: %w", err)
	}
	if err := os.WriteFile(filepath.Join(output, "sitemap.xml"), []byte(xml.Header+string(sitemap)+"\n"), 0o644); err != nil {
		return fmt.Errorf("write sitemap.xml: %w", err)
	}
	robots := "User-agent: *\nAllow: /\n\nSitemap: " + publicURL + "/sitemap.xml\n"
	if err := os.WriteFile(filepath.Join(output, "robots.txt"), []byte(robots), 0o644); err != nil {
		return fmt.Errorf("write robots.txt: %w", err)
	}
	return nil
}
