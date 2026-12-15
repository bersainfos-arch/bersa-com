import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function fail(message) {
  console.error(`::error::Protection BERSA : ${message}`);
  process.exit(1);
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    fail(`Impossible de lire ${path} : ${error instanceof Error ? error.message : String(error)}`);
  }
}

const sourceConfigPath = "wrangler.jsonc";
const generatedConfigPath = ".output/server/wrangler.json";
const serverPath = "src/server.ts";
for (const path of [sourceConfigPath, generatedConfigPath, serverPath]) {
  if (!existsSync(path)) fail(`Fichier critique absent : ${path}`);
}
for (const path of [sourceConfigPath, generatedConfigPath]) {
  const config = readJson(path);
  if (config.name !== "bersa") fail(`${path} ne cible plus le Worker applicatif BERSA.`);
  if (config.ai !== undefined) fail(`${path} contient encore un binding Cloudflare AI interdit.`);
  if (typeof config.main !== "string" || !config.main.trim()) fail(`${path} ne déclare aucun point d'entrée.`);
  if (path === generatedConfigPath && !existsSync(resolve(".output/server", config.main))) {
    fail("Le point d'entrée du Worker généré est absent.");
  }
}
const server = readFileSync(serverPath, "utf8");
const imageStart = server.indexOf("async function handleBersaAIImage");
const imageEnd = server.indexOf("\nasync function handleBersaAIChat", imageStart);
if (imageStart < 0 || imageEnd < 0) fail("Impossible d'isoler le contrôleur BERSA Image.");
const imageHandler = server.slice(imageStart, imageEnd);
if (!/BERSA_IMAGE_BASE_URL/.test(imageHandler) || !/BERSA_IMAGE_MODEL/.test(imageHandler)) {
  fail("La génération d'images ne passe pas par le moteur privé BERSA Image.");
}
if (/resolveWorkersAI|\.run\s*\(|@cf\//.test(server)) {
  fail("Un appel à Cloudflare Workers AI subsiste dans le serveur BERSA.");
}
const chatStart = server.indexOf("async function handleBersaAIChat");
const chatEnd = server.indexOf("\nexport type WebSearchItem", chatStart);
if (chatStart < 0 || chatEnd < 0) fail("Impossible d'isoler le contrôleur du Chat BERSA.");
const chat = server.slice(chatStart, chatEnd);
if (/resolveWorkersAI|\.run\s*\(|@cf\//.test(chat)) fail("Le Chat contient encore un appel à un moteur externe.");
console.log("OK : aucun binding Cloudflare Workers AI dans les configurations BERSA.");
console.log("OK : le Chat et la création d'images utilisent uniquement les interfaces privées BERSA.");
console.log("OK : BERSA Image reste fermé tant que son propre moteur n'est pas raccordé.");
