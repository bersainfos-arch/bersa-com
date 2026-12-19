import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ExternalLink, Globe2, Search, BookOpen, X, LoaderCircle, ArrowUpRight, Library, Download, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { searchPublicWeb, type ResearchSource } from "../../bersa-ai/src/public-web-research";
import { saveResearchSources } from "../../bersa-ai/src/local-knowledge";
import { supabase } from "@/integrations/supabase/client";

const QUICK_SEARCHES = ["Droit OHADA", "Éducation en Afrique", "Intelligence artificielle", "Santé publique"];

function getSafeSourceUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function BersaHomeSearch() {
  const [query, setQuery] = useState("");
  const [sources, setSources] = useState<ResearchSource[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [googleUrl, setGoogleUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const [actionMessage, setActionMessage] = useState("");
  const [savingUrl, setSavingUrl] = useState("");
  const [selectedSource, setSelectedSource] = useState<ResearchSource | null>(null);

  function downloadDisplayedText(source: ResearchSource) {
    const text = [source.title, "", source.excerpt || "Aucun extrait textuel fourni par la source.", "", "Source : " + source.url, "Fournisseur : " + source.provider, source.publishedAt ? "Date : " + source.publishedAt : ""].filter(Boolean).join("\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = (source.title || "document-bersa").replace(/[^a-z0-9-_]+/gi, "-").slice(0, 70) + ".txt";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    setActionMessage("Le texte affiché et les informations de sa source ont été téléchargés. Ce fichier ne remplace pas le document intégral.");
  }

  async function saveSourceInBersa(source: ResearchSource) {
    if (savingUrl) return;
    setSavingUrl(source.url);
    setActionMessage("");
    try {
      const { data, error } = await supabase.auth.getUser();
      if (error) throw error;
      if (!data.user?.id) throw new Error("Connectez-vous à BERSA pour enregistrer cette référence dans votre espace personnel.");
      const saved = await saveResearchSources(data.user.id, [{
        title: source.title, url: source.url, excerpt: source.excerpt || source.title,
        provider: source.provider, ...(source.publishedAt ? { publishedAt: source.publishedAt } : {}),
      }]);
      if (!saved) throw new Error("La source ne contient pas assez d'informations pour être enregistrée.");
      setActionMessage("Référence enregistrée dans le stockage local de cet appareil, dans l’espace associé à votre compte. Elle n’est pas encore synchronisée dans le cloud.");
    } catch (error) {
      setActionMessage(error instanceof Error ? error.message : "Enregistrement dans BERSA impossible.");
    } finally {
      setSavingUrl("");
    }
  }

  async function shareSource(source: ResearchSource) {
    const shareData = { title: source.title, text: [source.excerpt, source.provider].filter(Boolean).join(" · "), url: source.url };
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share(shareData);
        setActionMessage("Partage transmis.");
      } else if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText([source.title, source.url, source.excerpt].filter(Boolean).join("\\n"));
        setActionMessage("Lien et informations copiés : vous pouvez les partager.");
      } else {
        throw new Error("Le partage n'est pas disponible dans ce navigateur.");
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setActionMessage(error instanceof Error ? error.message : "Partage impossible.");
    }
  }

  async function runSearch(value = query) {
    const cleanQuery = value.trim();
    if (cleanQuery.length < 3 || busy) return;
    setQuery(cleanQuery);
    setBusy(true);
    setSearched(true);
    setSources([]);
    setSelectedSource(null);
    setWarnings([]);
    setGoogleUrl("");
    try {
      const result = await searchPublicWeb(cleanQuery);
      setSources(result.sources);
      setWarnings(result.warnings);
      setGoogleUrl(result.googleSearchUrl ?? "");
    } catch (error) {
      setWarnings([error instanceof Error ? error.message : "La recherche documentaire est momentanément indisponible."]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="bersa-home-search-title" className="mx-3 mt-3 overflow-hidden rounded-2xl border border-blue-200 bg-white shadow-sm">
      <div className="bg-gradient-to-r from-[#0A2342] via-[#123B68] to-[#0A2342] p-4 text-white">
        <div className="flex items-center gap-2">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/10"><Globe2 className="size-5 text-amber-300" /></div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-blue-200">Recherche documentaire multi-sources</p>
            <h2 id="bersa-home-search-title" className="text-lg font-extrabold leading-tight">Moteur de recherche BERSA-LM</h2>
          </div>
          <Link to="/bersa-lm" className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/30 px-2.5 py-2 text-[11px] font-semibold text-white hover:bg-white/10">
            Espace complet <ArrowUpRight className="size-3.5" />
          </Link>
        </div>
        <p className="mt-2 text-xs leading-5 text-blue-100">Explorez le Web public et les catalogues scientifiques. Ouvrez les sources originales et poursuivez l’ajout des documents accessibles dans votre espace BERSA.</p>
      </div>

      <div className="space-y-3 p-3 sm:p-4">
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); void runSearch(); }}>
          <div className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-100">
            <Search className="size-4 shrink-0 text-blue-700" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Rechercher sur le Web et les catalogues" placeholder="Sujet, mémoire, thèse, article, ouvrage…" className="h-full min-w-0 flex-1 border-0 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400" />
            {query && <button type="button" aria-label="Effacer la recherche" onClick={() => { setQuery(""); setSources([]); setSelectedSource(null); setWarnings([]); setGoogleUrl(""); setSearched(false); }} className="rounded-full p-1 text-slate-400 hover:bg-slate-100"><X className="size-4" /></button>}
          </div>
          <Button type="submit" disabled={busy || query.trim().length < 3} className="h-12 w-full bg-blue-700 px-5 text-white hover:bg-blue-800 sm:w-auto">
            {busy ? <><LoaderCircle className="mr-2 size-4 animate-spin" />Recherche…</> : <><Search className="mr-2 size-4" />Rechercher</>}
          </Button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {QUICK_SEARCHES.map((item) => <button key={item} type="button" onClick={() => { setQuery(item); void runSearch(item); }} disabled={busy} className="rounded-full border border-blue-100 bg-blue-50 px-3 py-1.5 text-[10px] font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50">{item}</button>)}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg bg-slate-50 p-2"><Globe2 className="size-4 text-blue-700" /><p className="mt-1 text-[11px] font-semibold text-slate-800">Web public</p><p className="text-[10px] text-slate-500">Moteurs et sites indexés</p></div>
          <div className="rounded-lg bg-slate-50 p-2"><BookOpen className="size-4 text-blue-700" /><p className="mt-1 text-[11px] font-semibold text-slate-800">Catalogues</p><p className="text-[10px] text-slate-500">Crossref, OpenAlex, arXiv…</p></div>
          <div className="rounded-lg bg-slate-50 p-2"><Library className="size-4 text-blue-700" /><p className="mt-1 text-[11px] font-semibold text-slate-800">Bibliothèque</p><p className="text-[10px] text-slate-500">Ajout sécurisé dans BERSA</p></div>
          <div className="rounded-lg bg-slate-50 p-2"><ExternalLink className="size-4 text-blue-700" /><p className="mt-1 text-[11px] font-semibold text-slate-800">Sources originales</p><p className="text-[10px] text-slate-500">Ouverture chez l’éditeur</p></div>
        </div>

        {busy && <p role="status" className="flex items-center gap-2 rounded-lg bg-blue-50 p-3 text-xs text-blue-900"><LoaderCircle className="size-4 animate-spin" />Interrogation des moteurs et catalogues disponibles…</p>}
        {warnings.length > 0 && <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">{warnings.map((warning, index) => <p key={index}>{warning}</p>)}</div>}

        {searched && !busy && <div className="space-y-2" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-bold text-slate-900">Résultats de recherche</p><span className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800">{sources.length} source(s)</span></div>
          {sources.length === 0 && warnings.length === 0 && <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">Aucun résultat exploitable pour cette recherche. Essayez un autre terme ou complétez avec Google.</p>}
          {sources.map((source, index) => <article key={source.url + index} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center gap-2"><span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700">{source.provider}</span>{source.publishedAt && <span className="text-[10px] text-slate-500">{source.publishedAt}</span>}{source.contentFetched && <span className="text-[10px] font-medium text-emerald-700">Contenu consulté</span>}</div>
            <button type="button" onClick={() => { setSelectedSource(source); setActionMessage(""); }} className="mt-2 block break-words text-left text-sm font-semibold leading-5 text-blue-800 underline underline-offset-2">{source.title} <BookOpen className="inline size-3" /></button>
            {source.excerpt && <p className="mt-1 break-words text-xs leading-5 text-slate-600">{source.excerpt}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => { setSelectedSource(source); setActionMessage(""); }} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-[11px] font-semibold text-white hover:bg-blue-800"><BookOpen className="size-3" />Consulter dans BERSA</button>
              <a href={source.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">Site d’origine <ExternalLink className="size-3" /></a>
              <button type="button" onClick={() => downloadDisplayedText(source)} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"><Download className="size-3" />Télécharger l’extrait</button>
              <button type="button" onClick={() => void saveSourceInBersa(source)} disabled={!!savingUrl} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-emerald-300 px-3 py-2 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50">{savingUrl === source.url ? <LoaderCircle className="size-3 animate-spin" /> : <Library className="size-3" />}{savingUrl === source.url ? "Enregistrement…" : "Enregistrer dans BERSA"}</button>
              <button type="button" onClick={() => void shareSource(source)} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"><Share2 className="size-3" />Partager</button>
            </div>
          </article>)}
          {selectedSource && <section className="overflow-hidden rounded-xl border-2 border-blue-200 bg-white" aria-label="Lecteur de source BERSA">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b bg-blue-50 p-3">
              <div className="min-w-0 flex-1"><p className="text-[10px] font-bold uppercase tracking-wide text-blue-700">Lecteur documentaire BERSA</p><h3 className="mt-1 break-words text-sm font-bold text-slate-900">{selectedSource.title}</h3><p className="mt-1 break-all text-[10px] text-slate-600">{selectedSource.url}</p></div>
              <button type="button" onClick={() => setSelectedSource(null)} aria-label="Fermer le lecteur" className="rounded-lg p-2 text-slate-600 hover:bg-white"><X className="size-4" /></button>
            </div>
            <div className="bg-slate-50 p-3">
              <p className="mb-2 text-xs font-semibold text-slate-700">Aperçu du contenu externe</p>
              {getSafeSourceUrl(selectedSource.url) ? <iframe key={selectedSource.url} src={getSafeSourceUrl(selectedSource.url)!} title={"Aperçu : " + selectedSource.title} loading="lazy" referrerPolicy="no-referrer" sandbox="allow-forms allow-scripts allow-popups" className="h-[55vh] min-h-72 w-full rounded-lg border border-slate-300 bg-white" /> : <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Adresse de source non sécurisée ou invalide : aperçu désactivé.</p>}
              <p className="mt-2 text-[11px] leading-5 text-slate-600">Si le site refuse l’affichage intégré, utilisez « Ouvrir le site d’origine ». Certains éditeurs interdisent l’intégration ou exigent une connexion. BERSA ne prétend pas afficher un texte intégral lorsque la source ne le fournit pas.</p>
            </div>
            <div className="flex flex-wrap gap-2 border-t p-3">
              <button type="button" onClick={() => downloadDisplayedText(selectedSource)} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"><Download className="size-3" />Télécharger l’extrait affiché</button>
              <button type="button" onClick={() => void saveSourceInBersa(selectedSource)} disabled={!!savingUrl} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-emerald-300 px-3 py-2 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50">{savingUrl === selectedSource.url ? <LoaderCircle className="size-3 animate-spin" /> : <Library className="size-3" />}{savingUrl === selectedSource.url ? "Enregistrement…" : "Enregistrer la référence"}</button>
              <button type="button" onClick={() => void shareSource(selectedSource)} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"><Share2 className="size-3" />Partager</button>
              {getSafeSourceUrl(selectedSource.url) && <a href={getSafeSourceUrl(selectedSource.url)!} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-[11px] font-semibold text-white hover:bg-blue-800">Ouvrir le site d’origine <ExternalLink className="size-3" /></a>}
            </div>
          </section>}
          {googleUrl && <a href={googleUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100">Compléter la recherche avec Google <ExternalLink className="size-3" /></a>}
          {actionMessage && <p role="status" className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-[11px] leading-5 text-blue-900">{actionMessage}</p>}
          <p className="rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-600">Le lecteur intégré affiche la page uniquement lorsque le site autorise l’intégration. Le téléchargement proposé ici concerne l’extrait et la référence, pas le fichier intégral. L’enregistrement exige une connexion et conserve actuellement la référence et son extrait sur cet appareil ; il ne s’agit pas encore d’un dépôt cloud Supabase.</p>
        </div>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <p className="text-[10px] leading-4 text-slate-500">Web général · Wikimedia · Crossref · OpenAlex · Open Library · Europe PMC · arXiv et autres sources disponibles.</p>
          <Link to="/bersa-lm" className="text-[11px] font-bold text-blue-800 underline underline-offset-2">Ouvrir tous les outils documentaires</Link>
        </div>
      </div>
    </section>
  );
}
