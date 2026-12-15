/**
 * BERSA-LM candidate verification.
 *
 * Fetches a bounded public HTML page to inspect metadata and declared licence.
 * It does not bypass paywalls, download binary files, infer permissions from
 * availability, or make a candidate eligible for training automatically.
 */
import type { BersaSourceCandidate } from "./dossier-source-discovery";
import type { CorpusAuthorization } from "../src/corpus-preparation";

export type BersaDeclaredRights =
  | "public-domain" | "cc0" | "cc-by" | "cc-by-sa"
  | "restricted" | "unknown";

export interface BersaCandidateVerification {
  readonly dossierId: string;
  readonly requestedUrl: string;
  readonly finalUrl?: string;
  readonly httpStatus?: number;
  readonly contentType?: string;
  readonly pageTitle?: string;
  readonly author?: string;
  readonly publicationDate?: string;
  readonly declaredLicenseUrl?: string;
  readonly declaredRights: BersaDeclaredRights;
  readonly rightsEvidence: string;
  readonly textExcerpt?: string;
  readonly fetchedCharacters: number;
  readonly verificationStatus: "metadata_inspected" | "blocked" | "unavailable";
  readonly trainingAuthorization: CorpusAuthorization;
  readonly trainingEligible: false;
  readonly warnings: readonly string[];
}

export interface BersaCandidateVerificationOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly maximumBytes?: number;
  readonly maximumRedirects?: number;
  readonly fetcher?: typeof fetch;
}

function decodeEntities(value: string): string {
  return value.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)));
}

function safePublicUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
    // WHATWG URL canonicalizes alternate IPv4 forms before exposing hostname.
    // Reject every IP literal rather than maintain an incomplete range denylist.
    const host = url.hostname.toLowerCase();
    if (!host || host.startsWith("[") || host.includes(":")
      || /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host)
      || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")
      || host.endsWith(".internal") || host.endsWith(".test")
      || host.endsWith(".invalid") || host.endsWith(".example")) return null;
    url.hash = "";
    return url;
  } catch { return null; }
}

function extractMeta(html: string, key: string): string | undefined {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp('<meta[^>]+(?:name|property|itemprop)="' + escaped + '"[^>]+content="([^"]*)"[^>]*>', "i"),
    new RegExp('<meta[^>]+content="([^"]*)"[^>]+(?:name|property|itemprop)="' + escaped + '"[^>]*>', "i"),
  ];
  for (const pattern of patterns) {
    const value = html.match(pattern)?.[1]?.trim();
    if (value) return decodeEntities(value).slice(0, 500);
  }
  return undefined;
}

function resolveLicense(raw: string | undefined): { rights: BersaDeclaredRights; evidence: string; url?: string } {
  if (!raw) return { rights: "unknown", evidence: "Aucune licence explicite détectée dans les métadonnées ou les liens rel=license." };
  let url: URL;
  try { url = new URL(raw, "https://example.invalid"); }
  catch { return { rights: "unknown", evidence: "Déclaration de licence illisible." }; }
  const normalized = (url.hostname + url.pathname).toLowerCase();
  if (/creativecommons\.org\/(?:publicdomain\/zero|licenses\/zero)\//.test(normalized)) {
    return { rights: "cc0", evidence: "Lien de licence CC0 déclaré par la page.", url: raw };
  }
  if (/creativecommons\.org\/licenses\/by-sa\//.test(normalized)) {
    return { rights: "cc-by-sa", evidence: "Lien de licence CC BY-SA déclaré par la page.", url: raw };
  }
  if (/creativecommons\.org\/licenses\/by\//.test(normalized)) {
    return { rights: "cc-by", evidence: "Lien de licence CC BY déclaré par la page.", url: raw };
  }
  if (/creativecommons\.org\/publicdomain\/mark\//.test(normalized)) {\n    return { rights: "unknown", evidence: "Creative Commons Public Domain Mark détecté : marque informative, pas une licence ni une preuve universelle de domaine public ; juridiction et droits sous-jacents à vérifier humainement.", url: raw };\n  }\n  if (/creativecommons\.org\/licenses\/(by-nc|by-nd|by-nc-nd|by-nc-sa)\//.test(normalized)) {
    return { rights: "restricted", evidence: "Licence déclarée comportant des restrictions ou une autorisation à vérifier.", url: raw };
  }
  if (/rightsstatements\.org/.test(normalized)) {
    return { rights: "unknown", evidence: "RightsStatements détecté : une interprétation juridique spécifique est nécessaire.", url: raw };
  }
  return { rights: "unknown", evidence: "Licence déclarée mais non reconnue automatiquement ; vérification humaine requise.", url: raw };
}

function htmlText(html: string): string {
  return decodeEntities(html.replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " "))
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}

function denied(candidate: BersaSourceCandidate, reason: string): BersaCandidateVerification {
  return {
    dossierId: candidate.dossierId, requestedUrl: candidate.url,
    declaredRights: "unknown", rightsEvidence: reason, fetchedCharacters: 0,
    verificationStatus: "blocked", trainingAuthorization: "unknown",
    trainingEligible: false, warnings: [reason],
  };
}

/** Inspect one candidate's public HTML page and its explicit licence metadata. */
export async function verifyBersaSourceCandidate(
  candidate: BersaSourceCandidate,
  options: BersaCandidateVerificationOptions = {},
): Promise<BersaCandidateVerification> {
  const initial = safePublicUrl(candidate.url);
  if (!initial) return denied(candidate, "URL non publique ou non sûre : accès refusé.");
  const timeoutMs = options.timeoutMs ?? 6000;
  const maximumBytes = options.maximumBytes ?? 1_000_000;
  const maximumRedirects = options.maximumRedirects ?? 3;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 500 || timeoutMs > 20_000
    || !Number.isSafeInteger(maximumBytes) || maximumBytes < 10_000 || maximumBytes > 2_000_000
    || !Number.isSafeInteger(maximumRedirects) || maximumRedirects < 0 || maximumRedirects > 5) {
    throw new Error("Invalid BERSA candidate verification limits.");
  }
  // Never fall back to global fetch: this module cannot pin DNS resolution
  // to a public address. Production callers must inject a trusted egress
  // transport that enforces public-IP policy at connection time.
  const fetcher = options.fetcher;
  if (!fetcher) return denied(candidate, "Aucun transport réseau sortant contrôlé : récupération refusée.");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
  const warnings: string[] = [];
  let current = initial;
  let response: Response | undefined;
  try {
    for (let redirects = 0; redirects <= maximumRedirects; redirects += 1) {
      response = await fetcher(current, {
        method: "GET", redirect: "manual", signal,
        headers: { Accept: "text/html,application/xhtml+xml;q=0.9", "User-Agent": "BERSA-LM-ResearchBot/1.0" },
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location || redirects === maximumRedirects) {
          return denied(candidate, "Redirection absente ou trop longue : vérification bloquée.");
        }
        const next = safePublicUrl(new URL(location, current).toString());
        if (!next) return denied(candidate, "Redirection vers une adresse non sûre : accès refusé.");
        current = next;
        continue;
      }
      break;
    }
    if (!response || !response.ok) {
      return {
        dossierId: candidate.dossierId, requestedUrl: candidate.url, finalUrl: current.toString(),
        ...(response ? { httpStatus: response.status } : {}),
        declaredRights: "unknown", rightsEvidence: "Page inaccessible ou réponse HTTP non valide.",
        fetchedCharacters: 0, verificationStatus: "unavailable", trainingAuthorization: "unknown",
        trainingEligible: false, warnings: ["La page n'a pas pu être consultée."],
      };
    }
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
      return {
        dossierId: candidate.dossierId, requestedUrl: candidate.url, finalUrl: current.toString(),
        httpStatus: response.status, contentType, declaredRights: "unknown",
        rightsEvidence: "Format non HTML : aucun texte ni droit n'a été extrait automatiquement.",
        fetchedCharacters: 0, verificationStatus: "unavailable", trainingAuthorization: "unknown",
        trainingEligible: false, warnings: ["Le format du document exige un extracteur adapté et une vérification dédiée."],
      };
    }
    const declaredLength = Number(response.headers.get("content-length") ?? 0);
    if (declaredLength > maximumBytes) {
      return denied(candidate, "Page supérieure à la limite de taille autorisée.");
    }
    if (!response.body) return denied(candidate, "La page ne fournit aucun contenu lisible.");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel();
        return denied(candidate, "Page tronquée : limite de taille atteinte.");
      }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    const html = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    const title = extractMeta(html, "citation_title")
      ?? html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, " ").trim();
    const author = extractMeta(html, "citation_author") ?? extractMeta(html, "author");
    const publicationDate = extractMeta(html, "citation_publication_date")
      ?? extractMeta(html, "datePublished") ?? extractMeta(html, "DC.date");
    const licenseTag = html.match(/<link[^>]+rel=["'][^"']*license[^"']*["'][^>]+href=["']([^"']+)["'][^>]*>/i)
      ?? html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["'][^"']*license[^"']*["'][^>]*>/i);
    const declaredLicense = extractMeta(html, "license") ?? extractMeta(html, "dc.rights")
      ?? (licenseTag?.[1] ? new URL(licenseTag[1], current).toString() : undefined);
    const license = resolveLicense(declaredLicense);
    const excerpt = htmlText(html).slice(0, 5000);
    if (!declaredLicense) warnings.push("Aucune licence explicite trouvée : la disponibilité publique ne vaut pas autorisation d'entraînement.");
    warnings.push("Métadonnées extraites automatiquement : vérifier la licence et les conditions du site avant tout usage.");
    return {
      dossierId: candidate.dossierId, requestedUrl: candidate.url, finalUrl: current.toString(),
      httpStatus: response.status, contentType,
      ...(title ? { pageTitle: decodeEntities(title).slice(0, 500) } : {}),
      ...(author ? { author } : {}),
      ...(publicationDate ? { publicationDate } : {}),
      ...(license.url ? { declaredLicenseUrl: license.url } : {}),
      declaredRights: license.rights, rightsEvidence: license.evidence,
      textExcerpt: excerpt, fetchedCharacters: excerpt.length,
      verificationStatus: "metadata_inspected",
      // Even a detected CC licence is not a legal approval; human review is mandatory.
      trainingAuthorization: "unknown", trainingEligible: false, warnings,
    };
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return {
      dossierId: candidate.dossierId, requestedUrl: candidate.url,
      declaredRights: "unknown", rightsEvidence: "Échec de récupération ou délai dépassé.",
      fetchedCharacters: 0, verificationStatus: "unavailable", trainingAuthorization: "unknown",
      trainingEligible: false, warnings: [error instanceof Error ? error.message : "Erreur de récupération."],
    };
  } finally {
    clearTimeout(timeout);
  }
}
