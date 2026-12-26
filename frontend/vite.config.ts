import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** Write sw.js with the list of built files, so the whole app works offline. */
function serviceWorker(): Plugin {
  return {
    name: "service-worker",
    apply: "build",
    generateBundle(_options, bundle) {
      const extra = ["/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];
      const files = [...Object.keys(bundle).filter((name) => name !== "index.html")].sort();
      const template = readFileSync("src/sw.js", "utf8");
      const html = bundle["index.html"];
      const version = createHash("sha256")
        .update(template + files.join() + (html?.type === "asset" ? String(html.source) : ""))
        .digest("hex")
        .slice(0, 12);
      const list = ["/", ...extra, ...files.map((name) => `/${name}`)];
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: template
          .replace("__VERSION__", JSON.stringify(version))
          .replace("__FILES__", JSON.stringify(list)),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  server: { proxy: { "/api": "http://127.0.0.1:8000" } },
  build: { chunkSizeWarningLimit: 1500 },
});
