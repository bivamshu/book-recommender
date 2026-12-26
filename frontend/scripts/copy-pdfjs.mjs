// PDF.js loads these on demand, for fonts and images the browser can't handle alone.
import { cpSync } from "node:fs";

for (const folder of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
  cpSync(`node_modules/pdfjs-dist/${folder}`, `public/pdfjs/${folder}`, { recursive: true });
}
