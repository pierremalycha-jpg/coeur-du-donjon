// Prépare l'appli : compile le client, regroupe le serveur en un fichier,
// et télécharge l'outil de tunnel Cloudflare pour Windows s'il manque.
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

const cf = path.join(here, "resources", "cloudflared.exe");
if (!fs.existsSync(cf)) {
  fs.mkdirSync(path.dirname(cf), { recursive: true });
  console.log("Téléchargement de cloudflared.exe…");
  const r = await fetch("https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe");
  if (!r.ok) throw new Error(`cloudflared : HTTP ${r.status}`);
  fs.writeFileSync(cf, Buffer.from(await r.arrayBuffer()));
}
console.log("Appli prête dans desktop/app/");
