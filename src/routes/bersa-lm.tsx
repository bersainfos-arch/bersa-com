import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppShell, PageHeader } from "@/components/AppShell";
import { BersaAITechnicalLab } from "@/components/BersaAITechnicalLab";
import { useAuth } from "@/hooks/use-auth";
import { listKnowledge, type KnowledgeItem } from "../../bersa-ai/src/local-knowledge";

export const Route = createFileRoute("/bersa-lm")({
  head: () => ({
    meta: [
      { title: "BERSA-LM — Gestion du corpus | BERSA" },
      { name: "description", content: "Accès direct à la gestion et au contrôle du corpus BERSA-LM." },
    ],
  }),
  component: BersaLMPage,
});

function BersaLMPage() {
  const { user } = useAuth();
  const owner = user?.id ?? "guest";
  const [items, setItems] = useState<KnowledgeItem[]>([]);

  useEffect(() => {
    let active = true;
    void listKnowledge(owner)
      .then((result) => { if (active) setItems(result); })
      .catch(() => { if (active) setItems([]); });
    return () => { active = false; };
  }, [owner]);

  return (
    <AppShell>
      <PageHeader
        title="Espace BERSA-LM"
        subtitle="Accès direct à la vérification des droits, à la quarantaine privée et à la gestion du corpus scientifique."
      />
      <BersaAITechnicalLab
        owner={owner}
        items={items}
        engineReady={false}
        onActivateEngine={() => undefined}
      />
    </AppShell>
  );
}
