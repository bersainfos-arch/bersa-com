import { describe, expect, it } from "vitest";
import { isAllowedTrustedDocumentRedirect, isSafeBersaPublicHttpsUrl, isSameTrustedHttpsHostFamily, isTrustedBersaSourceUrl } from "./document-source-url";

describe("BERSA resolved document source URL", () => {
  it("accepts the registered source and its subdomains", () => {
    expect(isSameTrustedHttpsHostFamily("https://publisher.org/article", "https://publisher.org/files/paper.pdf")).toBe(true);
    expect(isSameTrustedHttpsHostFamily("https://publisher.org/article", "https://download.publisher.org/paper.pdf")).toBe(true);
  });
  it("rejects a redirect to a parent host because its registrable boundary cannot be proven", () => {
    expect(isSameTrustedHttpsHostFamily("https://www.publisher.org/article", "https://publisher.org/paper.pdf")).toBe(false);
  });
  it("allows DOI and Handle resolvers to reach independently trusted repositories", () => {
    expect(isAllowedTrustedDocumentRedirect("https://doi.org/10.1234/example", "https://link.springer.com/article/123")).toBe(true);
    expect(isAllowedTrustedDocumentRedirect("https://hdl.handle.net/1234/1", "https://agritrop.cirad.fr/1234")).toBe(true);
    expect(isAllowedTrustedDocumentRedirect("https://doi.org/10.1234/example", "https://unlisted-university.edu/paper.pdf")).toBe(true);
  });
  it("rejects redirects between separately trusted source families unless they start at a resolver", () => {
    expect(isSameTrustedHttpsHostFamily("https://hal.science/article/1", "https://doi.org/10.1234/example")).toBe(false);
    expect(isSameTrustedHttpsHostFamily("https://hdl.handle.net/1234/1", "https://agritrop.cirad.fr/1234")).toBe(false);
  });
  it("rejects unrelated hosts and unsafe protocols", () => {
    expect(isSameTrustedHttpsHostFamily("https://publisher.org/article", "https://other.org/paper.pdf")).toBe(false);
    expect(isSameTrustedHttpsHostFamily("https://publisher.org/article", "http://publisher.org/paper.pdf")).toBe(false);
  });
  it("rejects credentials, nonstandard ports and local or literal IP hosts", () => {
    expect(isSameTrustedHttpsHostFamily("https://user:pass@publisher.org/a", "https://publisher.org/paper.pdf")).toBe(false);
    expect(isSameTrustedHttpsHostFamily("https://publisher.org:8443/a", "https://publisher.org/paper.pdf")).toBe(false);
    expect(isSameTrustedHttpsHostFamily("https://localhost/a", "https://localhost/paper.pdf")).toBe(false);
    expect(isSameTrustedHttpsHostFamily("https://127.0.0.1/a", "https://127.0.0.1/paper.pdf")).toBe(false);
  });
  it("recognizes additional African and international academic repositories", () => {
    expect(isTrustedBersaSourceUrl("https://hal.science/hal-00000000")).toBe(true);
    expect(isTrustedBersaSourceUrl("https://www.ajol.info/index.php/journal/article/view/1")).toBe(true);
    expect(isTrustedBersaSourceUrl("https://scielo.org/article/1")).toBe(true);
    expect(isTrustedBersaSourceUrl("https://persee.fr/doc/example")).toBe(true);
    expect(isTrustedBersaSourceUrl("https://hdl.handle.net/1234/5678")).toBe(true);
    expect(isTrustedBersaSourceUrl("https://agritrop.cirad.fr/123456")).toBe(true);
    expect(isTrustedBersaSourceUrl("https://biblio.ugent.be/publication/123")).toBe(true);
    expect(isTrustedBersaSourceUrl("https://dumas.ccsd.cnrs.fr/document/123")).toBe(true);
    expect(isTrustedBersaSourceUrl("https://orbi.uliege.be/handle/123")).toBe(true);
    expect(isTrustedBersaSourceUrl("https://orbi.umons.ac.be/handle/123")).toBe(true);
    expect(isTrustedBersaSourceUrl("https://serval.unil.ch/resource/123")).toBe(true);
    expect(isTrustedBersaSourceUrl("https://scholar.valpo.edu/article/123")).toBe(true);
    expect(isTrustedBersaSourceUrl("https://hal.univ-lorraine.fr/hal-123")).toBe(true);
    expect(isTrustedBersaSourceUrl("https://www.openbookpublishers.com/book/123")).toBe(true);
    expect(isTrustedBersaSourceUrl("https://untrusted-example.org/paper.pdf")).toBe(false);
    expect(isTrustedBersaSourceUrl("http://hal.science/paper.pdf")).toBe(false);
  });
  it("allows unlisted public HTTPS domains while rejecting local and unsafe destinations", () => {
    expect(isSafeBersaPublicHttpsUrl("https://unlisted-university.edu/research/paper.pdf")).toBe(true);
    expect(isSafeBersaPublicHttpsUrl("https://unlisted-university.edu./research/paper.pdf")).toBe(true);
    expect(isSafeBersaPublicHttpsUrl("https://publisher.example/paper.pdf")).toBe(false);
    expect(isSafeBersaPublicHttpsUrl("http://unlisted-university.edu/paper.pdf")).toBe(false);
    expect(isSafeBersaPublicHttpsUrl("https://10.0.0.1/private")).toBe(false);
    expect(isSafeBersaPublicHttpsUrl("https://localhost/private")).toBe(false);
    expect(isSafeBersaPublicHttpsUrl("https://unlisted-university.edu:8443/paper.pdf")).toBe(false);
  });
  it("allows safe public HTTPS redirects from ordinary publishers and resolvers", () => {
    expect(isAllowedTrustedDocumentRedirect("https://unlisted-university.edu/article", "https://unrelated-host.org/file.pdf")).toBe(true);
    expect(isAllowedTrustedDocumentRedirect("https://doi.org/10.1234/example", "https://unlisted-university.edu/file.pdf")).toBe(true);
    expect(isAllowedTrustedDocumentRedirect("https://hdl.handle.net/1234/1", "https://repository.ugent.be/file.pdf")).toBe(true);
    expect(isAllowedTrustedDocumentRedirect("https://unlisted-university.edu/article", "http://unrelated-host.org/file.pdf")).toBe(false);
    expect(isAllowedTrustedDocumentRedirect("https://unlisted-university.edu/article", "https://127.0.0.1/private")).toBe(false);
  });
  it("allows public HTTPS hosts and cross-domain redirects without a publisher allowlist", () => {
    expect(isSafeBersaPublicHttpsUrl("https://unlisted-university.edu/paper.pdf")).toBe(true);
    expect(isTrustedBersaSourceUrl("https://unlisted-university.edu/paper.pdf")).toBe(false);
    expect(isAllowedTrustedDocumentRedirect("https://unlisted-university.edu/article", "https://another-public-host.net/files/paper.pdf")).toBe(true);
    expect(isAllowedTrustedDocumentRedirect("https://doi.org/10.1234/example", "https://unlisted-university.edu/paper.pdf")).toBe(true);
    expect(isAllowedTrustedDocumentRedirect("https://unlisted-university.edu/article", "http://unlisted-university.edu/paper.pdf")).toBe(false);
    expect(isAllowedTrustedDocumentRedirect("https://unlisted-university.edu/article", "https://127.0.0.1/private")).toBe(false);
  });
  it("rejects malformed URLs", () => {
    expect(isSameTrustedHttpsHostFamily("not-a-url", "https://publisher.org/paper.pdf")).toBe(false);
  });
});
