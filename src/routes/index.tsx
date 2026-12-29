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
  // L'accueil général est toujours la première page après l'ouverture.
  // Une session de rédaction sauvegardée reste intacte et peut être reprise
  // volontairement depuis l'Atelier ; elle ne doit jamais détourner le démarrage.
  return (
    <AuthGate>
      <Home />
    </AuthGate>
  );
}
