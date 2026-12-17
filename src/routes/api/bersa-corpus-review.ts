// @ts-nocheck
import { createFileRoute } from "@tanstack/react-router";
import { authenticateBersaWorkerRequest } from "@/lib/bersa-worker-auth";
import { readRuntimeEnvironment } from "@/lib/runtime-env.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getServerBersaSourceRightsReviewRegistry } from "../../../bersa-ai/model/source-rights-review-registry.server";
import { extractBersaPdfText } from "../../../bersa-ai/model/dossier-pdf-extraction";
import { extractBersaDocumentText } from "../../../bersa-ai/model/dossier-document-extraction";
import { scanBersaRightsEvidence, extractBersaImageRightsContext } from "../../../bersa-ai/model/document-rights-evidence";
import { evaluateBersaAutomaticRightsApproval } from "../../../bersa-ai/model/automatic-rights-approval";

const DOSSIERS = new Set([
  "general", "education", "science", "mathematics", "law-governance",
  "history-culture", "technology", "economy-development", "health", "environment",
]);
const requests = new Map<string, { count: number; resetAt: number }>();

function operatorIds(environment) {
  // Compte opérateur principal confirmé par son identité Supabase.
  const ids = new Set(["f54939e1-c2fa-4c4e-9286-210c5ad4f9cd"]);
  const raw = environment["BERSA_TRAINING_OPERATOR_USER_IDS"];
  if (typeof raw === "string") {
    for (const value of raw.split(",")) {
      const id = value.trim();
      if (id) ids.add(id);
    }
  }
  return ids;
}

function checkOrigin(request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

async function authorize(request) {
  if (!checkOrigin(request)) {
    return { response: Response.json({ error: "Origine non autorisée." }, { status: 403 }) };
  }
  const environment = await readRuntimeEnvironment();
  const authentication = await authenticateBersaWorkerRequest(request, environment);
  if (!authentication.authenticated) {
    const status = authentication.reason === "unavailable" ? 503 : 401;
    return { response: Response.json({ error: status === 401 ? "Session non valide." : "Authentification indisponible." }, { status }) };
  }
  if (!operatorIds(environment).has(authentication.identity.userId)) {
    return { response: Response.json({ error: "Compte non autorisé à examiner les sources BERSA." }, { status: 403 }) };
  }
  return { identity: authentication.identity };
}

async function readBoundedReviewBody(request) {
  const maximumBytes = 16 * 1024;
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) {
    throw new Error("BODY_TOO_LARGE");
  }
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let body = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maximumBytes) {
        await reader.cancel();
        throw new Error("BODY_TOO_LARGE");
      }
      body += decoder.decode(value, { stream: true });
    }
    return body + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

function allowReview(userId, maximum = 12) {
  const now = Date.now();
  const current = requests.get(userId);
  if (!current || current.resetAt <= now) {
    if (requests.size > 2_000) {
      for (const [key, value] of requests) if (value.resetAt <= now) requests.delete(key);
    }
    requests.set(userId, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (current.count >= maximum) return false;
  current.count += 1;
  return true;
}

function isAllowedLicenseHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  // L'analyse est réservée à l'opérateur authentifié et aux sources déjà
  // enregistrées dans le registre BERSA. Autoriser les éditeurs publics
  // au-delà d'une petite liste fixe, tout en refusant les hôtes locaux,
  // les IP littérales, les noms spéciaux et les ports non standards.
  if (!host || host.includes(":") || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return false;
  if (!host.includes(".") || host.length > 253) return false;
  if (host === "localhost" || /\.(?:localhost|local|internal|test|invalid|example|onion)$/.test(host)) return false;
  if (/^(?:metadata|metadata\.google\.internal|instance-data)(?:\.|$)/.test(host)) return false;
  const labels = host.split(".");
  if (labels.some((label) => !label || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) return false;
  const tld = labels[labels.length - 1];
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(tld)) return false;
  return true;
}
function isAllowedLicenseUrl(url) {
  return url.protocol === "https:" && !url.username && !url.password &&
    (!url.port || url.port === "443") && isAllowedLicenseHost(url.hostname);
}
function detectLicense(html) {
  const decoded = html
    .replace(/&amp;/gi, "&").replace(/&#x2F;/gi, "/").replace(/&#47;/g, "/")
    .replace(/\u002F/gi, "/");
  const links = [...decoded.matchAll(/<link\b[^>]*>/gi)].flatMap((match) => {
    const rel = match[0].match(/\brel=["']([^"']*)["']/i)?.[1] ?? "";
    const href = match[0].match(/\bhref=["']([^"']+)["']/i)?.[1];
    return /\blicense\b/i.test(rel) && href ? [href] : [];
  });
  const hrefs = [...decoded.matchAll(/href=["'](https?:\/\/creativecommons\.org\/licenses\/[^"'#?]+)["']/gi)]
    .map((match) => match[1]);
  const candidates = [...links, ...hrefs, decoded].join(" ");
  const normalized = candidates.toLowerCase().replace(/\s+/g, " ");
  const patterns = [
    { regex: /by[-/]nc[-/]nd(?:\/|[- ]?)4?\.?0|cc by-nc-nd/i, code: "unknown", label: "CC BY-NC-ND (pas d’adaptation et pas d’usage commercial)", commercial: false, derivative: false },
    { regex: /by[-/]nc[-/]sa(?:\/|[- ]?)4?\.?0|cc by-nc-sa/i, code: "unknown", label: "CC BY-NC-SA (usage commercial non autorisé)", commercial: false, derivative: true },
    { regex: /by[-/]nc(?:\/|[- ]?)4?\.?0|cc by-nc/i, code: "unknown", label: "CC BY-NC (usage commercial non autorisé)", commercial: false, derivative: true },
    { regex: /by[-/]nd(?:\/|[- ]?)4?\.?0|cc by-nd/i, code: "unknown", label: "CC BY-ND (adaptations non autorisées)", commercial: true, derivative: false },
    { regex: /by[-/]sa(?:\/|[- ]?)4?\.?0|cc by-sa/i, code: "cc-by-sa", label: "Creative Commons Attribution – Partage dans les mêmes conditions (CC BY-SA)", commercial: true, derivative: true },
    { regex: /by(?:\/|[- ]?)4?\.?0|cc by(?:\s|$)/i, code: "cc-by", label: "Creative Commons Attribution (CC BY)", commercial: true, derivative: true },
    { regex: /creativecommons\.org\/publicdomain\/zero|cc0(?:\s|[-/]?)1?\.?0/i, code: "cc0", label: "Creative Commons CC0", commercial: true, derivative: true },
    { regex: /\b(?:MIT License|SPDX-License-Identifier:\s*MIT)\b/i, code: "unknown", label: "Licence MIT (conditions d’attribution et conservation de l’avis)", commercial: true, derivative: true },
    { regex: /\b(?:Apache License(?:,? Version)?\s*2\.0|Apache-2\.0|SPDX-License-Identifier:\s*Apache-2\.0)\b/i, code: "unknown", label: "Licence Apache 2.0 (conditions et avis)", commercial: true, derivative: true },
    { regex: /\b(?:BSD[- ]?(?:2|3)[- ]Clause|SPDX-License-Identifier:\s*BSD-(?:2|3)-Clause)\b/i, code: "unknown", label: "Licence BSD (conditions d’attribution)", commercial: true, derivative: true },
    { regex: /\b(?:ISC License|SPDX-License-Identifier:\s*ISC)\b/i, code: "unknown", label: "Licence ISC (conditions d’attribution)", commercial: true, derivative: true },
    { regex: /\b(?:Mozilla Public License(?:\s*2\.0)?|MPL-2\.0)\b/i, code: "unknown", label: "Mozilla Public License 2.0 (copyleft)", commercial: true, derivative: true },
    { regex: /\b(?:GNU (?:Affero )?General Public License|GNU Lesser General Public License|GPL[- ]?[123](?:\.0)?|LGPL[- ]?[23](?:\.0)?|AGPL[- ]?3(?:\.0)?)\b/i, code: "unknown", label: "Licence GNU GPL / LGPL / AGPL (obligations copyleft)", commercial: true, derivative: true },
    { regex: /\b(?:Eclipse Public License(?:\s*2\.0)?|EPL-2\.0)\b/i, code: "unknown", label: "Eclipse Public License 2.0 (copyleft)", commercial: true, derivative: true },
    { regex: /\b(?:Open Data Commons (?:Open Database License|Attribution License|Public Domain Dedication and Licence)|ODbL[- ]1\.0|ODC[- ]By[- ]1\.0|PDDL[- ]1\.0)\b/i, code: "unknown", label: "Licence Open Data Commons (droits sur bases de données)", commercial: true, derivative: true },
    { regex: /\b(?:proprietary license|proprietary licence|licence propriétaire|licence proprietaire)\b/i, code: "unknown", label: "Licence propriétaire / conditions contractuelles", commercial: false, derivative: false },
  ];
  const found = patterns.find((item) => item.regex.test(normalized));
  const licenseUrl = links.concat(hrefs).find((value) => /creativecommons\.org\/(licenses|publicdomain)\//i.test(value)) || "";
  return found ? { ...found, licenseUrl, licenseLinkDeclared: links.length > 0 } : null;
}
async function inspectCandidateLicense(request, dossierId, candidateId) {
  if (!DOSSIERS.has(dossierId) || !/^[a-f0-9]{64}$/.test(candidateId)) {
    return Response.json({ error: "Dossier ou identifiant de source invalide." }, { status: 400 });
  }
  try {
    const { data, error } = await supabaseAdmin.rpc("bersa_list_source_candidates", {
      p_dossier_id: dossierId, p_limit: 200,
    });
    if (error) throw new Error(error.message);
    const candidate = Array.isArray(data) ? data.find((item) => item.candidateId === candidateId) : null;
    if (!candidate || typeof candidate.canonicalUrl !== "string") {
      return Response.json({ error: "Source introuvable dans le registre." }, { status: 404 });
    }
    let current = new URL(candidate.canonicalUrl);
    if (!isAllowedLicenseUrl(current)) {
      return Response.json({
        status: "manual-review-required",
        message: "Ce domaine n’est pas encore pris en charge par l’analyse automatique. Ouvrez la source et vérifiez sa page de licence manuellement.",
        sourceUrl: candidate.canonicalUrl, title: candidate.title,
      }, { headers: { "cache-control": "no-store" } });
    }
    let response;
    for (let hop = 0; hop < 4; hop += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        response = await fetch(current.toString(), {
          method: "GET", redirect: "manual", signal: controller.signal,
          headers: { accept: "text/html,application/xhtml+xml;q=0.9", "user-agent": "BERSA-LM-License-Inspector/1.0 (rights review)" },
          cache: "no-store",
        });
      } finally { clearTimeout(timer); }
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location || hop === 3) throw new Error("La redirection de la source n’a pas pu être vérifiée.");
        const next = new URL(location, current);
        if (!isAllowedLicenseUrl(next)) {
          throw new Error("La source redirige vers un domaine externe non pris en charge.");
        }
        current = next;
        continue;
      }
      break;
    }
    if (!response || !response.ok) throw new Error("La page source ne répond pas correctement (HTTP " + (response?.status ?? "inconnu") + ").");
    const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const declared = Number(response.headers.get("content-length") || 0);
    const maximumDocumentBytes = 10 * 1024 * 1024;
    if (declared > maximumDocumentBytes) throw new Error("Document supérieur à 10 Mio : analyse automatique refusée.");
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Contenu de la source inaccessible.");
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maximumDocumentBytes) { await reader.cancel(); throw new Error("Document supérieur à 10 Mio : analyse interrompue."); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const raw = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) { raw.set(chunk, offset); offset += chunk.byteLength; }
    const isPdf = raw.length >= 5 && new TextDecoder("ascii").decode(raw.subarray(0, 5)) === "%PDF-";
    let inspectionText = "";
    let imageRightsContext: string[] = [];
    let metadataRightsContext = "";
    let scannedImages = 0;
    let embeddedMediaElements = 0;
    if (isPdf || contentType === "application/pdf") {
      const extracted = await extractBersaPdfText(raw, {
        maximumBytes: maximumDocumentBytes, maximumPages: 500,
        maximumOutputCharacters: 500_000, minimumTextCharacters: 40,
      });
      if (extracted.extractionStatus === "extracted") {
        inspectionText = [extracted.title, extracted.authors.join(" "), extracted.text].filter(Boolean).join("\n");
        metadataRightsContext = extracted.metadataText || "";
      } else {
        return Response.json({
          status: "manual-review-required",
          message: "Le PDF est reconnu, mais son texte n’est pas extractible (PDF scanné, protégé ou illisible). Vérifiez sa licence manuellement ; aucun droit n’est présumé.",
          sourceUrl: current.toString(), title: candidate.title,
          extractionWarnings: extracted.warnings,
        }, { headers: { "cache-control": "no-store" } });
      }
    } else if (/text\/html|application\/xhtml\+xml|application\/xml|text\/xml|text\/plain|application\/json|\+json/i.test(contentType)) {
      const sourceText = new TextDecoder("utf-8", { fatal: false }).decode(raw);
      imageRightsContext = extractBersaImageRightsContext(sourceText);
      scannedImages = [...sourceText.matchAll(/<img\b/gi)].length;
      embeddedMediaElements = /<(?:iframe|object|embed|video|audio|picture|source|svg)\b/i.test(sourceText) || /url\(\s*https?:/i.test(sourceText) || /background(?:-image)?\s*:/i.test(sourceText) ? 1 : 0;
      const extracted = extractBersaDocumentText(sourceText, contentType.includes("json") ? "text/plain" : contentType, {
        maximumInputCharacters: maximumDocumentBytes, maximumOutputCharacters: 500_000, minimumTextCharacters: 40,
      });
      inspectionText = [sourceText, extracted.title, extracted.abstract, extracted.text].filter(Boolean).join("\n");
    } else {
      return Response.json({
        status: "manual-review-required",
        message: "Le format est téléchargé et identifié, mais son contenu ne peut pas être interprété par l’analyseur de licence. Vérifiez les droits manuellement.",
        sourceUrl: current.toString(), title: candidate.title, detectedContentType: contentType || "inconnu",
      }, { headers: { "cache-control": "no-store" } });
    }
    const rightsEvidence = [
      ...scanBersaRightsEvidence(inspectionText, { scope: "document", source: current.toString() }),
      ...scanBersaRightsEvidence(metadataRightsContext, { scope: "metadata", source: "métadonnées du document" }),
      ...scanBersaRightsEvidence(imageRightsContext.join("\n"), { scope: "image", source: "attributs, crédits et légendes des images" }),
    ];
    const detected = detectLicense(inspectionText + "\n" + imageRightsContext.join("\n"));
    if (!detected) {
      const unlicensedEvidenceDescription = [
        "Rapport automatique BERSA-LM — aucune licence réutilisable n’a été confirmée.",
        "Document : " + candidate.title,
        "Source examinée : " + current.toString(),
        "Format détecté : " + (contentType || "inconnu"),
        rightsEvidence.length
          ? "Mentions de droits détectées : " + rightsEvidence.slice(0, 12).map((item) => item.label + " — " + item.matchedText + " (portée : " + item.scope + "; source : " + item.source + ")").join(" | ")
          : "Aucune mention structurée de licence ou d’autorisation n’a été détectée dans le contenu analysé.",
        "Images intégrées : " + scannedImages + " ; éléments médias intégrés : " + embeddedMediaElements + ".",
        "OCR des textes imprimés dans les pixels : non effectué ; les droits des images et médias tiers ne sont donc pas confirmés.",
        "Conditions restant à vérifier : titulaire des droits, licence applicable au document exact, exceptions, attribution, usage commercial, adaptations et droits des éléments tiers.",
        "Conclusion : examen humain obligatoire. Ce rapport n’est ni une autorisation juridique ni une admission au corpus."
      ].join(" ").slice(0, 2000);
      return Response.json({
        status: rightsEvidence.length ? "rights-evidence-detected" : "license-not-detected",
        message: rightsEvidence.length
          ? "Des mentions de droits, restrictions ou crédits ont été repérés. Elles doivent être examinées avant toute décision."
          : "Aucune licence ou mention de droits exploitable n’a été détectée. Vérifiez les conditions de réutilisation et les autorisations écrites.",
        sourceUrl: current.toString(), title: candidate.title,
        evidenceDescription: unlicensedEvidenceDescription,
        rightsEvidence,
        imageAnalysis: {
          imageElementsFound: scannedImages,
          embeddedMediaElementsFound: embeddedMediaElements,
          imageMetadataAndCaptionsScanned: true,
          pixelTextOcr: "not-performed",
          note: "Les textes réellement imprimés dans les pixels des images nécessitent une étape OCR dédiée ; ils ne sont pas réputés avoir été lus ici.",
        },
      }, { headers: { "cache-control": "no-store" } });
    }
    const licenseUrl = detected.licenseUrl || current.toString();
    const evidenceDescription = "Analyse automatique de la page « " + candidate.title + " » (" + current.toString() + "). Licence détectée dans les métadonnées ou le contenu public : " + detected.label + ". Preuve de licence : " + licenseUrl + ". Résultat indicatif à contrôler sur la page et dans le document exact ; vérifier les exceptions, les auteurs, les éléments tiers, l’attribution et les obligations de partage. Cette détection ne constitue pas une décision juridique ni une admission au corpus.";
    return Response.json({
      status: "license-detected", title: candidate.title, sourceUrl: current.toString(), detectedContentType: contentType, isPdf,
      licenseLabel: detected.label, licenseUrl, authorization: detected.code,
      commercialUseSuggested: detected.commercial, derivativeUseSuggested: detected.derivative,
      licenseLinkDeclared: detected.licenseLinkDeclared,
      evidenceDescription,
      rightsEvidence,
      imageAnalysis: { imageElementsFound: scannedImages, embeddedMediaElementsFound: embeddedMediaElements, imageMetadataAndCaptionsScanned: true, pixelTextOcr: "not-performed" },
      message: "Licence repérée automatiquement. Vérifiez qu’elle couvre bien le document intégral et ses éventuels éléments tiers avant de confirmer.",
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Analyse de licence impossible.";
    return Response.json({ status: "inspection-error", error: message.slice(0, 300) }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}


async function inspectCandidateRightsAutomatically(request, dossierId, candidateId) {
  if (!DOSSIERS.has(dossierId) || !/^[a-f0-9]{64}$/.test(candidateId)) {
    return Response.json({ error: "Dossier ou identifiant de source invalide." }, { status: 400 });
  }
  const registry = getServerBersaSourceRightsReviewRegistry();
  const previous = await registry.getLatest(dossierId, candidateId);
  if (previous) {
    if (previous.decision === "approved" && previous.humanReviewed) {
      return Response.json({
        status: "already-approved",
        message: "Une décision humaine approuvée existe déjà pour cette source.",
        review: previous,
      }, { headers: { "cache-control": "no-store" } });
    }
    if (previous.decision !== "approved") {
      return Response.json({
        status: "manual-review-required",
        message: "Une décision humaine antérieure existe ; l’automatisation ne peut ni la remplacer ni la contourner.",
      }, { headers: { "cache-control": "no-store" } });
    }
    // A legacy automated approval is not a human decision; keep its review ID
    // available for a superseding human decision and continue with inspection.
  }
  const inspected = await inspectCandidateLicense(request, dossierId, candidateId);
  const details = await inspected.json();
  const inspectedUrl = typeof details.sourceUrl === "string" ? details.sourceUrl : "";
  if (inspectedUrl.startsWith("https://")) {
    const persisted = await supabaseAdmin.rpc("bersa_record_source_rights_evidence", {
      p_dossier_id: dossierId,
      p_candidate_id: candidateId,
      p_inspected_url: inspectedUrl,
      p_inspection_status: ["license-detected", "license-not-detected", "rights-evidence-detected", "manual-review-required"].includes(details.status)
        ? details.status : "inspection-error",
      p_detected_content_type: details.detectedContentType ?? "",
      p_license_label: details.licenseLabel ?? "",
      p_license_url: details.licenseUrl ?? "",
      p_license_link_declared: details.licenseLinkDeclared === true,
      p_evidence_description: details.evidenceDescription ?? details.message ?? details.error ?? "Analyse automatique sans conclusion exploitable ; contrôle humain requis.",
      p_rights_evidence: Array.isArray(details.rightsEvidence) ? details.rightsEvidence.slice(0, 200) : [],
      p_metadata_snapshot: {
        title: details.title ?? "",
        isPdf: details.isPdf === true,
        imageAnalysis: details.imageAnalysis ?? {},
        extractionWarnings: details.extractionWarnings ?? [],
        detectedContentType: details.detectedContentType ?? "",
        inspectedHttpStatus: inspected.status,
      },
    });
    if (persisted.error || !persisted.data?.evidenceId) {
      return Response.json({
        status: "evidence-persistence-failed",
        error: "L’analyse a eu lieu, mais sa preuve n’a pas pu être enregistrée dans Supabase. Aucune validation n’est accordée.",
      }, { status: 503, headers: { "cache-control": "no-store" } });
    }
    details.persistedEvidenceId = persisted.data.evidenceId;
    details.evidencePersisted = true;
  }
  if (!inspected.ok) return Response.json(details, { status: inspected.status, headers: { "cache-control": "no-store" } });
  const decision = evaluateBersaAutomaticRightsApproval(details);
  if (!decision.approved || !decision.authorization) {
    return Response.json({
      status: "manual-review-required",
      message: decision.reason,
      sourceUrl: details.sourceUrl,
      rightsEvidence: details.rightsEvidence ?? [],
      licenseLabel: details.licenseLabel, licenseUrl: details.licenseUrl,
      detectedContentType: details.detectedContentType, imageAnalysis: details.imageAnalysis,
    }, { headers: { "cache-control": "no-store" } });
  }
  return Response.json({
    status: "license-detected",
    message: "Une licence compatible a été repérée automatiquement. Aucune approbation n’a été enregistrée : un opérateur habilité doit vérifier le document exact, les éléments tiers et les usages autorisés, puis enregistrer sa propre décision humaine.",
    authorization: decision.authorization,
    commercialUseSuggested: true,
    derivativeUseSuggested: true,
    sourceUrl: details.sourceUrl,
    licenseLabel: details.licenseLabel,
    licenseUrl: details.licenseUrl,
    rightsEvidence: details.rightsEvidence ?? [],
    detectedContentType: details.detectedContentType,
    imageAnalysis: details.imageAnalysis,
  }, { headers: { "cache-control": "no-store" } });
}

async function handleList(request) {
  const access = await authorize(request);
  if (access.response) return access.response;
  const url = new URL(request.url);
  const dossierId = url.searchParams.get("dossierId") || "";
  const inspectCandidateId = url.searchParams.get("inspectCandidateId");
  if (inspectCandidateId) return inspectCandidateLicense(request, dossierId, inspectCandidateId);
  const limit = Number(url.searchParams.get("limit") || "100");
  if (!DOSSIERS.has(dossierId) || !Number.isInteger(limit) || limit < 1 || limit > 200) {
    return Response.json({ error: "Dossier ou limite invalide." }, { status: 400 });
  }
  try {
    const { data, error } = await supabaseAdmin.rpc("bersa_list_source_candidates", {
      p_dossier_id: dossierId,
      p_limit: limit,
    });
    if (error) throw new Error(error.message);
    if (!Array.isArray(data)) throw new Error("Registre des sources : réponse invalide.");
    const registry = getServerBersaSourceRightsReviewRegistry();
    const candidates = [];
    for (let offset = 0; offset < data.length; offset += 8) {
      const window = data.slice(offset, offset + 8);
      const reviewed = await Promise.all(window.map(async (candidate) => {
        const latestReview = await registry.getLatest(dossierId, candidate.candidateId);
        return { ...candidate, latestReview };
      }));
      candidates.push(...reviewed);
    }
    return Response.json({ dossierId, candidates }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Lecture du registre impossible.";
    return Response.json({ error: message.slice(0, 400) }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}

async function handleReview(request) {
  const access = await authorize(request);
  if (access.response) return access.response;
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return Response.json({ error: "Le format attendu est application/json." }, { status: 415 });
  }
  let payload;
  try {
    payload = JSON.parse(await readBoundedReviewBody(request));
  } catch (error) {
    if (error instanceof Error && error.message === "BODY_TOO_LARGE") {
      return Response.json({ error: "Demande trop volumineuse : maximum 16 Kio." }, { status: 413 });
    }
    return Response.json({ error: "Corps JSON invalide." }, { status: 400 });
  }
  if (payload?.mode === "automatic") {
    if (!allowReview(access.identity.userId, 200)) {
      return Response.json({ error: "Limite d’analyses automatiques atteinte. Réessayez dans une minute." }, { status: 429 });
    }
    return inspectCandidateRightsAutomatically(request, payload.dossierId, payload.candidateId);
  }
  if (!allowReview(access.identity.userId)) {
    return Response.json({ error: "Trop de décisions successives. Réessayez dans une minute." }, { status: 429 });
  }
  try {
    const registry = getServerBersaSourceRightsReviewRegistry();
    const result = await registry.record({
      dossierId: payload.dossierId,
      candidateId: payload.candidateId,
      decision: payload.decision,
      authorization: payload.authorization,
      reviewerId: access.identity.userId,
      evidenceUrl: payload.evidenceUrl,
      evidenceDescription: payload.evidenceDescription,
      commercialUseConfirmed: payload.commercialUseConfirmed,
      derivativeUseConfirmed: payload.derivativeUseConfirmed,
      ...(typeof payload.supersedesReviewId === "string" && payload.supersedesReviewId
        ? { supersedesReviewId: payload.supersedesReviewId } : {}),
    });
    return Response.json({ status: "review-recorded", review: result }, {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Décision de droits refusée.";
    return Response.json({ error: message.slice(0, 400) }, { status: 422, headers: { "cache-control": "no-store" } });
  }
}

export const Route = createFileRoute("/api/bersa-corpus-review")({
  server: { handlers: {
    GET: async ({ request }) => handleList(request),
    POST: async ({ request }) => handleReview(request),
  } },
});
