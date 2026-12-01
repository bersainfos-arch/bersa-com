import { useState, useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { HomeEditor } from "@/components/HomeEditor";
import { RedactionHub, ACADEMIC_TYPES } from "@/components/redaction-center/RedactionHub";
import { VisualGraphicEditor } from "@/components/redaction-center/VisualGraphicEditor";
import { AcademicProgressiveWriter } from "@/components/redaction-center/AcademicProgressiveWriter";
import { supabase } from "@/integrations/supabase/client";
import { readActiveGeneration, rememberGeneration } from "@/lib/redaction-center/generation-session";
import type { ModelItem, GenerationFormData } from "@/lib/redaction-center/redaction-types";

export const Route = createFileRoute("/redaction")({
  head: () => ({
    meta: [
      { title: "Centre Intelligent de Rédaction — BERSA" },
      { name: "description", content: "Rédaction scientifique et universitaire assistée : mémoires, thèses, articles et ouvrages." },
      { property: "og:title", content: "Centre Intelligent de Rédaction — BERSA" },
      { property: "og:description", content: "Rédigez mémoires, thèses, articles et ouvrages avec structure scientifique rigoureuse." },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "https://bersa-com.lovable.app/og-image.png" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "https://bersa-com.lovable.app/og-image.png" },
    ],
  }),
  component: RedactionRouteComponent,
});

function RedactionRouteComponent() {
  const [view, setView] = useState<"hub" | "generating" | "editor" | "graphic">("hub");
  const [selectedGraphicModel, setSelectedGraphicModel] = useState<ModelItem | null>(null);
  const [activeGenerationData, setActiveGenerationData] = useState<(GenerationFormData & { academicPlanMode?: "generate_plan" | "start_writing" }) | null>(null);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data: auth }) => {
      if (!auth.session) return;
      const pending = readActiveGeneration(auth.session.user.id);
      if (pending) { setActiveGenerationData(pending); setView("generating"); }
    });
  }, []);

  // Détection du paramètre URL direct issu du partage externe (?type=memoire_fin_etudes)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const targetType = params.get("type");
    if (targetType) {
      const match = ACADEMIC_TYPES.find((t) => t.id === targetType);
      if (match) {
        // Préparation du type sélectionné par le lien partagé
        console.log("Document sélectionné par lien externe :", match.title);
      }
    }
  }, []);

  const handleOpenBlank = () => {
    setView("editor");
  };

  const handleStartGeneration = (data: GenerationFormData & { academicPlanMode?: "generate_plan" | "start_writing" }) => {
    setActiveGenerationData(data);
    setView("generating");
    void supabase.auth.getSession().then(({ data: auth }) => { if (auth.session) rememberGeneration(auth.session.user.id, data); });
  };

  const handleTransferToEditor = (title: string, fullHtml: string) => {
    try {
      sessionStorage.setItem("bersa-document-title", title);
      sessionStorage.setItem("bersa-document-html", fullHtml);
    } catch {}
    setView("editor");
  };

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
