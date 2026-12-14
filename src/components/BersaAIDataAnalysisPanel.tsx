import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { analyzeTabularDocument } from "../../bersa-ai/src/data-analysis";
import type { KnowledgeItem } from "../../bersa-ai/src/local-knowledge";

interface Props { item: KnowledgeItem; onClose: () => void }

export function BersaAIDataAnalysisPanel({ item, onClose }: Props) {
  const [selectedSheet, setSelectedSheet] = useState("");
  const analysis = useMemo(() => analyzeTabularDocument(item, selectedSheet || undefined), [item, selectedSheet]);
  const [selectedColumn, setSelectedColumn] = useState("");
  const column = analysis?.columns.find((entry) => entry.name === selectedColumn) ?? analysis?.columns[0];
  const format = (value: number | undefined) => value == null ? "—" : new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 }).format(value);
  if (!analysis) return <section className="rounded-lg border bg-background p-3 text-xs"><div className="flex items-center justify-between"><strong>Analyse impossible</strong><Button size="icon" variant="ghost" onClick={onClose} aria-label="Fermer"><X className="size-4" /></Button></div><p className="mt-2 text-muted-foreground">Ce fichier ne contient pas de tableau CSV, JSON ou Excel exploitable.</p></section>;
  return (
    <section className="space-y-3 rounded-lg border bg-background p-3">
      <div className="flex items-start justify-between gap-2"><div className="min-w-0"><h3 className="text-sm font-semibold">Analyse locale : {analysis.title}</h3><p className="text-[11px] text-muted-foreground">{analysis.rowCount.toLocaleString("fr-FR")} lignes · {analysis.columns.length} colonnes{analysis.sheetName ? ` · feuille ${analysis.sheetName}` : ""} · calculs effectués sur cet appareil</p></div><Button size="icon" variant="ghost" onClick={onClose} aria-label="Fermer l’analyse"><X className="size-4" /></Button></div>
      {analysis.sheetNames.length > 1 && <div className="flex flex-wrap items-center gap-2"><label htmlFor="bersa-analysis-sheet" className="text-xs font-medium">Feuille Excel</label><select id="bersa-analysis-sheet" value={analysis.sheetName} onChange={(event) => { setSelectedSheet(event.target.value); setSelectedColumn(""); }} className="h-8 max-w-full rounded-md border bg-background px-2 text-xs">{analysis.sheetNames.map((name) => <option key={name} value={name}>{name}</option>)}</select></div>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{analysis.columns.map((entry) => <div key={entry.name} className="rounded-md bg-muted/50 p-2"><p className="truncate text-[10px] text-muted-foreground">{entry.name}</p><p className="text-sm font-semibold">{entry.kind === "numeric" ? format(entry.average) : entry.distinctCount}</p><p className="text-[10px] text-muted-foreground">{entry.kind === "numeric" ? "Moyenne" : `${entry.distinctCount} catégories distinctes`}</p></div>)}</div>
      {column && <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2"><label htmlFor="bersa-analysis-column" className="text-xs font-medium">Colonne à visualiser</label><select id="bersa-analysis-column" value={column.name} onChange={(event) => setSelectedColumn(event.target.value)} className="h-8 max-w-[65%] rounded-md border bg-background px-2 text-xs">{analysis.columns.map((entry) => <option key={entry.name} value={entry.name}>{entry.name}</option>)}</select></div>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%"><BarChart data={column.chart} margin={{ top: 8, right: 8, left: -18, bottom: 34 }}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="label" angle={-25} textAnchor="end" interval={0} tick={{ fontSize: 10 }} /><YAxis allowDecimals={false} tick={{ fontSize: 10 }} /><Tooltip /><Bar dataKey="value" name={column.kind === "numeric" ? "Effectif par intervalle" : "Nombre"} fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
        </div>
        {column.kind === "numeric" ? <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5"><Stat label="Somme" value={format(column.sum)} /><Stat label="Moyenne" value={format(column.average)} /><Stat label="Médiane" value={format(column.median)} /><Stat label="Minimum" value={format(column.min)} /><Stat label="Maximum" value={format(column.max)} /></div> : <p className="text-[11px] text-muted-foreground">{column.distinctCount} catégories distinctes. Le graphique présente les 12 catégories les plus fréquentes. Les catégories supplémentaires restent dans le fichier d’origine.</p>}
        <p className="text-[10px] text-muted-foreground">Valeurs manquantes ou non numériques : {column.missing}. Les graphiques numériques regroupent les valeurs en intervalles ; ils ne remplacent pas l’examen des données originales.</p>
      </div>}
      <details className="rounded-md border p-2"><summary className="cursor-pointer text-xs font-medium">Aperçu des 8 premières lignes</summary><div className="mt-2 overflow-x-auto"><table className="w-full border-collapse text-[10px]"><thead><tr>{analysis.columns.map((entry) => <th key={entry.name} className="border-b p-1 text-left">{entry.name}</th>)}</tr></thead><tbody>{analysis.previewRows.map((row, index) => <tr key={index}>{analysis.columns.map((entry) => <td key={entry.name} className="max-w-32 truncate border-b p-1">{String(row[entry.name] ?? "")}</td>)}</tr>)}</tbody></table></div></details>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div className="rounded-md bg-muted/50 p-2"><p className="text-[10px] text-muted-foreground">{label}</p><p className="text-xs font-semibold">{value}</p></div>;
}