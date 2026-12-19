/** Validate same-family redirects, or a trusted DOI/Handle resolver to an independently trusted repository. */
export function isSameTrustedHttpsHostFamily(requestedRaw: string, finalRaw: string): boolean {
  try {
    const requested = new URL(requestedRaw);
    const resolved = new URL(finalRaw);
    const validHost = (hostname: string) => {
      const host = hostname.toLowerCase().replace(/\.$/, "");
      if (!host || host.includes(":") || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)
        || !host.includes(".") || host === "localhost"
        || /\.(?:localhost|local|internal|test|invalid|example|onion)$/.test(host)) return false;
      return host.split(".").every((label) => label.length > 0 && label.length <= 63
        && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label));
    };
    const requestedHost = requested.hostname.toLowerCase();
    const resolvedHost = resolved.hostname.toLowerCase();
    const sameHostFamily = resolvedHost === requestedHost
      || resolvedHost.endsWith("." + requestedHost);
    return requested.protocol === "https:" && resolved.protocol === "https:"
      && !requested.username && !requested.password && !resolved.username && !resolved.password
      && (!requested.port || requested.port === "443") && (!resolved.port || resolved.port === "443")
      && requested.toString().length <= 2048 && resolved.toString().length <= 2048
      && validHost(requestedHost) && validHost(resolvedHost) && sameHostFamily;
  } catch {
    return false;
  }
}

const TRUSTED_BERSA_SOURCE_ROOTS = new Set([
  "wikipedia.org","wikimedia.org","doi.org","wikibooks.org","wikiversity.org","wikisource.org","wiktionary.org","wikidata.org","arxiv.org","europepmc.org","ncbi.nlm.nih.gov","plos.org","zenodo.org","doaj.org","osf.io","creativecommons.org",
  "openstax.org","oapen.org","doabooks.org","archive.org","gutenberg.org","standardebooks.org","openlibrary.org","oercommons.org","libretexts.org","saylor.org","pressbooks.pub","opentextbc.ca","open.umn.edu","open.oregonstate.education","oerknowledgecloud.org","oerworldmap.org",
  "nature.com","science.org","sciencemag.org","cell.com","elsevier.com","sciencedirect.com","springer.com","springeropen.com","wiley.com","onlinelibrary.wiley.com",
  "tandfonline.com","taylorfrancis.com","sagepub.com","frontiersin.org","mdpi.com","hindawi.com","biomedcentral.com","bmj.com","thelancet.com","nejm.org",
  "jamanetwork.com","annualreviews.org","cambridge.org","oxfordacademic.com","oup.com","jstor.org","projectmuse.org","aps.org","aip.org","acs.org","rsc.org",
  "ieee.org","acm.org","ssrn.com","biorxiv.org","medrxiv.org","researchsquare.com","core.ac.uk","semanticscholar.org","openalex.org","crossref.org","datacite.org",
  "un.org","who.int","unesco.org","worldbank.org","oecd.org","imf.org","wipo.int","ohchr.org","europa.eu","legislation.gov.uk","gov.uk",
  "ilo.org","unicef.org","unhcr.org","fao.org","unesdoc.unesco.org","data.europa.eu","eur-lex.europa.eu","curia.europa.eu","icj-cij.org","icc-cpi.int",
  "hal.science","theses.fr","persee.fr","cairn.info","hdl.handle.net","cirad.fr","ugent.be","cnrs.fr","ulb.be","uliege.be","umons.ac.be","unil.ch","valpo.edu","univ-lorraine.fr","openbookpublishers.com","erudit.org","ajol.info","scielo.org","redalyc.org","openaire.eu","figshare.com","dryad.org","dataverse.harvard.edu","protocols.io","researchgate.net","academia.edu",
  "leganet.cd","droitcongolais.info","gouv.cd","presidence.cd","assemblee-nationale.cd","senat.cd"
]);


/** DOI and Handle are resolver services: they legitimately redirect to a publisher or repository.
 * The destination must still be HTTPS and independently present in BERSA's source allowlist.
 */
export function isAllowedTrustedDocumentRedirect(requestedRaw: string, finalRaw: string): boolean {
  if (isSameTrustedHttpsHostFamily(requestedRaw, finalRaw)) return true;
  try {
    const requested = new URL(requestedRaw);
    const resolverHost = requested.hostname.toLowerCase().replace(/\\.$/, "");
    const isResolver = ["doi.org", "hdl.handle.net"].some((root) =>
      resolverHost === root || resolverHost.endsWith("." + root));
    return isResolver && isTrustedBersaSourceUrl(requested.toString())
      && isTrustedBersaSourceUrl(finalRaw);
  } catch {
    return false;
  }
}
\n/** Validate a final publisher URL against the same allowlist used by source download. */
export function isTrustedBersaSourceUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    const validHost = Boolean(host) && !host.includes(":")
      && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)
      && host.includes(".") && host !== "localhost"
      && !/\.(?:localhost|local|internal|test|invalid|example|onion)$/.test(host)
      && host.split(".").every((label) => label.length > 0 && label.length <= 63
        && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label));
    const trusted = [...TRUSTED_BERSA_SOURCE_ROOTS].some((root) => host === root || host.endsWith("." + root));
    return url.protocol === "https:" && !url.username && !url.password
      && (!url.port || url.port === "443") && url.toString().length <= 2048
      && validHost && trusted;
  } catch {
    return false;
  }
}


/** DOI and Handle are resolver services: they may redirect to a publisher or repository.
 * The destination must still be HTTPS and independently present in BERSA's source allowlist.
 */
export function isAllowedTrustedDocumentRedirect(requestedRaw: string, finalRaw: string): boolean {
  if (isSameTrustedHttpsHostFamily(requestedRaw, finalRaw)) return true;
  try {
    const requested = new URL(requestedRaw);
    const resolverHost = requested.hostname.toLowerCase().replace(/\\.$/, "");
    const isResolver = ["doi.org", "hdl.handle.net"].some((root) =>
      resolverHost === root || resolverHost.endsWith("." + root));
    return isResolver && isTrustedBersaSourceUrl(requested.toString())
      && isTrustedBersaSourceUrl(finalRaw);
  } catch {
    return false;
  }
}
