import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { HomeEditor } from "@/components/HomeEditor";
import { RedactionHub } from "@/components/redaction-center/RedactionHub";
import { VisualGraphicEditor } from "@/components/redaction-center/VisualGraphicEditor";
import { AcademicProgressiveWriter } from "@/components/redaction-center/AcademicProgressiveWriter";
import type { ModelItem, GenerationFormData } from "@/lib/redaction-center/redaction-types";

export const Route = createFileRoute("/redaction")({
  head: () => ({
    meta: [
      { title: "Centre Intelligent de Rédaction — BERSA" },
      { name: "description", content: "Création documentaire et visuelle assistée par BERSA." },
      { property: "og:title", content: "Centre Intelligent de Rédaction — BERSA" },
      { property: "og:description", content: "Espace complet de rédaction et communication BERSA." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: RedactionRouteComponent,
});

function RedactionRouteComponent() {
  const [view, setView] = useState<"hub" | "generating" | "editor" | "graphic">("hub");
  const [selectedGraphicModel, setSelectedGraphicModel] = useState<ModelItem | null>(null);
  const [activeGenerationData, setActiveGenerationData] = useState<(GenerationFormData & { academicPlanMode?: "generate_plan" | "start_writing" }) | null>(null);

  // 1. Ouverture de la page blanche dans l'atelier Word A4 existant
  const handleOpenBlank = () => {
    setView("editor");
  };

  // 2. Génération : lance le rédacteur progressif pour les mémoires et thèses
  const handleStartGeneration = (data: GenerationFormData & { academicPlanMode?: "generate_plan" | "start_writing" }) => {
    const isThesisOrMemoire =
      data.modelId?.includes("memoire") ||
      data.modelId?.includes("these") ||
      Boolean(data.academicPlanMode);

    if (isThesisOrMemoire) {
      setActiveGenerationData(data);
      setView("generating");
    } else {
      // Pour les autres formats (lettres, contrats, etc.), injection directe dans l'atelier existant
      try {
        sessionStorage.setItem("bersa_pending_generation", JSON.stringify(data));
      } catch {}
      setView("editor");
    }
  };

  // 3. Transfert automatique vers l'atelier Word existant (HomeEditor)
  const handleTransferToEditor = (title: string, fullHtml: string) => {
    try {
      sessionStorage.setItem("bersa-document-title", title);
      sessionStorage.setItem("bersa-document-html", fullHtml);
    } catch {}
    setView("editor");
  };

  // 4. Modèles graphiques : ouvre le Studio Visuel
  const handleOpenGraphicEditor = (model: ModelItem) => {
    setSelectedGraphicModel(model);
    setView("graphic");
  };

   if (view === "graphic" && selectedGraphicModel) {
    return (
      <VisualGraphicEditor
        model={selectedGraphicModel}
        onBack={() => setView("hub")}
      />
    );
  }

  if (view === "generating" && activeGenerationData) {
    return (
      <AcademicProgressiveWriter
        data={activeGenerationData}
        onTransferToEditor={handleTransferToEditor}
        onBackToHub={() => setView("hub")}
      />
    );
  }

  if (view === "editor") {
    return (
      <div className="relative">
        <HomeEditor />
      </div>
    );
  }

  return (
    <RedactionHub
      onOpenBlank={handleOpenBlank}
      onStartGeneration={handleStartGeneration}
      onOpenGraphicEditor={handleOpenGraphicEditor}
    />
  );
}

  return (
    <RedactionHub
      onOpenBlank={handleOpenBlank}
      onStartGeneration={handleStartGeneration}
      onOpenGraphicEditor={handleOpenGraphicEditor}
    />
  );
}
