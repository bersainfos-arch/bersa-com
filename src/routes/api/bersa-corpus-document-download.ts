// @ts-nocheck
import { createFileRoute } from "@tanstack/react-router";
import { authenticateBersaWorkerRequest } from "@/lib/bersa-worker-auth";
import { readRuntimeEnvironment } from "@/lib/runtime-env.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { isAllowedTrustedDocumentRedirect, isSafeBersaPublicHttpsUrl, isTrustedBersaSourceUrl } from "../../../bersa-ai/model/document-source-url";
import { handleBersaCorpusDocumentQuarantine } from "./bersa-corpus-document-quarantine";
import { extractBersaDocumentText } from "../../../bersa-ai/model/dossier-document-extraction";
import { resolveBersaDocumentMediaType } from "../../../bersa-ai/model/document-media-type";
import { syncBersaDiscoveredSourcesWithServer } from "../../../bersa-ai/model/source-candidate-discovery.server";\nimport { BERSA_MAX_DOCUMENT_CHARACTERS } from "../../../bersa-ai/model/document-limits";

const DOSSIERS = new Set(["general", "education", "science", "mathematics", "law-governance", "history-culture", "technology", "economy-development", "health", "environment"]);
const MAX_BYTES = 47 * 1024 * 1024;
const robotsPolicyCache = new Map<string, { expiresAt: number; rules: Array<{ allow: boolean; path: string }>; denied: boolean }>();

async function assertDocumentRobotsAllows(target: URL) {
  const origin = target.origin, now = Date.now();
  let policy = robotsPolicyCache.get(origin);
  if (!policy || policy.expiresAt <= now) {
    try {
      const response = await fetch(origin + "/robots.txt", {
        redirect: "manual",
        headers: { "user-agent": "BERSA-LM-Document-Intake/1.0" },
        signal: AbortSignal.timeout(2500),
        cache: "no-store",
      });
      if (response.status === 404 || response.status === 410) {
        policy = { expiresAt: now + 900_000, rules: [], denied: false };
      } else if (!response.ok) {
        policy = { expiresAt: now + 180_000, rules: [], denied: true };
      } else {
        const text = await response.text();
        if (text.length > 64_000) throw new Error("robots.txt trop volumineux.");
        const groups: Array<{ agents: string[]; rules: Array<{ allow: boolean; path: string }> }> = [];
        let group: { agents: string[]; rules: Array<{ allow: boolean; path: string }> } | null = null;
        for (const rawLine of text.split(/\r?\n/)) {
          const line = rawLine.split("#", 1)[0]?.trim() || "";
          const match = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
          if (!match) continue;
          const key = match[1]!.toLowerCase(), value = match[2]!.trim();
          if (key === "user-agent") {
            if (!group || group.rules.length) { group = { agents: [], rules: [] }; groups.push(group); }
            group.agents.push(value.toLowerCase());
          } else if ((key === "allow" || key === "disallow") && value && group) {
            group.rules.push({ allow: key === "allow", path: value });
          }
        }
        const specific = groups.filter((item) => item.agents.includes("bersa-lm-document-intake"));
        const wildcard = groups.filter((item) => item.agents.includes("*"));
        policy = { expiresAt: now + 900_000, rules: (specific.length ? specific : wildcard).flatMap((item) => item.rules), denied: false };
      }
    } catch {
      policy = { expiresAt: now + 180_000, rules: [], denied: true };
    }
    if (robotsPolicyCache.size > 500) for (const [key, value] of robotsPolicyCache) if (value.expiresAt <= now) robotsPolicyCache.delete(key);
    robotsPolicyCache.set(origin, policy);
  }
  if (policy.denied) throw new Error("Téléchargement suspendu : la politique robots.txt du site est indisponible ou refuse la lecture automatisée. Ouvrez la source dans votre navigateur ou choisissez un dépôt ouvert.");
  const path = target.pathname + target.search;
  const matching = policy.rules.filter((rule) => {
    const terminal = rule.path.endsWith("$");
    const rawPattern = terminal ? rule.path.slice(0, -1) : rule.path;
    const escaped = rawPattern.split("").map((character) => ".+?^$()|[]".includes(character) ? "\\" + character : character).join("").replace(/\*/g, ".*");
    try { return new RegExp("^" + escaped + (terminal ? "$" : "")).test(path); } catch { return false; }
  }).sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow));
  if (matching.length && !matching[0]!.allow) {
    throw new Error("Téléchargement refusé par robots.txt pour cette adresse. Choisissez un autre dépôt qui autorise la récupération automatisée.");
  }
}
async function resolveOpenAccessPdfFromDoi(sourceUrl: string): Promise<URL | null> {
  // Le DOI peut être présenté par doi.org, mais aussi intégré à l'URL
  // d'une notice d'éditeur ou d'un dépôt. Ne pas exiger que le résultat
  // de recherche soit lui-même un lien doi.org.
  let doi = "";
  try {
    const url = new URL(sourceUrl);
    const decoded = decodeURIComponent(url.pathname + " " + url.search);
    const resolverPath = url.hostname === "doi.org" || url.hostname === "dx.doi.org"
      ? decodeURIComponent(url.pathname.slice(1))
      : "";
    const match = (resolverPath || decoded).match(/10\.\d{4,9}\/[0-9A-Z._;()/:+-]+/i);
    doi = (match?.[0] || "").replace(/[.,;:)]+$/, "").trim();
  } catch { return null; }
  if (!/^10\.\d{4,9}\//i.test(doi) || !doi.includes("/") || doi.length < 8) return null;

  const candidates: string[] = [];
  try {
    const endpoint = "https://api.openalex.org/works/https://doi.org/" + doi;
    const response = await fetch(endpoint, {
      headers: { accept: "application/json", "user-agent": "BERSA-LM-OpenAccessResolver/1.0" },
      signal: AbortSignal.timeout(5000), cache: "no-store",
    });
    if (response.ok) {
      const work = await response.json() as { best_oa_location?: { pdf_url?: string | null }; locations?: Array<{ pdf_url?: string | null }> };
      candidates.push(work.best_oa_location?.pdf_url || "", ...(work.locations || []).map((item) => item.pdf_url || ""));
    }
  } catch { /* Crossref remains an independent metadata fallback. */ }

  // Crossref est interrogé même si OpenAlex a retourné une URL inutilisable :
  // une notice peut référencer un PDF fermé tout en ayant un lien ouvert ailleurs.
  try {
    const response = await fetch("https://api.crossref.org/works/" + encodeURIComponent(doi), {
      headers: { accept: "application/json", "user-agent": "BERSA-LM-OpenAccessResolver/1.0" },
      signal: AbortSignal.timeout(5000), cache: "no-store",
    });
    if (response.ok) {
      const result = await response.json() as { message?: { link?: Array<{ URL?: string; "content-type"?: string }> } };
      candidates.push(...(result.message?.link || [])
        .filter((item) => (item["content-type"] || "").toLowerCase().includes("pdf") || /\.pdf(?:$|[?#])/i.test(item.URL || ""))
        .map((item) => item.URL || ""));
    }
  } catch { /* Public metadata lookup does not bypass source access rules. */ }

  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    try { return safeUrl(candidate); } catch { /* Ignore unsafe or malformed provider URLs. */ }
  }
  return null;
}
function safeUrl(raw: string) {
  let url = new URL(raw);
  // Certaines notices institutionnelles historiques utilisent HTTP alors que
  // leur hôte figure déjà dans la liste de confiance. Ne jamais les contacter
  // en clair : tenter uniquement l'équivalent HTTPS, qui reste soumis à la
  // validation stricte de l'hôte, du port et des identifiants.
  if (url.protocol === "http:") {
    const httpsUrl = new URL(url.toString());
    httpsUrl.protocol = "https:";
    if (isTrustedBersaSourceUrl(httpsUrl.toString())) url = httpsUrl;
  }
  if (!isSafeBersaPublicHttpsUrl(url.toString())) {
    throw new Error("Téléchargement refusé : seule une adresse HTTPS publique valide est acceptée.");
  }
  return url;
}
async function fetchTrustedDocument(initial: URL) {
  let current = initial;
  for (let hop = 0; hop < 4; hop += 1) {
    await assertDocumentRobotsAllows(current);
    // Keep the timeout signal alive while the response body is streamed,
    // not only until the server sends its headers. Large public documents can
    // take longer than a short header timeout without being stalled.
    const signal = AbortSignal.timeout(45_000);
    const response = await fetch(current.toString(), {
      redirect: "manual", signal,
      headers: {
        accept: "application/pdf,application/xhtml+xml,text/html,application/xml,text/xml,text/plain;q=0.9,*/*;q=0.1",
        "accept-encoding": "identity",
        "user-agent": "BERSA-LM-Document-Intake/1.0",
      },
      cache: "no-store",
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || hop === 3) throw new Error("Redirection du document impossible à vérifier.");
      const next = safeUrl(new URL(location, current).toString());
      if (!isAllowedTrustedDocumentRedirect(current.toString(), next.toString())) {
        throw new Error("Redirection vers un autre domaine non prise en charge par le connecteur de téléchargement.");
      }
      current = next;
      continue;
    }
    return { response, url: current };
  }
  throw new Error("Trop de redirections pour cette source.");
}
function isHumanVerificationPage(html: string) {
  const sample = String(html || "").slice(0, 30_000).toLowerCase();
  return [
    "verify you are human", "prove you are human", "checking your browser",
    "enable javascript and cookies", "unusual traffic from your computer",
    "complete the security check", "please verify that you are not a robot",
    "captcha challenge", "human verification required", "access to this page has been denied",
  ].some((marker) => sample.includes(marker));
}
function inspectPublicDownloadLinks(html: string, pageUrl: string) {
  const found = new Map<string, { url: string; label: string; format: string }>();
  // Analyse les liens et attributs explicites de téléchargement. Les actions
  // de formulaires sont volontairement exclues : elles peuvent exiger POST,
  // des champs, un jeton ou une session et ne sont pas des fichiers directs.
  const elements = html.match(/<(?:a|area)\b[^>]*>[\s\S]*?<\/(?:a|area)\s*>|<(?:a|area|button|input|source)\b[^>]*\/?\s*>/gi) || [];
  for (const element of elements) {
    const tagName = element.match(/^<\s*([a-z]+)/i)?.[1]?.toLowerCase() || "";
    const attributes = [...element.matchAll(/\b(href|data-download-url|data-url|data-href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)];
    const target = attributes.find((match) => (match[1] || "").toLowerCase() === "data-download-url")
      || attributes.find((match) => {
        const name = (match[1] || "").toLowerCase();
        return name === "href" ? tagName === "a" || tagName === "area" : name === "data-url" || name === "data-href";
      });
    if (!target) continue;
    const rawHref = (target[2] || target[3] || target[4] || "").replace(/&amp;/gi, "&").trim();
    if (!rawHref || rawHref.length > 900 || /^(?:javascript:|data:|mailto:|tel:|#)/i.test(rawHref)) continue;
    let resolved: URL;
    try { resolved = new URL(rawHref, pageUrl); } catch { continue; }
    if (!isSafeBersaPublicHttpsUrl(resolved.toString())) continue;
    const textLabel = element.replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/\s+/g, " ").trim();
    const titleLabel = element.match(/\b(?:title|aria-label|alt|download)\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const label = (textLabel || titleLabel?.[1] || titleLabel?.[2] || "").slice(0, 180);
    const explicitDownload = /data-download-url/i.test(target[1] || "") || /\bdownload(?:\s|=|>)/i.test(element);
    const path = resolved.pathname.toLowerCase();
    const ext = path.match(/\.(pdf|docx?|odt|rtf|epub|xlsx?|pptx?|csv|txt|zip|rar|7z|json|xml|png|jpe?g|gif|webp|mp3|mp4)(?:$)/)?.[1] || "";
    const hint = /\b(pdf|télécharger|telecharger|download|document|full.?text|texte intégral|texte integral|fichier|annexe|supplementary)\b/i.test(label + " " + element);
    if (!explicitDownload && !ext && !hint) continue;
    const format = ext ? ext.toUpperCase() : /pdf/i.test(label + " " + element) ? "PDF" : explicitDownload ? "Fichier" : "Document";
    if (!found.has(resolved.toString())) found.set(resolved.toString(), { url: resolved.toString(), label: label || "Télécharger le document", format });
    if (found.size >= 20) break;
  }
  return [...found.values()];
}

async function readLimitedBody(response: Response) {
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > MAX_BYTES) throw new Error("Document supérieur à 47 Mio : téléchargement direct refusé.");
  if (response.status === 204 || response.status === 205) throw new Error("La source a répondu sans contenu documentaire.");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Contenu du document inaccessible.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) { await reader.cancel(); throw new Error("Document supérieur à 47 Mio : téléchargement interrompu."); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}
async function authorize(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return { response: Response.json({ error: "Origine non autorisée." }, { status: 403 }) };
  const environment = await readRuntimeEnvironment();
  const auth = await authenticateBersaWorkerRequest(request, environment);
  if (!auth.authenticated) return { response: Response.json({ error: "Session opérateur requise." }, { status: auth.reason === "unavailable" ? 503 : 401 }) };
  const ids = new Set(["f54939e1-c2fa-4c4e-9286-210c5ad4f9cd"]);
  const configuredIds = environment["BERSA_TRAINING_OPERATOR_USER_IDS"];
  if (typeof configuredIds === "string") {
    for (const id of configuredIds.split(",").map((value) => value.trim()).filter(Boolean)) ids.add(id);
  }
  if (!ids.has(auth.identity.userId)) return { response: Response.json({ error: "Compte non autorisé à télécharger les documents BERSA." }, { status: 403 }) };
  return { identity: auth.identity };
}
async function handleDownload(request: Request) {
  const access = await authorize(request);
  if (access.response) return access.response;
  const url = new URL(request.url);
  const dossierId = url.searchParams.get("dossierId") || "general";
  const candidateId = url.searchParams.get("candidateId") || "";
  const directSourceUrl = url.searchParams.get("sourceUrl") || "";
  if (!DOSSIERS.has(dossierId)) return Response.json({ error: "Dossier invalide." }, { status: 400 });
  if (!candidateId && !directSourceUrl) {
    return Response.json({ error: "Une adresse de source HTTPS est requise." }, { status: 400 });
  }
  try {
    let candidate: { candidateId: string; canonicalUrl: string; title: string; dossierId: string } | null = null;
    if (candidateId) {
      if (!/^[a-f0-9]{64}$/.test(candidateId)) return Response.json({ error: "Identifiant de source invalide." }, { status: 400 });
      const { data, error } = await supabaseAdmin.rpc("bersa_list_source_candidates", { p_dossier_id: dossierId, p_limit: 5000 });
      if (error) throw new Error(error.message);
      candidate = Array.isArray(data) ? data.find((item) => item.candidateId === candidateId) : null;
      if (!candidate || typeof candidate.canonicalUrl !== "string") return Response.json({ error: "Source introuvable." }, { status: 404 });
    } else {
      const directUrl = safeUrl(directSourceUrl);
      directUrl.hash = "";
      directUrl.hostname = directUrl.hostname.toLowerCase();
      if (directUrl.pathname.length > 1) directUrl.pathname = directUrl.pathname.replace(/\/+$/, "");
      for (const key of [...directUrl.searchParams.keys()]) {
        if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) directUrl.searchParams.delete(key);
      }
      directUrl.searchParams.sort();
      const canonicalUrl = directUrl.toString();
      if (url.searchParams.get("quarantine") === "1") {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(dossierId + "\n" + canonicalUrl));
        const registeredCandidateId = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
        await syncBersaDiscoveredSourcesWithServer(dossierId, [{
          dossierId, canonicalUrl, url: canonicalUrl,
          title: canonicalUrl.split("/").filter(Boolean).pop() || directUrl.hostname,
          provider: "URL directe", excerpt: "Source ajoutée lors de la demande d’enregistrement documentaire.",
          discoveryStatus: "candidate_only", rightsStatus: "not_assessed", fullTextStatus: "not_retrieved",
          trainingEligible: false,
        }]);
        candidate = { candidateId: registeredCandidateId, canonicalUrl, title: directUrl.hostname, dossierId };
      } else {
        candidate = { candidateId: "", canonicalUrl, title: directUrl.hostname, dossierId };
      }
    }
    const originalSourceUrl = candidate.canonicalUrl;
    let resolvedOpenAccessPdf = false;
    let current = safeUrl(candidate.canonicalUrl);
    let fetched;
    try {
      fetched = await fetchTrustedDocument(current);
    } catch (sourceError) {
      const reason = sourceError instanceof Error ? sourceError.message : "";
      const mayResolvePublicPdf = url.searchParams.get("resolvePdf") === "1"
        && /robots\.txt|lecture automatisée|refusée par robots/i.test(reason);
      if (!mayResolvePublicPdf) throw sourceError;
      const openPdf = await resolveOpenAccessPdfFromDoi(originalSourceUrl);
      if (!openPdf) throw new Error("La page DOI bloque la lecture automatisée et aucun PDF en accès ouvert n’a été trouvé dans les métadonnées publiques. Vous pouvez ajouter manuellement le PDF depuis votre navigateur.");
      current = openPdf;
      resolvedOpenAccessPdf = true;
      fetched = await fetchTrustedDocument(current);
    }
    let response = fetched.response;
    current = fetched.url;
    if (!response.ok && [401, 403].includes(response.status) && url.searchParams.get("resolvePdf") === "1") {
      const openPdf = await resolveOpenAccessPdfFromDoi(originalSourceUrl);
      if (openPdf) {
        current = openPdf;
        resolvedOpenAccessPdf = true;
        fetched = await fetchTrustedDocument(current);
        response = fetched.response;
        current = fetched.url;
      }
    }
    if (!response.ok) throw new Error("Le document source ne répond pas correctement (HTTP " + response.status + ").");
    let contentType = (response.headers.get("content-type") || "application/octet-stream").split(";")[0].trim().toLowerCase();
    let bytes = await readLimitedBody(response);
    contentType = resolveBersaDocumentMediaType(contentType, current.toString(), response.headers.get("content-disposition") || "", bytes);
    // Une URL de page HTML doit fournir le texte de cette page, pas être remplacée
    // par un PDF secondaire trouvé dans ses liens. Les URLs PDF/DOCX directes
    // restent téléchargées dans leur format original.
    // Recherche et téléchargement généralistes : conserver tout type MIME public.
    // La quarantaine textuelle reste limitée aux formats que l'extracteur sait traiter.
    if (!contentType || contentType.indexOf("/") < 1 || contentType.length > 160) {
      throw new Error("Type de contenu source invalide.");
    }
    let detectedDownloadLinks: Array<{ url: string; label: string; format: string }> = [];
    let humanVerificationRequired = false;
    if (contentType === "text/html" || contentType === "application/xhtml+xml") {
      const pageHtml = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
      detectedDownloadLinks = inspectPublicDownloadLinks(pageHtml, current.toString());
      humanVerificationRequired = isHumanVerificationPage(pageHtml)
        || /verify[_-]?human|captcha|challenge|access[-_]?denied|\/login(?:\/|$)/i.test(current.pathname + current.search);
    }
    const isPdfSignature = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
    if (resolvedOpenAccessPdf && !isPdfSignature) throw new Error("Le dépôt public annoncé comme PDF n’a pas fourni un fichier PDF valide.");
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
    let quarantineOcrPending = false;
    if (humanVerificationRequired && url.searchParams.get("quarantine") === "1") {
      quarantineStatus = "human-action-required";
      quarantineError = "Le site demande une vérification humaine. Ouvrez le site original, effectuez le contrôle et importez le fichier téléchargé.";
    } else if (url.searchParams.get("quarantine") === "1" && candidate?.candidateId
      && !(url.searchParams.get("capture") === "docx" && (contentType.startsWith("text/") || contentType.includes("xml") || contentType === "application/json" || contentType.endsWith("+json")))) {
      try {
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
        }
        const quarantineUrl = new URL("/api/bersa-corpus-document-quarantine", request.url);
        const basePayload = {
          dossierId, candidateId: candidate.candidateId, contentType,
          sourceEncoding: "base64", sourceUrl: current.toString(), sourceContent: btoa(binary),
          sourceTitle: candidate.title || "",
          sourceProvider: candidate.provider || "BERSA-LM",
          sourceExcerpt: candidate.excerpt || "",
          sourceFileName: current.pathname.split("/").filter(Boolean).pop() || "",
        };
        const makeQuarantineRequest = (payload: Record<string, unknown>) => new Request(quarantineUrl, {
          method: "POST",
          headers: {
            authorization: request.headers.get("authorization") || "",
            origin: new URL(request.url).origin,
            "content-type": "application/json",
          },
          body: JSON.stringify(payload),
        });
        let quarantineResponse = await handleBersaCorpusDocumentQuarantine(makeQuarantineRequest(basePayload));
        let quarantineResult = await quarantineResponse.json().catch(() => ({})) as {
          error?: string; ocrRequired?: boolean; extractionPending?: boolean;
          document?: { documentId?: string; document_id?: string; sha256?: string };
        };
        if (!quarantineResponse.ok && quarantineResponse.status === 422 && quarantineResult.ocrRequired === true) {
          // Store the original immediately. OCR resumes from the durable private copy
          // after the client advances; it must not hold up the acquisition workflow.
          quarantineResponse = await handleBersaCorpusDocumentQuarantine(makeQuarantineRequest({
            ...basePayload, mode: "store-original",
          }));
          quarantineResult = await quarantineResponse.json().catch(() => ({})) as typeof quarantineResult;
        }
        if (quarantineResponse.ok) {
          quarantineStatus = "quarantined";
          quarantineDocumentId = quarantineResult.document?.documentId || quarantineResult.document?.document_id || "";
          quarantineSha256 = quarantineResult.document?.sha256 || "";
          quarantineOcrPending = quarantineResult.extractionPending === true;
        } else {
          quarantineStatus = "failed";
          quarantineError = String(quarantineResult.error || "Conservation privée impossible.");
        }
      } catch (error) {
        quarantineStatus = "failed";
        quarantineError = error instanceof Error ? error.message : "Conservation privée impossible.";
      }
    }
    // La quarantaine reçoit et conserve d’abord l’original HTML ci-dessus.
    // Pour le téléchargement utilisateur, fournir ensuite le texte lisible extrait
    // de la page plutôt qu’un fichier HTML brut. Le texte est borné et n’est jamais
    // déclaré admissible à l’entraînement par cette opération.
    if (contentType === "text/html" || contentType === "application/xhtml+xml") {
      const html = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
      if (url.searchParams.get("view") === "1") {
        // Le lecteur reçoit la page HTML d'origine, pas sa transcription texte.
        // La balise base permet de résoudre les feuilles CSS, images et liens relatifs.
        const baseHref = current.toString().replace(/&/g, "&amp;").replace(/"/g, "&quot;");
        const baseTag = '<base href="' + baseHref + '">';
        const viewportTag = '<meta name="viewport" content="width=device-width, initial-scale=1">';
        let displayHtml = html;
        if (/<head\b[^>]*>/i.test(displayHtml)) {
          displayHtml = displayHtml.replace(/<head\b[^>]*>/i, (head) => head + baseTag + viewportTag);
        } else {
          displayHtml = '<head>' + baseTag + viewportTag + '</head>' + displayHtml;
        }
        bytes = new TextEncoder().encode(displayHtml);
        contentType = "text/html";
      } else {
        const extractedPage = extractBersaDocumentText(html, contentType, {
          maximumInputCharacters: MAX_BYTES,
          maximumOutputCharacters: BERSA_MAX_DOCUMENT_CHARACTERS,
          minimumTextCharacters: 1,
        });
        if (extractedPage.text.trim()) {
          bytes = new TextEncoder().encode(extractedPage.text);
          contentType = "text/plain";
        }
      }
    }
    if ((contentType === "image/png" && !isPngSignature) || (contentType === "image/jpeg" && !isJpegSignature)) {
      throw new Error("Le fichier image reçu ne correspond pas à son format déclaré.");
    }
    if (contentType === "application/octet-stream" && !isPdfSignature && !isDocxSignature) {
      // Binaire inconnu : il reste téléchargeable, sans interprétation ni exécution.
      contentType = "application/octet-stream";
    }
    const disposition = response.headers.get("content-disposition") || "";
    const encodedFilename = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
    const plainFilename = disposition.match(/filename="?([^";]+)"?/i)?.[1];
    let originalFilename = "";
    try { originalFilename = encodedFilename ? decodeURIComponent(encodedFilename) : plainFilename || ""; } catch { originalFilename = plainFilename || ""; }
    const pathExtension = current.pathname.match(/\.[a-z0-9]{1,8}$/i)?.[0] || "";
    const mimeExtensions: Record<string, string> = {
      "application/pdf": ".pdf",
      "application/msword": ".doc",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
      "application/vnd.oasis.opendocument.text": ".odt",
      "application/rtf": ".rtf", "text/rtf": ".rtf",
      "application/epub+zip": ".epub",
      "application/vnd.ms-excel": ".xls",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
      "application/vnd.oasis.opendocument.spreadsheet": ".ods",
      "application/vnd.ms-powerpoint": ".ppt",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
      "application/vnd.oasis.opendocument.presentation": ".odp",
      "text/html": ".html", "application/xhtml+xml": ".html",
      "text/plain": ".txt", "text/csv": ".csv", "text/markdown": ".md", "text/tab-separated-values": ".tsv",
      "application/xml": ".xml", "text/xml": ".xml", "application/json": ".json",
      "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "image/bmp": ".bmp", "image/tiff": ".tiff", "image/svg+xml": ".svg",
      "application/zip": ".zip", "application/x-zip-compressed": ".zip", "application/x-rar-compressed": ".rar", "application/x-7z-compressed": ".7z",
      "audio/mpeg": ".mp3", "video/mp4": ".mp4",
    };
    const extension = contentType === "text/html" || contentType === "application/xhtml+xml"
      ? ".html" : pathExtension || mimeExtensions[contentType] || "";
    const fallbackName = (candidate.title || "document-bersa").normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-|-$/g, "").slice(0, 90) || "document-bersa";
    const suppliedName = (originalFilename || fallbackName).split(/[\\/]/).pop() || fallbackName;
    const safeName = suppliedName.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-|-$/g, "").slice(0, 120) || fallbackName;
    const filename = /\.[a-z0-9]{1,8}$/i.test(safeName) ? safeName : safeName + (extension || ".bin");
    return new Response(bytes, {
      headers: {
        "content-type": contentType,
        "content-disposition": 'attachment; filename="' + filename + '"',
        "content-length": String(bytes.byteLength),
        "cache-control": "no-store",
        "x-bersa-source-url": originalSourceUrl,
        "x-bersa-final-url": current.toString(),
        "x-bersa-download-links": btoa(unescape(encodeURIComponent(JSON.stringify(detectedDownloadLinks)))),
        "x-bersa-quarantine-status": quarantineStatus,
        "x-bersa-quarantine-error": quarantineError.slice(0, 300),
        "x-bersa-quarantine-document-id": quarantineDocumentId,
        "x-bersa-quarantine-sha256": quarantineSha256,
        "x-bersa-quarantine-ocr-pending": quarantineOcrPending ? "1" : "0",
        "x-bersa-human-action-required": humanVerificationRequired ? "1" : "0",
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
