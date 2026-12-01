import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { readActiveGeneration } from "@/lib/redaction-center/generation-session";
import { createFileRoute } from "@tanstack/react-router";
import { Home } from "@/components/Home";
import { AuthGate } from "@/components/AuthGate";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "BERSA — Le berceau du savoir" },
      { name: "description", content: "Plateforme BERSA : modèles de documents, atelier de rédaction, formations et bibliothèque de recherche." },
      { property: "og:title", content: "BERSA — Le berceau du savoir" },
      { property: "og:description", content: "Transformez vos idées en résultats au service de votre plume." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HomeRoute,
});

function HomeRoute() {
  const navigate = useNavigate();
  useEffect(() => {
    void supabase.auth.getSession().then(({ data: auth }) => {
      if (auth.session && readActiveGeneration(auth.session.user.id)) void navigate({ to: "/redaction" });
    });
  }, [navigate]);
  return (
    <AuthGate>
      <Home />
    </AuthGate>
  );
}
