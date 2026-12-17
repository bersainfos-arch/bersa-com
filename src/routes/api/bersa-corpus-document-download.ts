// @ts-nocheck
import { createFileRoute } from "@tanstack/react-router";
import { authenticateBersaWorkerRequest } from "@/lib/bersa-worker-auth";
import { readRuntimeEnvironment } from "@/lib/runtime-env.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getServerBersaSourceRightsReviewRegistry } from "../../../bersa-ai/model/source-rights-review-registry.server";
import { isTrustedBersaSourceUrl } from "../../../bersa-ai/model/document-source-url";
import { handleBersaCorpusDocumentQuarantine } from "./bersa-corpus-document-quarantine";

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
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443") || !allowedHost(url.hostname)) {
    throw new Error("Téléchargement refusé : domaine HTTPS non pris en charge.");
  }
  return url;
}
async function fetchTrustedDocument(initial: URL) {
  let current = initial;
  for (let hop = 0; hop < 4; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    let response: Response;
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
      const next = safeUrl(new URL(location, current).toString());
      if (!isTrustedBersaSourceUrl(next.toString())) {
        throw new Error("Redirection vers un autre domaine : vérification des droits du document exact requise.");
      }
      current = next;
      continue;
    }
    return { response, url: current };
  }
  throw new Error("Trop de redirections pour cette source.");
}
async function readLimitedBody(response: Response) {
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
  return bytes;
}
function findDocumentLinks(html: string, pageUrl: URL) {
  const links: Array<{ url: URL; score: number }> = [];
  const add = (raw: string, hint: string) => {
    const href = raw.replace(/&amp;/gi, "&").trim();
    if (!href || /^(?:#|javascript:|mailto:|data:)/i.test(href)) return;
    try {
      const url = safeUrl(new URL(href, pageUrl).toString());
      if (!isTrustedBersaSourceUrl(url.toString())) return;
      const path = url.pathname.toLowerCase();
      let score = 0;
      if (/\.pdf(?:$|[?#])/i.test(path)) score += 120;
      else if (/\.(?:xml|jats|tei)$/i.test(path)) score += 75;
      else if (/\.txt$/i.test(path)) score += 55;
      else if (/\.(?:docx?|odt|epub|pptx?|xlsx?)$/i.test(path)) score += 15;
      else if (/\.(?:png|jpe?g)$/i.test(path)) score += 90;
      if (/citation_pdf_url|download|full.?text|article|pdf|document|content-type/i.test(hint)) score += 25;
      if (score > 0 && !links.some((item) => item.url.toString() === url.toString())) links.push({ url, score });
    } catch { /* lien externe ou non sûr : ignoré */ }
  };
  const patterns = [
    /<a\b[^>]*href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>/gi,
    /<link\b[^>]*href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>/gi,
    /<(?:iframe|embed)\b[^>]*src\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>/gi,
    /<object\b[^>]*data\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>/gi,
    /<meta\b[^>]*(?:name|property)\s*=\s*["']citation_pdf_url["'][^>]*content\s*=\s*["']([^"']+)["'][^>]*>/gi,
  ];
  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(html)) && links.length < 100) {
      const raw = match.slice(1).find((value) => Boolean(value)) || "";
      add(raw, match[0] || "");
    }
  }
  const citationPdf = html.match(/<meta\b[^>]*content\s*=\s*["']([^"']+)["'][^>]*(?:name|property)\s*=\s*["']citation_pdf_url["'][^>]*>/i);
  if (citationPdf?.[1]) add(citationPdf[1], "citation_pdf_url");
  return links.sort((a, b) => b.score - a.score).slice(0, 12);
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
    let fetched = await fetchTrustedDocument(current);
    let response = fetched.response;
    current = fetched.url;
    if (!response.ok) throw new Error("Le document source ne répond pas correctement (HTTP " + response.status + ").");
    let contentType = (response.headers.get("content-type") || "application/octet-stream").split(";")[0].trim().toLowerCase();
    let bytes = await readLimitedBody(response);
    const isHtml = contentType === "text/html" || contentType === "application/xhtml+xml";
    if (isHtml) {
      const html = new TextDecoder("utf-8").decode(bytes);
      const documentLinks = findDocumentLinks(html, current);
      for (const item of documentLinks) {
        try {
          const linked = await fetchTrustedDocument(item.url);
          if (!linked.response.ok) continue;
          const linkedType = (linked.response.headers.get("content-type") || "application/octet-stream").split(";")[0].trim().toLowerCase();
          if (!["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/xml", "text/xml", "text/plain", "application/xhtml+xml", "text/html", "image/png", "image/jpeg", "application/octet-stream"].includes(linkedType)) continue;
          const linkedBytes = await readLimitedBody(linked.response);
          const pdf = linkedBytes[0] === 0x25 && linkedBytes[1] === 0x50 && linkedBytes[2] === 0x44 && linkedBytes[3] === 0x46 && linkedBytes[4] === 0x2d;
          const docx = linkedBytes[0] === 0x50 && linkedBytes[1] === 0x4b && linkedBytes[2] === 0x03 && linkedBytes[3] === 0x04
            && (/\.docx(?:$|[?#])/i.test(item.url.pathname) || /\.docx\b/i.test(linked.response.headers.get("content-disposition") || ""));
          const normalizedType = linkedType === "application/octet-stream" && pdf ? "application/pdf"
            : linkedType === "application/octet-stream" && docx ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : linkedType;
          const imageSignatureValid = normalizedType === "image/png"
            ? linkedBytes.length >= 8 && linkedBytes[0] === 0x89 && linkedBytes[1] === 0x50 && linkedBytes[2] === 0x4e && linkedBytes[3] === 0x47
            : normalizedType === "image/jpeg" ? linkedBytes[0] === 0xff && linkedBytes[1] === 0xd8 && linkedBytes[2] === 0xff : true;
          if (normalizedType === "application/octet-stream" || (normalizedType === "application/pdf" && !pdf) || !imageSignatureValid) continue;
          response = linked.response;
          current = linked.url;
          contentType = normalizedType;
          bytes = linkedBytes;
          break;
        } catch { /* essayer le prochain lien direct autorisé */ }
      }
    }
    const allowedType = ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/html", "application/xhtml+xml", "application/xml", "text/xml", "text/plain", "image/png", "image/jpeg", "application/octet-stream"];
    if (!allowedType.includes(contentType)) throw new Error("Format source non pris en charge (" + contentType + ").");
    const isPdfSignature = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
    if (contentType === "application/octet-stream" && isPdfSignature) contentType = "application/pdf";
    const isDocxSignature = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
    const docxFileName = /\.docx(?:$|[?#])/i.test(current.pathname) || /\.docx\b/i.test(response.headers.get("content-disposition") || "");
    if (contentType === "application/octet-stream" && isDocxSignature && docxFileName) contentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    if (contentType === "application/pdf" && !isPdfSignature) throw new Error("Le serveur n’a pas renvoyé un fichier PDF valide.");
    if (contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" && !isDocxSignature) throw new Error("Le serveur n’a pas renvoyé un fichier Word DOCX valide.");
    const isPngSignature = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const isJpegSignature = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    let quarantineStatus = "not-requested";
    let quarantineError = "";
    let quarantineDocumentId = "";
    let quarantineSha256 = "";
    if (url.searchParams.get("quarantine") === "1") {
      try {
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
        }
        const quarantineRequest = new Request(new URL("/api/bersa-corpus-document-quarantine", request.url), {
          method: "POST",
          headers: {
            authorization: request.headers.get("authorization") || "",
            origin: new URL(request.url).origin,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            dossierId, candidateId, contentType,
            sourceEncoding: "base64",
            sourceUrl: current.toString(),
            sourceContent: btoa(binary),
          }),
        });
        const quarantineResponse = await handleBersaCorpusDocumentQuarantine(quarantineRequest);
        const quarantineResult = await quarantineResponse.json().catch(() => ({}));
        if (quarantineResponse.ok) {
          quarantineStatus = "quarantined";
          quarantineDocumentId = quarantineResult.document?.documentId || quarantineResult.document?.document_id || "";
          quarantineSha256 = quarantineResult.document?.sha256 || "";
        } else if (quarantineResponse.status === 422 && quarantineResult.ocrRequired === true) {
          quarantineStatus = "ocr-required";
          quarantineError = String(quarantineResult.error || "OCR requis pour ce document.");
        } else {
          quarantineStatus = "failed";
          quarantineError = String(quarantineResult.error || "Conservation privée impossible.");
        }
      } catch (error) {
        quarantineStatus = "failed";
        quarantineError = error instanceof Error ? error.message : "Conservation privée impossible.";
      }
    }
    if ((contentType === "image/png" && !isPngSignature) || (contentType === "image/jpeg" && !isJpegSignature)) {
      throw new Error("Le fichier image reçu ne correspond pas à son format déclaré.");
    }
    if (contentType === "application/octet-stream") throw new Error("Le serveur a renvoyé un fichier binaire non identifié.");
    const name = (candidate.title || "document-bersa").normalize("NFKD").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 70) || "document-bersa";
    return new Response(bytes, {
      headers: {
        "content-type": contentType,
        "content-disposition": 'attachment; filename="' + name + (contentType === "application/pdf" ? ".pdf" : contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ? ".docx" : contentType.includes("xml") ? ".xml" : contentType === "text/plain" ? ".txt" : contentType === "image/png" ? ".png" : contentType === "image/jpeg" ? ".jpg" : ".html") + '"',
        "content-length": String(bytes.byteLength),
        "cache-control": "no-store",
        "x-bersa-source-url": current.toString(),
        "x-bersa-rights-review": rights.reviewId,
        "x-bersa-quarantine-status": quarantineStatus,
        "x-bersa-quarantine-error": quarantineError.slice(0, 300),
        "x-bersa-quarantine-document-id": quarantineDocumentId,
        "x-bersa-quarantine-sha256": quarantineSha256,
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
