/** Non-destructive quality checks for discovered source metadata. */
export interface BersaSourceCandidateForAudit {
  readonly dossierId: string;
  readonly candidateId: string;
  readonly canonicalUrl: string;
  readonly title: string;
  readonly provider: string;
  readonly excerpt: string;
}

export interface BersaSourceDuplicateGroup {
  readonly normalizedUrl: string;
  readonly candidateIds: readonly string[];
  readonly dossierIds: readonly string[];
  readonly titles: readonly string[];
  readonly crossDossier: boolean;
}

export interface BersaSourceQualityReport {
  readonly totalCandidates: number;
  readonly uniqueUrls: number;
  readonly duplicateGroups: readonly BersaSourceDuplicateGroup[];
  readonly emptyExcerptCandidateIds: readonly string[];
  readonly missingMetadataCandidateIds: readonly string[];
  readonly crossDossierDuplicateCount: number;
  /** This audit never grants rights or training eligibility. */
  readonly trainingEligibleCount: 0;
}

/** Remove fragments and common tracking parameters while preserving meaningful query parameters. */
export function normalizeBersaSourceUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
    }
    url.hostname = url.hostname.toLowerCase();
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
    url.searchParams.sort();
    return url.toString();
  } catch {
    return null;
  }
}

/** Reports duplicate URLs and incomplete metadata; it never mutates or rejects a source. */
export function auditBersaSourceCandidates(
  candidates: readonly BersaSourceCandidateForAudit[],
): BersaSourceQualityReport {
  const byUrl = new Map<string, BersaSourceCandidateForAudit[]>();
  const emptyExcerptCandidateIds: string[] = [];
  const missingMetadataCandidateIds: string[] = [];

  for (const candidate of candidates) {
    const normalizedUrl = normalizeBersaSourceUrl(candidate.canonicalUrl);
    if (normalizedUrl) {
      const group = byUrl.get(normalizedUrl) ?? [];
      group.push(candidate);
      byUrl.set(normalizedUrl, group);
    } else {
      missingMetadataCandidateIds.push(candidate.candidateId);
    }
    if (!candidate.excerpt.trim()) emptyExcerptCandidateIds.push(candidate.candidateId);
    if (!candidate.dossierId.trim() || !candidate.candidateId.trim()
      || !candidate.title.trim() || !candidate.provider.trim()) {
      missingMetadataCandidateIds.push(candidate.candidateId);
    }
  }

  const duplicateGroups = [...byUrl.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([normalizedUrl, group]): BersaSourceDuplicateGroup => {
      const dossierIds = [...new Set(group.map((item) => item.dossierId))].sort();
      return {
        normalizedUrl,
        candidateIds: [...new Set(group.map((item) => item.candidateId))].sort(),
        dossierIds,
        titles: [...new Set(group.map((item) => item.title))].sort(),
        crossDossier: dossierIds.length > 1,
      };
    })
    .sort((a, b) => a.normalizedUrl.localeCompare(b.normalizedUrl));

  return {
    totalCandidates: candidates.length,
    uniqueUrls: byUrl.size,
    duplicateGroups,
    emptyExcerptCandidateIds: [...new Set(emptyExcerptCandidateIds)].sort(),
    missingMetadataCandidateIds: [...new Set(missingMetadataCandidateIds)].sort(),
    crossDossierDuplicateCount: duplicateGroups.filter((group) => group.crossDossier).length,
    trainingEligibleCount: 0,
  };
}
