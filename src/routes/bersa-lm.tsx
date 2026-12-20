import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";
import { BersaAITechnicalLab } from "@/components/BersaAITechnicalLab";
import { useAuth } from "@/hooks/use-auth";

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
  return (
    <AppShell>
      <BersaAITechnicalLab owner={owner} />
    </AppShell>
  );
}
