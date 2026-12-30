import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  Navigate,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";

import { useEffect, type ReactNode } from "react";
import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { I18nProvider } from "../lib/i18n";
import { Toaster } from "../components/ui/sonner";
import { toast } from "sonner";

function NotFoundComponent() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  if (pathname === "/index" || pathname === "/index/" || pathname.startsWith("/auth")) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <h1 className="text-7xl font-bold text-foreground">404</h1>
      <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        The page you're looking for doesn't exist or has been moved.
      </p>
      <div className="mt-6">
        <Link
          to="/"
          className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Go home
        </Link>
      </div>
    </div>
  );
}


function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, interactive-widget=resizes-content, viewport-fit=cover" },
      { title: "BERSA — Berceau du Savoir" },
      { name: "description", content: "Le berceau du savoir, au service de votre plume." },
      { name: "theme-color", content: "#0b1f6b" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/icon-512.png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useEffect(() => {
    // Vite dispatches this event when a lazy-loaded chunk is missing, for
    // example when an editor tab outlives a production deployment. Reload once
    // so the browser receives the HTML and chunk manifest from the same build.
    const onPreloadError = (event: Event) => {
      // Never reload the live editor automatically: its document may contain
      // unsaved changes. HomeEditor reports the failed export and keeps the
      // current document open so the user can save it before refreshing.
      if (window.location.pathname.startsWith("/redaction")) return;
      const payload = (event as Event & { payload?: unknown }).payload;
      const message = payload instanceof Error ? payload.message : String(payload ?? "module-preload");
      const recoveryKey = `bersa-preload-recovery:${window.location.pathname}:${message.slice(0, 160)}`;
      try {
        if (sessionStorage.getItem(recoveryKey)) return;
        sessionStorage.setItem(recoveryKey, "1");
      } catch {
        // Without session storage, do not risk an automatic reload loop.
        return;
      }
      event.preventDefault();
      window.location.reload();
    };
    window.addEventListener("vite:preloadError", onPreloadError);

    if (!("serviceWorker" in navigator)) {
      return () => window.removeEventListener("vite:preloadError", onPreloadError);
    }
    const onWorkerMessage = (event: MessageEvent<{ type?: string; version?: string }>) => {
      if (event.data?.type !== "BERSA_APP_UPDATED" || !event.data.version) return;
      const isWriterEditor = window.location.pathname.startsWith("/redaction");
      const reloadKey = `bersa-app-updated:${event.data.version}`;
      try {
        if (sessionStorage.getItem(reloadKey)) return;
        sessionStorage.setItem(reloadKey, "1");
      } catch {
        // Without session storage, avoid repeated reloads on constrained devices.
        return;
      }
      if (isWriterEditor) {
        // Ne jamais perdre un document non enregistré : proposer une action
        // explicite et rappeler de sauvegarder avant de charger le nouveau bundle.
        toast.info("Une nouvelle version de BERSA Writer est disponible.", {
          description: "Enregistrez d’abord votre document, puis actualisez pour appliquer la mise à jour.",
          duration: Infinity,
          action: {
            label: "Actualiser",
            onClick: () => window.location.reload(),
          },
        });
        return;
      }
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("message", onWorkerMessage);
    void navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
    return () => {
      window.removeEventListener("vite:preloadError", onPreloadError);
      navigator.serviceWorker.removeEventListener("message", onWorkerMessage);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <Outlet />
        <Toaster />
      </I18nProvider>
    </QueryClientProvider>
  );
}

