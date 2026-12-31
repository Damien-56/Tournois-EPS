import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

const sw = readFileSync("public/sw.js", "utf8");
// Only the public shell and Vite outputs, never user catalogues or media.
const files = [
  "index.html", "manifest.webmanifest", "theme/eps-theme-boot.js", "theme/eps-theme.css", "theme/tokens.json", "icon.svg", "icon-192.png", "icon-512.png", "icon.png", "theme/eps-theme-controls.js",
  ...readdirSync("dist/assets", { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && !entry.name.endsWith(".map"))
    .map(entry => entry.parentPath.replaceAll("\\", "/").replace(/^dist\//, "") + "/" + entry.name)
].sort();
if (!files.some(f => f.endsWith(".js")) || !files.some(f => f.endsWith(".css"))) {
  throw new Error("Missing Vite bundle");
}
const digest = createHash("sha256").update(sw);
for (const file of files) digest.update(file).update(readFileSync("dist/" + file));
const build = digest.digest("hex").slice(0, 20);
writeFileSync("dist/sw.js", sw.replace("__BUILD__", build)
  .replace("/* generated */ []", JSON.stringify(files.map(file => "./" + file))));
console.log("Precached build", build, files.length, "files");
