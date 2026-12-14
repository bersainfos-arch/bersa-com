/**
 * Deterministic local summaries for tabular CSV/JSON files.
 * Raw file contents remain in the browser; only compact computed statistics
 * are added to the local model prompt when a matching file is relevant.
 */
import { rankKnowledge, type KnowledgeItem } from "./local-knowledge";

type TableData = { headers: string[]; rows: Array<Record<string, unknown>> };
type NumericStats = { count: number; missing: number; sum: number; min: number; max: number; average: number };

function parseCsv(text: string): TableData {
  const sample = text.slice(0, 4000);
  const candidates = [",", ";", "\t"];
  const delimiter = candidates.map((char) => ({
    char, count: (sample.split("\n")[0] ?? "").split(char).length - 1,
  })).sort((a, b) => b.count - a.count)[0]?.char ?? ",";
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === '"' && quoted && text[index + 1] === '"') { cell += '"' ; index += 1; continue; }
    if (char === '"' ) { quoted = !quoted; continue; }
    if (char === delimiter && !quoted) { row.push(cell); cell = ""; continue; }
    if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell);
      if (row.some((value) => value.trim())) records.push(row);
      row = []; cell = ""; continue;
    }
    cell += char;
  }
  row.push(cell);
  if (row.some((value) => value.trim())) records.push(row);
  const headers = (records.shift() ?? []).map((value, index) => value.trim() || `Colonne ${index + 1}`);
  return { headers, rows: records.map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""]))) };
}

function flattenObject(value: unknown, prefix = ""): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return prefix ? { [prefix]: value } : {};
  return Object.entries(value as Record<string, unknown>).reduce<Record<string, unknown>>((result, [key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (child && typeof child === "object" && !Array.isArray(child)) Object.assign(result, flattenObject(child, path));
    else result[path] = child;
    return result;
  }, {});
}

function parseJson(text: string): TableData {
  const parsed: unknown = JSON.parse(text);
  const values = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" ? [parsed] : [];
  const rows = values.filter((value) => value && typeof value === "object" && !Array.isArray(value)).map((value) => flattenObject(value));
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return { headers, rows };
}

function stats(values: unknown[]): NumericStats | null {
  const parsed = values.map((value) => typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value.trim().replace(",", ".")) : Number.NaN);
  const numbers = parsed.filter(Number.isFinite);
  if (!numbers.length) return null;
  const sum = numbers.reduce((total, value) => total + value, 0);
  return { count: numbers.length, missing: values.length - numbers.length, sum, min: Math.min(...numbers), max: Math.max(...numbers), average: sum / numbers.length };
}

export function summarizeTabularDocument(item: KnowledgeItem): string {
  const lower = item.title.toLowerCase();
  let table: TableData;
  try {
    if (lower.endsWith(".json") || item.mimeType.includes("json")) table = parseJson(item.content);
    else if (lower.endsWith(".csv") || item.mimeType.includes("csv") || item.mimeType.startsWith("text/")) table = parseCsv(item.content);
    else return "";
  } catch { return `Le fichier "${item.title}" n’a pas pu être analysé automatiquement : format tabulaire invalide.`; }
  if (!table.headers.length || !table.rows.length) return `Le fichier "${item.title}" ne contient pas de tableau exploitable.`;
  const lines = [
    `ANALYSE LOCALE DU FICHIER : ${item.title}`,
    `Nombre de lignes de données : ${table.rows.length}. Colonnes : ${table.headers.join(", ")}.`,
  ];
  for (const header of table.headers) {
    const values = table.rows.map((row) => row[header]);
    const numeric = stats(values);
    if (numeric) lines.push(`Colonne "${header}" : ${numeric.count} valeurs numériques, ${numeric.missing} valeurs absentes/non numériques, somme ${numeric.sum}, minimum ${numeric.min}, maximum ${numeric.max}, moyenne ${numeric.average.toFixed(3)}.`);
  }
  lines.push("Ces statistiques sont calculées localement à partir du contenu importé. Signale toute limite de format et ne déduis pas de causalité à partir des seuls chiffres.");
  return lines.join("\n");
}

export function buildLocalDataAnalysisContext(items: KnowledgeItem[], query: string): string {
  const candidates = rankKnowledge(items.filter((item) => item.kind === "document" && /\.(csv|json)$/i.test(item.title)), query, 2);
  const summaries = candidates.map(summarizeTabularDocument).filter(Boolean);
  return summaries.length ? "\n\n" + summaries.join("\n\n") : "";
}