import { readFile } from "node:fs/promises";

const configPath = ".output/server/wrangler.json";
const expectedWorkerName = "bersa";

let config;
try {
  config = JSON.parse(await readFile(configPath, "utf8"));
} catch (error) {
  console.error(`[Cloudflare preflight] Impossible de lire ${configPath}:`, error);
  process.exit(1);
}

const problems = [];
if (config.name !== expectedWorkerName) {
  problems.push(`name attendu "${expectedWorkerName}", reçu "${String(config.name)}"`);
}
if (typeof config.main !== "string" || !config.main.trim()) {
  problems.push("champ main absent ou invalide");
}
if (!config.assets || config.assets.binding !== "ASSETS" || typeof config.assets.directory !== "string") {
  problems.push("configuration assets ASSETS absente ou invalide");
}

if (problems.length) {
  console.error("[Cloudflare preflight] Déploiement bloqué avant upload :");
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}

console.log(`[Cloudflare preflight] Configuration générée valide pour le Worker "${expectedWorkerName}".`);
