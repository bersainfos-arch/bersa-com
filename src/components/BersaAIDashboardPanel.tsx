import { BookOpenCheck, BrainCircuit, CheckCircle2, Clock3, FileText, ShieldCheck, Sparkles } from "lucide-react";

const capabilities = [
  "Respect du plan validé, rubrique par rubrique",
  "Rédaction académique, juridique et professionnelle",
  "Contrôle cohérent du nombre de mots",
  "Reprise sans perdre les sections déjà rédigées",
  "Références traçables et détection des sources manquantes",
  "Contrôle de cohérence, transitions et répétitions",
];

export function BersaAIDashboardPanel() {
  return (
    <section aria-labelledby="bersa-ai-dashboard-title" className="mx-4 mt-5 overflow-hidden rounded-2xl border border-[#d6b66c]/50 bg-gradient-to-br from-[#0a1f55] via-[#102c68] to-[#071735] text-white shadow-[0_10px_28px_rgba(8,28,74,0.22)]">
      <div className="relative p-4 sm:p-5">
        <div className="pointer-events-none absolute -right-12 -top-12 size-40 rounded-full border border-amber-300/15" />
        <div className="pointer-events-none absolute -right-5 -top-5 size-24 rounded-full border border-amber-300/20" />
        <div className="relative flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid size-12 shrink-0 place-items-center rounded-2xl border border-amber-300/40 bg-white/10">
              <BrainCircuit className="size-7 text-amber-300" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-200">Projet indépendant</p>
              <h2 id="bersa-ai-dashboard-title" className="mt-0.5 text-xl font-extrabold tracking-tight text-white">BERSA AI</h2>
              <p className="text-xs text-blue-100">Le futur moteur autonome de rédaction</p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-200/35 bg-amber-200/10 px-2.5 py-1 text-[10px] font-bold text-amber-100">
            <Clock3 className="size-3" /> En construction
          </span>
        </div>

        <div className="mt-4 rounded-xl border border-white/15 bg-white/[0.07] p-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Sparkles className="size-4 text-amber-300" />
            Un moteur conçu pour rédiger correctement
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-blue-100">
            BERSA AI prépare ses propres méthodes de rédaction longue, de contrôle scientifique et de continuité documentaire. Il reste séparé des fonctions IA actuellement utilisées dans l'application.
          </p>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {capabilities.map((item) => (
            <div key={item} className="flex items-start gap-2 text-xs leading-relaxed text-blue-50">
              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-300" />
              <span>{item}</span>
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-3">
          <div className="flex items-center gap-2 text-[11px] text-blue-100">
            <ShieldCheck className="size-4 text-emerald-300" />
            Gemini et Groq restent actifs
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-[10px] font-semibold text-amber-100">
            <BookOpenCheck className="size-3.5" /> Non connecté à l'Atelier
          </span>
        </div>
        <div className="mt-3 flex items-center gap-2 text-[10px] text-blue-200">
          <FileText className="size-3.5" />
          Espace de développement — aucune génération active pour le moment
        </div>
      </div>
    </section>
  );
}
