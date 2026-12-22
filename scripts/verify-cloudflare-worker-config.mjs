import { access, readFile } from "node:fs/promises";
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

const problems = [];
if (config.name !== expectedWorkerName) {
  problems.push(`name attendu "${expectedWorkerName}", reçu "${String(config.name)}"`);
}
if (typeof config.main !== "string" || !config.main.trim()) {
  problems.push("champ main absent ou invalide");
} else {
  try {
    await access(resolve(dirname(configPath), config.main));
  } catch {
    problems.push(`fichier Worker introuvable : ${config.main}`);
  }
}
if (!config.assets || config.assets.binding !== "ASSETS" || typeof config.assets.directory !== "string") {
  problems.push("configuration assets ASSETS absente ou invalide");
} else {
  try {
    await access(resolve(dirname(configPath), config.assets.directory));
  } catch {
    problems.push(`répertoire ASSETS introuvable : ${config.assets.directory}`);
  }
}

if (problems.length) {
  console.error("[Cloudflare preflight] Déploiement bloqué avant upload :");
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}

console.log(`[Cloudflare preflight] Worker "${expectedWorkerName}", entrée et assets présents : configuration prête.`);
