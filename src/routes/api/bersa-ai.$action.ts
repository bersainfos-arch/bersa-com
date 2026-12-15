// @ts-nocheck
import { createFileRoute } from "@tanstack/react-router";
import { readRuntimeEnvironment } from "@/lib/runtime-env.server";
import bersaWorker from "../../server";

type Action = "chat" | "research" | "health" | "image";

async function dispatch(request: Request, action: string): Promise<Response> {
  const expectedPath = `/api/bersa-ai/${action}`;
  const actualPath = new URL(request.url).pathname;
  if (actualPath !== expectedPath || !["chat", "research", "health", "image"].includes(action)) {
    return Response.json({ error: "Service BERSA AI introuvable." }, { status: 404 });
  }

  // Reuse the single Worker handler and its existing AI binding. This route is
  // a TanStack fallback so the API remains reachable even when Nitro does not
  // dispatch the custom Worker entry directly.
  const runtime = await readRuntimeEnvironment();
  return bersaWorker.fetch(request, runtime, {});
}

export const Route = createFileRoute("/api/bersa-ai/$action")({
  server: {
    handlers: {
      GET: async ({ request, params }) => dispatch(request, params.action),
      HEAD: async ({ request, params }) => dispatch(request, params.action),
      POST: async ({ request, params }) => dispatch(request, params.action),
    },
  },
});
