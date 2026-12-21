import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect, useRef } from "react";
import { HomeEditor } from "@/components/HomeEditor";
import { RedactionHub, ACADEMIC_TYPES } from "@/components/redaction-center/RedactionHub";
import { VisualGraphicEditor } from "@/components/redaction-center/VisualGraphicEditor";
import { AcademicProgressiveWriter } from "@/components/redaction-center/AcademicProgressiveWriter";
import type { ModelItem, GenerationFormData } from "@/lib/redaction-center/redaction-types";
import { supabase } from "@/integrations/supabase/client";
import { readActiveGeneration, rememberGeneration } from "@/lib/redaction-center/generation-session";

export const Route = createFileRoute("/redaction")({
  head: () => ({
    meta: [
      { title: "Centre de rédaction et création — BERSA" },
      { name: "description", content: "Atelier complet de rédaction académique assistée, conception graphique de flyers, affiches et documents professionnels sur papier A4." },
      { property: "og:title", content: "Centre de rédaction et création — BERSA" },
      { property: "og:description", content: "Composez mémoires, thèses, affiches, CV et correspondances officielles avec l'accompagnement BERSA." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: RedactionPage,
});

function RedactionPage() {
  const [view, setView] = useState<"hub" | "graphic" | "generating" | "editor">("hub");
  const [selectedGraphicModel, setSelectedGraphicModel] = useState<ModelItem | null>(null);
  const [activeGenerationData, setActiveGenerationData] = useState<(GenerationFormData & { academicPlanMode?: "generate_plan" | "start_writing" }) | null>(null);
  const userInitiatedNavigation = useRef(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem("bersa-document-id")) {
        userInitiatedNavigation.current = true;
        setView("editor");
        return;
      }
    } catch {}
    let active = true;
    void supabase.auth.getSession().then(({ data: auth }) => {
      // Ne jamais restaurer une ancienne session par-dessus une nouvelle demande
      // que l'utilisateur vient de lancer sur cet écran.
      if (!active || userInitiatedNavigation.current || !auth.session) return;
      const pending = readActiveGeneration(auth.session.user.id);
      if (pending) { setActiveGenerationData(pending); setView("generating"); }
    }).catch(() => {
      // L'écran d'accueil reste accessible si la lecture de session échoue.
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const targetType = params.get("type");
    if (targetType) {
      const match = ACADEMIC_TYPES.find((t) => t.id === targetType);
      if (match) {
        console.log("Document sélectionné par lien externe :", match.title);
      }
    }
  }, []);

  const handleOpenBlank = () => {
    userInitiatedNavigation.current = true;
    try {
      sessionStorage.removeItem("bersa-document-origin");
      localStorage.removeItem("bersa_current_draft_origin");
    } catch {}
    setView("editor");
  };

  const handleStartGeneration = (data: GenerationFormData & { academicPlanMode?: "generate_plan" | "start_writing" }) => {
    userInitiatedNavigation.current = true;
    setActiveGenerationData(data);
    setView("generating");
    void supabase.auth.getSession().then(({ data: auth }) => { if (auth.session) rememberGeneration(auth.session.user.id, data); });
  };

  const handleTransferToEditor = (title: string, fullHtml: string) => {
    try {
      sessionStorage.setItem("bersa-document-title", title);
      sessionStorage.setItem("bersa-document-html", fullHtml);
      sessionStorage.setItem("bersa-document-origin", "academic_generation");
      localStorage.setItem("bersa_current_draft_origin", "academic_generation");
    } catch {}
    setView("editor");
  };

  const handleOpenGraphicEditor = (model: ModelItem) => {
    userInitiatedNavigation.current = true;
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
