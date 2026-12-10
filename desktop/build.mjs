// Prépare l'appli : compile le client, regroupe le serveur en un fichier,
// et télécharge l'outil de tunnel Cloudflare s'il manque (Windows, ou Mac avec --mac).
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const app = path.join(here, "app");
fs.rmSync(app, { recursive: true, force: true });
fs.mkdirSync(app, { recursive: true });

execSync("npm run build --prefix client", { cwd: root, stdio: "inherit" });
fs.cpSync(path.join(root, "client", "dist"), path.join(app, "client"), { recursive: true });

await build({
  entryPoints: [path.join(here, "server-entry.ts")],
  outfile: path.join(app, "server.mjs"),
  bundle: true, platform: "node", format: "esm", target: "node20",
  packages: "external",
});

// Outil de tunnel Cloudflare (bouton « Héberger ») : version Windows par défaut, versions Mac avec --mac
async function download(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`cloudflared : HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
const CF = "https://github.com/cloudflare/cloudflared/releases/latest/download/";
if (process.argv.includes("--mac")) {
  for (const arch of ["arm64", "x64"]) {
    const out = path.join(here, "resources", `mac-${arch}`, "cloudflared");
    if (fs.existsSync(out)) continue;
    fs.mkdirSync(path.dirname(out), { recursive: true });
    console.log(`Téléchargement de cloudflared (Mac ${arch})…`);
    const tgz = path.join(path.dirname(out), "cloudflared.tgz");
    fs.writeFileSync(tgz, await download(`${CF}cloudflared-darwin-${arch === "x64" ? "amd64" : "arm64"}.tgz`));
    execSync(`tar -xzf cloudflared.tgz`, { cwd: path.dirname(out) });
    fs.rmSync(tgz);
    fs.chmodSync(out, 0o755);
  }
} else {
  const cf = path.join(here, "resources", "cloudflared.exe");
  if (!fs.existsSync(cf)) {
    fs.mkdirSync(path.dirname(cf), { recursive: true });
    console.log("Téléchargement de cloudflared.exe…");
    fs.writeFileSync(cf, await download(`${CF}cloudflared-windows-amd64.exe`));
  }
}
console.log("Appli prête dans desktop/app/");
