import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function fail(message) {
  console.error(`::error::Protection BERSA Workers AI : ${message}`);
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
  if (config.ai?.binding !== "AI") fail(`${label} ne déclare plus ai.binding = "AI".`);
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
if (!existsSync(generatedEntry)) {
  fail(`Le point d'entrée généré n'existe pas : ${generatedEntry}`);
}

const server = readFileSync(serverPath, "utf8");
const vite = readFileSync(vitePath, "utf8");
const requiredServerContracts = [
  ['lecture du binding reçu par Cloudflare', /env\s*\[\s*["']AI["']\s*\]/],
  ['récupération du binding via cloudflare:workers', /import\(\s*["']cloudflare:workers["']\s*\)/],
  ['lecture de env.AI du runtime Cloudflare', /cloudflareRuntime\.env\?\.\[\s*["']AI["']\s*\]/],
  ['transmission de env au serveur TanStack', /handler\.fetch\(request,\s*env,\s*ctx\)/],
  ['endpoint de santé BERSA AI', /\/api\/bersa-ai\/health/],
  ['route de génération BERSA AI', /\/api\/bersa-ai\/chat/],
  ['modèle de secours', /@cf\/meta\/llama-3\.1-8b-instruct-fast/],
];
for (const [label, pattern] of requiredServerContracts) {
  if (!pattern.test(server)) fail(`Contrat critique absent dans src/server.ts : ${label}.`);
}
if (!vite.includes('"cloudflare:workers"') && !vite.includes("'cloudflare:workers'")) {
  fail('vite.config.ts ne préserve plus le module natif "cloudflare:workers" comme externe.');
}

console.log("OK : configuration source et générée ciblent bersa avec le binding AI.");
console.log("OK : récupération runtime, transmission env, endpoint santé, génération et modèle de secours protégés.");
console.log("OK : point d'entrée du Worker généré présent.");
