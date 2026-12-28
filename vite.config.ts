import { defineConfig } from "vite";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

export default defineConfig({
  base: "./",
  plugins: [{
    name: "portfolio-image-assets",
    apply: "build",
    buildStart() {
      const root = import.meta.dirname;
      const script = resolve(root, "tools/image_dimensions.py");
      const catalog = resolve(root, "internal/portfolio/data/projects.json");
      const contactCard = resolve(root, "tools/contact_card.py");
      this.addWatchFile(contactCard);
      this.addWatchFile(resolve(root, "internal/portfolio/data/profile.json"));
      this.addWatchFile(resolve(root, "web/assets/cerejeira@card.png"));
      execFileSync("python3", [contactCard], { stdio: "inherit" });
      this.addWatchFile(script);
      this.addWatchFile(catalog);
      execFileSync("python3", [script, "--root", root], { stdio: "inherit" });
      const projects = JSON.parse(readFileSync(catalog, "utf8"));
      for (const project of projects) {
        if (project.media.preview) {
          const preview = project.media.preview;
          this.addWatchFile(resolve(root, "web/assets", preview.slice(1)));
          for (const density of [2, 3]) {
            this.addWatchFile(resolve(root, "web/assets", preview.slice(1).replace(/\.webp$/, `@${density}x.webp`)));
          }
        }
        this.addWatchFile(resolve(root, `web/assets/projects/covers/${project.slug}.webp`));
        for (const image of project.media.items) {
          this.addWatchFile(resolve(root, "web/assets", image.src.slice(1)));
        }
      }
    },
  }],
  publicDir: resolve(import.meta.dirname, "web/assets"),
  build: {
    outDir: resolve(import.meta.dirname, "web/dist"),
    emptyOutDir: true,
    manifest: "vite-manifest.json",
    rollupOptions: {
      input: {
        app: resolve(import.meta.dirname, "web/scripts/main.ts"),
      },
      output: {
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
});
