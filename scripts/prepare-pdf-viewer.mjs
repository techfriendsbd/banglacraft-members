import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const manifest = require.resolve("pdfjs-dist/package.json");
const { version } = JSON.parse(readFileSync(manifest, "utf8"));
const assets = join("public", "vendor", "pdfjs", version);
mkdirSync(assets, { recursive: true });
for (const directory of ["cmaps", "iccs", "standard_fonts", "wasm"]) {
  cpSync(join(dirname(manifest), directory), join(assets, directory), { recursive: true });
}
for (const file of ["pdf.worker.min.mjs", "pdf.renderer.min.mjs"]) {
  cpSync(join(dirname(manifest), "build", file), join(assets, file));
}
cpSync(join(dirname(manifest), "LICENSE"), join(assets, "LICENSE"));

const qpdf = dirname(require.resolve("@wasm-zoo/qpdf/qpdf-core.wasm"));
const compressionAssets = join("public", "vendor", "qpdf");
mkdirSync(compressionAssets, { recursive: true });
for (const entry of ["browser-qpdf.js", "qpdf-core.js", "qpdf-core.wasm", "LICENSE", "LICENSE.wasm-zoo.txt", "LICENSES"]) {
  cpSync(join(qpdf, entry), join(compressionAssets, entry), { recursive: true });
}
