import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppShell, PageHeader } from "@/components/AppShell";
import { BersaAITechnicalLab } from "@/components/BersaAITechnicalLab";
import { useAuth } from "@/hooks/use-auth";
import { listKnowledge, type KnowledgeItem } from "../../bersa-ai/src/local-knowledge";

export const Route = createFileRoute("/bersa-lm")({
  head: () => ({
    meta: [
      { title: "Moteur de recherche BERSA-LM | BERSA" },
      { name: "description", content: "Recherche documentaire multi-sources, consultation des références et conservation privée des documents dans BERSA-LM." },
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
        title="Moteur de recherche BERSA-LM"
        subtitle="Recherchez des documents scientifiques sur le Web et les catalogues publics, ouvrez les sources originales et enregistrez les documents accessibles dans votre espace BERSA."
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
