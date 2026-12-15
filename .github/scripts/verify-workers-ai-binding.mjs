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

function assertBinding(config, label) {
  if (config.name !== "bersa") fail(`${label} ne cible plus le Worker "bersa".`);
  if (config.ai?.binding !== "AI") fail(`${label} ne déclare plus ai.binding = "AI" (liaison encore utilisée par la génération d'images).`);
}

const sourceConfigPath = "wrangler.jsonc";
const generatedConfigPath = ".output/server/wrangler.json";
const serverPath = "src/server.ts";
const vitePath = "vite.config.ts";

for (const path of [sourceConfigPath, generatedConfigPath, serverPath, vitePath]) {
  if (!existsSync(path)) fail(`Fichier critique absent : ${path}`);
}

const sourceConfig = readJson(sourceConfigPath);
const generatedConfig = readJson(generatedConfigPath);
assertBinding(sourceConfig, sourceConfigPath);
assertBinding(generatedConfig, generatedConfigPath);

if (typeof generatedConfig.main !== "string" || !generatedConfig.main.trim()) {
  fail("Le point d'entrée du Worker généré est absent.");
}
const generatedEntry = resolve(".output/server", generatedConfig.main);
if (!existsSync(generatedEntry)) fail(`Le point d'entrée généré n'existe pas : ${generatedEntry}`);

const server = readFileSync(serverPath, "utf8");
const vite = readFileSync(vitePath, "utf8");
const chatStart = server.indexOf("async function handleBersaAIChat");
const chatEnd = server.indexOf("\nexport type WebSearchItem", chatStart);
if (chatStart < 0 || chatEnd < 0) fail("Impossible d'isoler le contrôleur de conversation.");
const chat = server.slice(chatStart, chatEnd);

const requiredServerContracts = [
  ["lecture du binding reçu par Cloudflare", /env\s*\[\s*["']AI["']\s*\]/],
  ["récupération du binding via cloudflare:workers", /import\(\s*["']cloudflare:workers["']\s*\)/],
  ["lecture de env.AI du runtime Cloudflare", /cloudflareRuntime\.env\?\.\[\s*["']AI["']\s*\]/],
  ["transmission de env au serveur TanStack", /handler\.fetch\(request,\s*env,\s*ctx\)/],
  ["endpoint de santé BERSA AI", /\/api\/bersa-ai\/health/],
  ["route de génération BERSA AI", /\/api\/bersa-ai\/chat/],
];
for (const [label, pattern] of requiredServerContracts) {
  if (!pattern.test(server)) fail(`Contrat critique absent dans src/server.ts : ${label}.`);
}

if (!/createLocalBersaProvider\(/.test(chat)) fail("Le chat ne passe pas par le moteur privé BERSA.");
if (!/Le moteur privé BERSA n'est pas encore raccordé/.test(chat)) fail("Le refus explicite lorsque le moteur privé est absent a disparu.");
if (/resolveWorkersAI\s*\(|\.run\s*\(/.test(chat)) fail("Le chat contient encore un appel à un moteur IA externe/Workers AI.");
if (/@cf\/meta\/llama-3\.1-8b-instruct-fast/.test(chat)) fail("Un modèle Workers AI de secours subsiste dans le chat.");
if (!vite.includes('"cloudflare:workers"') && !vite.includes("'cloudflare:workers'")) {
  fail('vite.config.ts ne préserve plus le module natif "cloudflare:workers" comme externe.');
}

console.log("OK : configuration source et générée ciblent le Worker bersa.");
console.log("OK : le binding Workers AI est conservé pour les images uniquement.");
console.log("OK : le chat utilise exclusivement le provider privé BERSA, sans fallback externe.");
console.log("OK : point d'entrée du Worker généré présent.");
