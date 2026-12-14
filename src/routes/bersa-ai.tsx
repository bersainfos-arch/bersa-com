import { createFileRoute } from "@tanstack/react-router";
import { AppShell, PageHeader } from "@/components/AppShell";
import { BrainCircuit, CheckCircle2, Clock3, FileText, ShieldCheck } from "lucide-react";

export const Route = createFileRoute("/bersa-ai")({
  head: () => ({
    meta: [
      { title: "BERSA AI — En construction | BERSA" },
      { name: "description", content: "Espace de présentation du futur moteur autonome BERSA AI." },
    ],
  }),
  component: BersaAIPage,
});

const plannedCapabilities = [
  "Rédaction approfondie de mémoires, thèses, articles, rapports et livres",
  "Respect du plan validé et progression rubrique par rubrique",
  "Contrôle du nombre de mots et de la cohérence globale",
  "Reprise fiable des documents longs après interruption",
  "Recherche documentaire et gestion de références vérifiables",
];

function BersaAIPage() {
  return (
    <AppShell>
      <PageHeader
        title="BERSA AI"
        subtitle="Le futur moteur autonome d'intelligence artificielle de BERSA"
      />
      <main className="mx-auto max-w-4xl px-4 py-6">
        <section className="overflow-hidden rounded-2xl border border-amber-300/50 bg-gradient-to-br from-[#0a1f55] via-[#102c68] to-[#071735] p-5 text-white shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="grid size-12 place-items-center rounded-2xl border border-amber-300/40 bg-white/10">
                <BrainCircuit className="size-7 text-amber-300" />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-200">Projet indépendant</p>
                <h2 className="text-2xl font-extrabold">BERSA AI</h2>
                <p className="text-xs text-blue-100">Un moteur conçu pour la recherche et la rédaction de qualité.</p>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-200/35 bg-amber-200/10 px-2.5 py-1 text-[10px] font-bold text-amber-100">
              <Clock3 className="size-3" /> En construction
            </span>
          </div>
          <p className="mt-5 text-sm leading-relaxed text-blue-50">
            Cet espace présente le développement de la future intelligence artificielle propre à BERSA. Ses modules sont construits séparément et ne sont pas encore connectés aux outils de rédaction de l'application.
          </p>
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-300/25 bg-emerald-300/10 p-3 text-sm text-emerald-100">
            <ShieldCheck className="size-5 shrink-0" />
            Gemini et Groq continuent de fonctionner pour les fonctionnalités IA actuelles.
          </div>
        </section>

        <section className="mt-6 rounded-2xl border bg-card p-4">
          <h3 className="flex items-center gap-2 font-bold text-foreground">
            <FileText className="size-5 text-primary" />
            Capacités en cours de développement
          </h3>
          <ul className="mt-4 space-y-3">
            {plannedCapabilities.map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                {item}
              </li>
            ))}
          </ul>
        </section>

        <p className="mt-5 text-center text-xs leading-relaxed text-muted-foreground">
          Aucun outil de génération n'est activé ici pour le moment. L'intégration sera réalisée uniquement après les tests et la validation du moteur BERSA AI.
        </p>
      </main>
    </AppShell>
  );
}
