/** Validate a public HTTPS URL without restricting BERSA to a fixed publisher allowlist.
 * Reject credentials, non-standard ports, IP literals and local/reserved hostnames.
 */
export function isSafeBersaPublicHttpsUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    const labels = host.split(".");
    const isIpLiteral = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(":") || host.startsWith("[");
    const reservedSuffix = /\.(?:localhost|local|internal|test|invalid|example|onion|home|lan|corp|private|intranet|arpa)$/;
    const validHost = Boolean(host) && !isIpLiteral && host.includes(".")
      && host !== "localhost" && !reservedSuffix.test(host)
      && labels.every((label) => label.length > 0 && label.length <= 63
        && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label));
    return url.protocol === "https:" && !url.username && !url.password
      && (!url.port || url.port === "443") && url.toString().length <= 2048
      && validHost;
  } catch {
    return false;
  }
}

/** Validate same-host-family redirects. */
export function isSameTrustedHttpsHostFamily(requestedRaw: string, finalRaw: string): boolean {
  try {
    const requested = new URL(requestedRaw);
    const resolved = new URL(finalRaw);
    const requestedHost = requested.hostname.toLowerCase();
    const resolvedHost = resolved.hostname.toLowerCase();
    return isSafeBersaPublicHttpsUrl(requestedRaw) && isSafeBersaPublicHttpsUrl(finalRaw)
      && (resolvedHost === requestedHost || resolvedHost.endsWith("." + requestedHost));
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
  "leganet.cd","droitcongolais.info","gouv.cd","presidence.cd","assemblee-nationale.cd","senat.cd",
  "base-search.net","repository.uwc.ac.za","wiredspace.wits.ac.za","repository.up.ac.za","ir.uz.ac.zw",
  "repository.udsm.ac.tz","erepository.uonbi.ac.ke","repository.unam.edu.na","repository.unilus.ac.zm",
  "dspace.unza.zm","repository.uneca.org","repository.au.int","digitallibrary.un.org","documents.un.org",
  "iris.who.int","openknowledge.worldbank.org","documents.worldbank.org","afdb.org","fao.org","unicef.org",
  "unhcr.org","reliefweb.int","data.un.org","ourworldindata.org","ec.europa.eu","eprints.lse.ac.uk",
  "eprints.soton.ac.uk","eprints.whiterose.ac.uk","eprints.nottingham.ac.uk","repository.cam.ac.uk",
  "ora.ox.ac.uk","etheses.whiterose.ac.uk","escholarship.org","digitalcommons.unl.edu","scholarworks.umass.edu",
  "repository.library.noaa.gov","ntrs.nasa.gov","pmc.ncbi.nlm.nih.gov","biorxiv.org","medrxiv.org",
  "chemrxiv.org","papers.ssrn.com","datadryad.org","dataverse.org","figshare.com","protocols.io",
  "persee.fr","scielo.org","redalyc.org","erudit.org","openbookpublishers.com","openknowledge.worldbank.org",
  "standardebooks.org","wikisource.org","ilo.org","oecd.org","imf.org","oapen.org","doabooks.org"
]);

/** Check whether a URL belongs to BERSA's curated institutional/source registry. */
export function isTrustedBersaSourceUrl(raw: string): boolean {
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/\.$/, "");
    return isSafeBersaPublicHttpsUrl(raw)
      && [...TRUSTED_BERSA_SOURCE_ROOTS].some((root) => host === root || host.endsWith("." + root));
  } catch {
    return false;
  }
}

/** Permit redirects between any validated public HTTPS hosts, not only a curated publisher list. */
export function isAllowedTrustedDocumentRedirect(requestedRaw: string, finalRaw: string): boolean {
  return isSafeBersaPublicHttpsUrl(requestedRaw) && isSafeBersaPublicHttpsUrl(finalRaw);
}
