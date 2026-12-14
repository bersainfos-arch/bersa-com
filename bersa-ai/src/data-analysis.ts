/**
 * Deterministic local analysis for CSV/JSON documents.
 * Files remain in the browser; only compact summaries are passed to the local model.
 */
import { rankKnowledge, type KnowledgeItem } from "./local-knowledge";

type TableData = { headers: string[]; rows: Array<Record<string, unknown>> };
type NumericStats = { count: number; missing: number; sum: number; min: number; max: number; average: number };

function detectDelimiter(text: string): string {
  const counts = new Map([[",", 0], [";", 0], ["\t", 0]]);
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if ((char === "\n" || char === "\r") && !quoted) break;
    else if (!quoted && counts.has(char)) counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ",";
}

function parseCsv(text: string): TableData {
  const delimiter = detectDelimiter(text.replace(/^\uFEFF/, ""));
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!;
    if (char === '"' && quoted && source[index + 1] === '"') { cell += '"'; index += 1; continue; }
    if (char === '"') { quoted = !quoted; continue; }
    if (char === delimiter && !quoted) { row.push(cell); cell = ""; continue; }
    if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(cell);
      if (row.some((value) => value.trim())) records.push(row);
      row = []; cell = ""; continue;
    }
    cell += char;
  }
  if (quoted) throw new Error("Guillemet non fermé dans le CSV.");
  row.push(cell);
  if (row.some((value) => value.trim())) records.push(row);
  const rawHeaders = records.shift() ?? [];
  const used = new Map<string, number>();
  const headers = rawHeaders.map((value, index) => {
    const base = value.trim() || `Colonne ${index + 1}`;
    const occurrence = (used.get(base) ?? 0) + 1;
    used.set(base, occurrence);
    return occurrence === 1 ? base : `${base} (${occurrence})`;
  });
  return {
    headers,
    rows: records.map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""]))),
  };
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

/** Accepts common French and English numeric formats without guessing ambiguous mixed text. */
function parseNumericCell(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value !== "string" || !value.trim()) return Number.NaN;
  let normalized = value.trim().replace(/[\s\u00a0\u202f]/g, "").replace(/[€$£]/g, "");
  if (normalized.includes(",") && normalized.includes(".")) {
    if (normalized.lastIndexOf(",") > normalized.lastIndexOf(".")) normalized = normalized.replace(/\./g, "").replace(",", ".");
    else normalized = normalized.replace(/,/g, "");
  } else if (normalized.includes(",")) normalized = normalized.replace(",", ".");
  normalized = normalized.replace(/%$/, "");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function stats(values: unknown[]): NumericStats | null {
  const parsed = values.map(parseNumericCell);
  const numbers = parsed.filter(Number.isFinite);
  if (!numbers.length) return null;
  const sum = numbers.reduce((total, value) => total + value, 0);
  return { count: numbers.length, missing: values.length - numbers.length, sum, min: Math.min(...numbers), max: Math.max(...numbers), average: sum / numbers.length };
}

type ExcelWorkbook = { __bersaExcelWorkbook: 1; sheets: Array<{ name: string; headers: string[]; rows: Array<Record<string, unknown>> }> };

function getExcelWorkbook(item: KnowledgeItem): ExcelWorkbook | null {
  if (!item.title.toLowerCase().endsWith(".xlsx")) return null;
  const parsed: unknown = JSON.parse(item.content);
  if (!parsed || typeof parsed !== "object" || !("__bersaExcelWorkbook" in parsed) || (parsed as { __bersaExcelWorkbook?: unknown }).__bersaExcelWorkbook !== 1) {
    throw new Error("Structure de classeur Excel local invalide.");
  }
  const workbook = parsed as ExcelWorkbook;
  return workbook.sheets.length ? workbook : null;
}

function getTable(item: KnowledgeItem, sheetName?: string): TableData | null {
  const lower = item.title.toLowerCase();
  if (lower.endsWith(".xlsx")) {
    const workbook = getExcelWorkbook(item);
    const sheet = workbook?.sheets.find((entry) => entry.name === sheetName) ?? workbook?.sheets[0];
    return sheet ? { headers: sheet.headers, rows: sheet.rows } : null;
  }
  if (lower.endsWith(".json") || item.mimeType.includes("json")) return parseJson(item.content);
  if (lower.endsWith(".csv") || item.mimeType.includes("csv")) return parseCsv(item.content);
  return null;
}

function summarizeTable(item: KnowledgeItem, table: TableData, suffix = ""): string {
  if (!table.headers.length || !table.rows.length) return `Le tableau "${item.title}${suffix}" ne contient pas de données exploitables.`;
  const lines = [
    `ANALYSE LOCALE DU FICHIER : ${item.title}${suffix}`,
    `Nombre de lignes de données : ${table.rows.length}. Colonnes : ${table.headers.join(", ")}.`,
  ];
  for (const header of table.headers) {
    const values = table.rows.map((row) => row[header]);
    const numeric = stats(values);
    if (numeric && numeric.count >= Math.max(1, Math.ceil(values.length * 0.6))) lines.push(`Colonne "${header}" : ${numeric.count} valeurs numériques, ${numeric.missing} valeurs absentes/non numériques, somme ${numeric.sum}, minimum ${numeric.min}, maximum ${numeric.max}, moyenne ${numeric.average.toFixed(3)}.`);
    else {
      const distinct = new Set(values.map((value) => String(value ?? "").trim()).filter(Boolean)).size;
      lines.push(`Colonne "${header}" : ${distinct} valeurs distinctes, ${values.filter((value) => value == null || !String(value).trim()).length} valeurs vides.`);
    }
  }
  lines.push("Ces statistiques sont calculées localement à partir du contenu importé. Signale les limites de format et ne déduis pas de causalité à partir des seuls chiffres.");
  return lines.join("\n");
}

export function summarizeTabularDocument(item: KnowledgeItem): string {
  try {
    if (item.title.toLowerCase().endsWith(".xlsx")) {
      const workbook = getExcelWorkbook(item);
      return workbook?.sheets.map((sheet) => summarizeTable(item, { headers: sheet.headers, rows: sheet.rows }, ` — feuille ${sheet.name}`)).join("\n\n") ?? "";
    }
    const table = getTable(item);
    return table ? summarizeTable(item, table) : "";
  } catch {
    return `Le fichier "${item.title}" n’a pas pu être analysé automatiquement : format tabulaire invalide.`;
  }
}

export function buildLocalDataAnalysisContext(items: KnowledgeItem[], query: string): string {
  const candidates = rankKnowledge(items.filter((item) => item.kind === "document" && /\.(csv|json|xlsx)$/i.test(item.title)), query, 2);
  const summaries = candidates.map(summarizeTabularDocument).filter(Boolean);
  return summaries.length ? "\n\n" + summaries.join("\n\n") : "";
}

export type ChartPoint = { label: string; value: number };
export type DataColumnAnalysis = {
  name: string;
  kind: "numeric" | "category";
  count: number;
  missing: number;
  distinctCount: number;
  sum?: number;
  min?: number;
  max?: number;
  average?: number;
  median?: number;
  chart: ChartPoint[];
};
export type TabularAnalysis = { title: string; rowCount: number; columns: DataColumnAnalysis[]; previewRows: Array<Record<string, unknown>>; sheetNames: string[]; sheetName: string };

/** Parse and compute deterministic descriptive statistics for the local UI. */
export function analyzeTabularDocument(item: KnowledgeItem, sheetName?: string): TabularAnalysis | null {
  let table: TableData | null;
  let sheetNames: string[] = [];
  try {
    if (item.title.toLowerCase().endsWith(".xlsx")) sheetNames = getExcelWorkbook(item)?.sheets.map((sheet) => sheet.name) ?? [];
    table = getTable(item, sheetName);
  } catch { return null; }
  if (!table || !table.headers.length || !table.rows.length) return null;
  const columns = table.headers.map((name): DataColumnAnalysis => {
    const values = table.rows.map((row) => row[name]);
    const numeric = stats(values);
    const distinctCount = new Set(values.map((value) => String(value ?? "").trim()).filter(Boolean)).size;
    if (numeric && numeric.count >= Math.max(1, Math.ceil(values.length * 0.6))) {
      const nums = values.map(parseNumericCell).filter(Number.isFinite).sort((a, b) => a - b);
      const middle = Math.floor(nums.length / 2);
      const median = nums.length % 2 ? nums[middle]! : ((nums[middle - 1] ?? 0) + (nums[middle] ?? 0)) / 2;
      const bins = Math.min(10, Math.max(1, Math.ceil(Math.sqrt(nums.length))));
      const width = numeric.max === numeric.min ? 1 : (numeric.max - numeric.min) / bins;
      const counts = Array.from({ length: bins }, () => 0);
      nums.forEach((value) => { counts[Math.min(bins - 1, Math.floor((value - numeric.min) / width))]! += 1; });
      const chart = counts.map((count, index) => ({
        label: numeric.min === numeric.max ? String(numeric.min) : `${(numeric.min + index * width).toFixed(2)}–${(numeric.min + (index + 1) * width).toFixed(2)}`,
        value: count,
      }));
      return { name, kind: "numeric", count: numeric.count, missing: numeric.missing, distinctCount, sum: numeric.sum, min: numeric.min, max: numeric.max, average: numeric.average, median, chart };
    }
    const frequencies = new Map<string, number>();
    values.forEach((value) => { const label = String(value ?? "").trim() || "(vide)"; frequencies.set(label, (frequencies.get(label) ?? 0) + 1); });
    const chart = [...frequencies.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([label, value]) => ({ label: label.slice(0, 42), value }));
    return { name, kind: "category", count: values.length, missing: values.filter((value) => value == null || !String(value).trim()).length, distinctCount, chart };
  });
  return { title: item.title, rowCount: table.rows.length, columns, previewRows: table.rows.slice(0, 8), sheetNames, sheetName: sheetName && sheetNames.includes(sheetName) ? sheetName : sheetNames[0] ?? "" };
}
