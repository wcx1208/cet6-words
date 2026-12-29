// 仅更新 Service Worker 中的版本及资源摘要，不复制静态文件。
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const docs = new URL("../docs/", import.meta.url);
const worker = new URL("sw.js", docs);
const assets = ["index.html", "data.js", "manifest.webmanifest", "icon-192.png", "icon-512.png"];
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const normalize = text => text.replace(/\r\n/g, "\n");

export function readShell() {
  return Object.fromEntries(assets.map(name => [name, readFileSync(new URL(name, docs))]));
}

export function buildWorker(shell, source = readFileSync(worker, "utf8")) {
  const marker = /^const BUILD = .*;$/m;
  const template = normalize(source).replace(marker, "const BUILD = null;");
  if (!template.includes("const BUILD = null;")) throw new Error("缺少 BUILD 标记");
  const hashes = {};
  for (const name of assets) {
    const bytes = shell[name];
    if (!bytes?.length) throw new Error("缺少离线资源 " + name);
    hashes[name] = sha(name.endsWith(".png") ? bytes : normalize(bytes.toString("utf8")));
  }
  const version = sha(template + JSON.stringify(hashes));
  return template.replace(marker, "const BUILD = " + JSON.stringify({ version, hashes }) + ";");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const source = readFileSync(worker, "utf8");
  const built = buildWorker(readShell(), source);
  if (built !== normalize(source)) {
    if (process.argv.includes("--check")) throw new Error("离线资源已变化，请执行 node scripts/pwa.mjs");
    writeFileSync(worker, built);
  }
  console.log(fileURLToPath(worker), JSON.parse(built.match(/^const BUILD = (.*);$/m)[1]).version);
}
