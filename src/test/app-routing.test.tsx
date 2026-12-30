import { readFileSync } from "node:fs";
import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });
  it("keeps the general home page as the unconditional application entry", () => {
    const source = readFileSync("src/routes/index.tsx", "utf8");

    expect(source).toContain("component: HomeRoute");
    expect(source).toContain("<Home />");
    expect(source).toContain("<AuthGate>");
    expect(source).not.toContain("readActiveGeneration");
    expect(source).not.toContain('navigate({ to: "/redaction" })');
  });

  it("offers a safe manual refresh when a service-worker update reaches the live Writer editor", () => {
    const source = readFileSync("src/routes/__root.tsx", "utf8");

    // Chunk errors still never reload the editor automatically.
    expect(source).toContain('if (window.location.pathname.startsWith("/redaction")) return;');
    // A service-worker update must now be visible and actionable without
    // silently discarding an unsaved document.
    expect(source).toContain('toast.info("Une nouvelle version de BERSA Writer est disponible."');
    expect(source).toContain("Enregistrez d’abord votre document");
    expect(source).toContain('label: "Actualiser"');
    expect(source).toContain("onClick: () => window.location.reload()");
  });

});
