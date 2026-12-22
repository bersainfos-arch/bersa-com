import { access, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const configPath = ".output/server/wrangler.json";
const expectedWorkerName = "bersa";

let config;
try {
  config = JSON.parse(await readFile(configPath, "utf8"));
} catch (error) {
  console.error(`[Cloudflare preflight] Impossible de lire ${configPath}:`, error);
  process.exit(1);
}

// Normalize the generated deployment target to the existing production Worker.
// This runs after Nitro emits its config and before Wrangler uploads any version.
config.name = expectedWorkerName;
await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);

const problems = [];
if (config.name !== expectedWorkerName) {
  problems.push(`name attendu "${expectedWorkerName}", reçu "${String(config.name)}"`);
}
if (typeof config.main !== "string" || !config.main.trim()) {
  problems.push("champ main absent ou invalide");
} else {
  try { await access(resolve(dirname(configPath), config.main)); }
  catch { problems.push(`fichier Worker introuvable : ${config.main}`); }
}
if (!config.assets || config.assets.binding !== "ASSETS" || typeof config.assets.directory !== "string") {
  problems.push("configuration assets ASSETS absente ou invalide");
} else {
  try { await access(resolve(dirname(configPath), config.assets.directory)); }
  catch { problems.push(`répertoire ASSETS introuvable : ${config.assets.directory}`); }
}

if (problems.length) {
  console.error("[Cloudflare preflight] Déploiement bloqué avant upload :");
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}

console.log(`[Cloudflare preflight] Configuration générée normalisée et valide pour le Worker "${expectedWorkerName}".`);
