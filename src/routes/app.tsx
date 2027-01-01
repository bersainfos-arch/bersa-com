import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const HomeEditor = lazy(() => import("@/components/HomeEditor").then((module) => ({ default: module.HomeEditor })));

function WriterLoading() {
  return (
    <div className="flex min-h-[45vh] items-center justify-center px-4" role="status" aria-live="polite">
      <span className="text-sm text-muted-foreground">Préparation de BERSA Writer…</span>
    </div>
  );
}

export const Route = createFileRoute("/app")({
  head: () => ({
    meta: [
      { title: "BERSA Writer — Atelier de rédaction" },
      { name: "description", content: "Atelier de rédaction BERSA sur papier avec import et modification de documents." },
      { property: "og:title", content: "BERSA Writer — Atelier de rédaction" },
      { property: "og:description", content: "Importez, modifiez et enregistrez vos documents dans BERSA Writer." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <Suspense fallback={<WriterLoading />}>
      <HomeEditor />
    </Suspense>
  ),
});
