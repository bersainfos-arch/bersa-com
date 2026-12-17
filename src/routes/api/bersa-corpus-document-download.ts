// @ts-nocheck
import { createFileRoute } from "@tanstack/react-router";
import { authenticateBersaWorkerRequest } from "@/lib/bersa-worker-auth";
import { readRuntimeEnvironment } from "@/lib/runtime-env.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getServerBersaSourceRightsReviewRegistry } from "../../../bersa-ai/model/source-rights-review-registry.server";

const DOSSIERS = new Set(["general", "education", "science", "mathematics", "law-governance", "history-culture", "technology", "economy-development", "health", "environment"]);
const MAX_BYTES = 10 * 1024 * 1024;
const TRUSTED_SOURCE_HOSTS = new Set([
  "wikipedia.org","wikimedia.org","arxiv.org","europepmc.org","ncbi.nlm.nih.gov","plos.org","zenodo.org","doaj.org","osf.io","creativecommons.org",
  "nature.com","science.org","sciencemag.org","cell.com","elsevier.com","sciencedirect.com","springer.com","springeropen.com","wiley.com","onlinelibrary.wiley.com",
  "tandfonline.com","taylorfrancis.com","sagepub.com","frontiersin.org","mdpi.com","hindawi.com","biomedcentral.com","bmj.com","thelancet.com","nejm.org",
  "jamanetwork.com","annualreviews.org","cambridge.org","oxfordacademic.com","oup.com","jstor.org","projectmuse.org","aps.org","aip.org","acs.org","rsc.org",
  "ieee.org","acm.org","ssrn.com","biorxiv.org","medrxiv.org","researchsquare.com","core.ac.uk","semanticscholar.org","openalex.org","crossref.org","datacite.org",
  "un.org","who.int","unesco.org","worldbank.org","oecd.org","imf.org","wipo.int","ohchr.org","europa.eu","legislation.gov.uk","gov.uk",
  "leganet.cd","droitcongolais.info","gouv.cd","presidence.cd","assemblee-nationale.cd","senat.cd"
]);

function allowedHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  // Les Workers ne permettent pas ici d'épingler une résolution DNS sûre.
  // Le téléchargement serveur est donc limité à des domaines éditeurs connus.
  if (!host || host.includes(":") || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return false;
  if (!host.includes(".") || host === "localhost" || /\.(?:localhost|local|internal|test|invalid|example)$/.test(host)) return false;
  return TRUSTED_SOURCE_HOSTS.some((domain) => host === domain || host.endsWith("." + domain));
}
function safeUrl(raw: string) {
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password || !allowedHost(url.hostname)) {
    throw new Error("Téléchargement refusé : domaine HTTPS non pris en charge.");
  }
  return url;
}
async function authorize(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return { response: Response.json({ error: "Origine non autorisée." }, { status: 403 }) };
  const environment = await readRuntimeEnvironment();
  const auth = await authenticateBersaWorkerRequest(request, environment);
  if (!auth.authenticated) return { response: Response.json({ error: "Session opérateur requise." }, { status: auth.reason === "unavailable" ? 503 : 401 }) };
  const ids = typeof environment["BERSA_TRAINING_OPERATOR_USER_IDS"] === "string"
    ? new Set(environment["BERSA_TRAINING_OPERATOR_USER_IDS"].split(",").map((v) => v.trim()).filter(Boolean)) : new Set();
  if (!ids.has(auth.identity.userId)) return { response: Response.json({ error: "Compte non autorisé à télécharger les documents BERSA." }, { status: 403 }) };
  return { identity: auth.identity };
}
async function handleDownload(request: Request) {
  const access = await authorize(request);
  if (access.response) return access.response;
  const url = new URL(request.url);
  const dossierId = url.searchParams.get("dossierId") || "";
  const candidateId = url.searchParams.get("candidateId") || "";
  if (!DOSSIERS.has(dossierId) || !/^[a-f0-9]{64}$/.test(candidateId)) return Response.json({ error: "Dossier ou source invalide." }, { status: 400 });
  try {
    const registry = getServerBersaSourceRightsReviewRegistry();
    const rights = await registry.getApprovedCorpusEvidence(dossierId, candidateId);
    if (!rights) return Response.json({ error: "Approuvez d’abord les droits du document exact avant son téléchargement dans la quarantaine." }, { status: 403 });
    const { data, error } = await supabaseAdmin.rpc("bersa_list_source_candidates", { p_dossier_id: dossierId, p_limit: 5000 });
    if (error) throw new Error(error.message);
    const candidate = Array.isArray(data) ? data.find((item) => item.candidateId === candidateId) : null;
    if (!candidate || typeof candidate.canonicalUrl !== "string") return Response.json({ error: "Source introuvable." }, { status: 404 });
    let current = safeUrl(candidate.canonicalUrl);
    let response: Response | undefined;
    for (let hop = 0; hop < 4; hop += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        response = await fetch(current.toString(), {
          redirect: "manual", signal: controller.signal,
          headers: { accept: "application/pdf,application/xhtml+xml,text/html,application/xml,text/xml,text/plain;q=0.9,*/*;q=0.1", "user-agent": "BERSA-LM-Document-Intake/1.0" },
          cache: "no-store",
        });
      } finally { clearTimeout(timer); }
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location || hop === 3) throw new Error("Redirection du document impossible à vérifier.");
        current = safeUrl(new URL(location, current).toString());
        continue;
      }
      break;
    }
    if (!response?.ok) throw new Error("Le document source ne répond pas correctement (HTTP " + (response?.status ?? "inconnu") + ").");
    let contentType = (response.headers.get("content-type") || "application/octet-stream").split(";")[0].trim().toLowerCase();
    const allowedType = ["application/pdf", "text/html", "application/xhtml+xml", "application/xml", "text/xml", "text/plain", "application/octet-stream"];
    if (!allowedType.includes(contentType)) throw new Error("Format source non pris en charge (" + contentType + ").");

    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > MAX_BYTES) throw new Error("Document supérieur à 10 Mio : téléchargement direct refusé.");
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Contenu du document inaccessible.");
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BYTES) { await reader.cancel(); throw new Error("Document supérieur à 10 Mio : téléchargement interrompu."); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const isPdfSignature = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
    if (contentType === "application/octet-stream" && isPdfSignature) contentType = "application/pdf";
    if (contentType === "application/pdf" && !isPdfSignature) {
      throw new Error("Le serveur n’a pas renvoyé un fichier PDF valide.");
    }
    if (contentType === "application/octet-stream") {
      throw new Error("Le serveur a renvoyé un fichier binaire non identifié. Vérifiez le lien direct du document.");
    }
    const name = (candidate.title || "document-bersa").normalize("NFKD").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 70) || "document-bersa";
    return new Response(bytes, {
      headers: {
        "content-type": contentType,
        "content-disposition": 'attachment; filename="' + name + (contentType === "application/pdf" ? ".pdf" : contentType.includes("xml") ? ".xml" : contentType === "text/plain" ? ".txt" : ".html") + '"',
        "content-length": String(bytes.byteLength),
        "cache-control": "no-store",
        "x-bersa-source-url": current.toString(),
        "x-bersa-rights-review": rights.reviewId,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Téléchargement du document impossible.";
    return Response.json({ error: message.slice(0, 400) }, { status: 422, headers: { "cache-control": "no-store" } });
  }
}
export const Route = createFileRoute("/api/bersa-corpus-document-download")({
  server: { handlers: { GET: async ({ request }) => handleDownload(request) } },
});
