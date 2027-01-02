import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft, AudioLines, CloudCheck, Download, FileText,
  Grid2X2, Menu, Monitor, Pencil, Printer, Search, Share2, Maximize2, X
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { importDocumentFile, peekDocumentFile, queueDocumentFile, sanitizeDocumentHtml, takeDocumentFile } from "@/lib/document-import";
import { getDocumentFormat, documentFormatLabel } from "@/lib/document-format";
import { signedCommunity } from "@/lib/community";
import { DocumentReaderPaper } from "@/components/DocumentReaderPaper";
import { PdfReaderPages } from "@/components/PdfReaderPages";
import { buildReaderPaper } from "@/lib/document-reader-paper";
import type { SavedLayout } from "@/lib/writer-layout";

export const Route = createFileRoute("/lecteur/$id")({
  head: () => ({ meta: [
    { title: "Lecture de document — BERSA" },
    { name: "description", content: "Consultez votre document dans une présentation paginée adaptée au téléphone." },
    { name: "robots", content: "noindex, nofollow" },
  ] }),
  component: DocumentReader,
});

type ReaderDoc = { id: string; title: string; content: string; category: string; updated_at: string; word_count: number; layout?: SavedLayout };

function DocumentReader() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const [doc, setDoc] = useState<ReaderDoc | null>(null);
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let active = true;
    let localObjectUrl = "";
    if (id === "local") {
      const incoming = peekDocumentFile();
      if (!incoming) {
        setError("Aucun fichier n’a été transmis au lecteur. Revenez dans Fichier et choisissez « Ouvrir avec ».");
        return () => { active = false; };
      }
      setLocalFile(incoming);
      const baseDoc: ReaderDoc = {
        id: "local",
        title: incoming.name,
        content: "",
        category: "document",
        updated_at: new Date().toISOString(),
        word_count: 0,
      };
      if (/\.pdf$/i.test(incoming.name) || incoming.type === "application/pdf") {
        localObjectUrl = URL.createObjectURL(incoming);
        setSourceUrl(localObjectUrl);
        setDoc(baseDoc);
      } else {
        void importDocumentFile(incoming).then(result => {
          if (!active) return;
          const text = new DOMParser().parseFromString(result.html, "text/html").body.textContent || "";
          setDoc({ ...baseDoc, content: result.html, ...(result.layout ? { layout: result.layout } : {}), word_count: text.trim() ? text.trim().split(/\s+/).length : 0 });
        }).catch(cause => {
          if (active) setError(cause instanceof Error ? cause.message : "Impossible de lire ce fichier.");
        });
      }
      return () => {
        active = false;
        if (localObjectUrl) URL.revokeObjectURL(localObjectUrl);
      };
    }

    void supabase.from("user_docs").select("id,title,content,category,updated_at,word_count").eq("id", id).maybeSingle()
      .then(async ({ data, error: e }) => {
        if (!active) return;
        if (e || !data) { setError("Ce document est introuvable ou vous n’y avez pas accès."); return; }
        setDoc(data);
        const sourcePath = data.content.match(/data-bersa-source-path="([^"]+)"/)?.[1];
        if (sourcePath && /\.pdf$/i.test(data.title)) {
          try { const url = await signedCommunity(sourcePath); if (active) setSourceUrl(url); }
          catch { if (active) setSourceUrl(""); }
        }
      });
    return () => { active = false; };
  }, [id]);

  const format = doc ? getDocumentFormat(doc.title, doc.category, localFile?.type) : "text";
  const html = useMemo(() => sanitizeDocumentHtml(doc?.content || ""), [doc?.content]);
  const onPageChange = useCallback((next: number) => setPage(next), []);
  const pdf = format === "pdf" && Boolean(sourceUrl);

  useEffect(() => {
    if (!doc) return;
    if (pdf) return;
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const pages = parsed.querySelectorAll("section[data-writer-page]").length;
    setPageCount(Math.max(1, pages));
  }, [doc, html, pdf]);

  const printableHtml = () => buildReaderPaper(doc?.content || "", doc?.title || "Document", Math.max(320, window.innerWidth - 24), 1, doc?.layout);
  const print = () => {
    setToolsOpen(false);
    if (!doc) return;
    if (pdf && sourceUrl) { const w = window.open(sourceUrl, "_blank"); if (!w) setError("Autorisez les fenêtres contextuelles pour imprimer le PDF."); else w.focus(); return; }
    const w = window.open("", "_blank");
    if (!w) { setError("Le navigateur a bloqué la fenêtre d’impression. Autorisez les fenêtres contextuelles puis réessayez."); return; }
    w.document.open();
    w.document.write(printableHtml());
    w.document.close();
    w.addEventListener("load", () => { w.focus(); w.print(); }, { once: true });
  };
  const download = async () => {
    setToolsOpen(false);
    if (!doc) return;
    if (pdf && sourceUrl) {
      try {
        const response = await fetch(sourceUrl);
        if (!response.ok) throw new Error("Téléchargement PDF impossible");
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = doc.title.toLowerCase().endsWith(".pdf") ? doc.title : doc.title + ".pdf";
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      } catch {
        window.open(sourceUrl, "_blank");
      }
      return;
    }
    const blob = new Blob([printableHtml()], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const base = doc.title.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, "_") || "document";
    const a = document.createElement("a");
    a.href = url; a.download = base + ".html";
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };
  const share = async () => {
    if (!doc) return;
    const title = doc.title || "Document BERSA";
    try {
      if (pdf && sourceUrl) {
        const response = await fetch(sourceUrl);
        if (!response.ok) throw new Error("Lecture du PDF impossible");
        const file = new File([await response.blob()], title.toLowerCase().endsWith(".pdf") ? title : title + ".pdf", { type: "application/pdf" });
        if (navigator.share && navigator.canShare?.({ files: [file] })) await navigator.share({ title, files: [file] });
        else if (navigator.share) await navigator.share({ title, text: "Document PDF : " + title, url: sourceUrl });
        else if (navigator.clipboard) await navigator.clipboard.writeText(sourceUrl);
        return;
      }
      const base = title.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, "_") || "document";
      const file = new File([printableHtml()], base + ".html", { type: "text/html" });
      if (navigator.share && navigator.canShare?.({ files: [file] })) await navigator.share({ title, files: [file] });
      else if (navigator.share) await navigator.share({ title, text: "Copie HTML du document : " + title, url: window.location.href });
      else if (navigator.clipboard) await navigator.clipboard.writeText(window.location.href);
    } catch (cause) {
      if (cause instanceof Error && cause.name !== "AbortError") setError("Le partage a échoué. Réessayez ou utilisez Télécharger une copie.");
    }
  };
  const speak = () => {
    if (!doc || !("speechSynthesis" in window)) return;
    if (window.speechSynthesis.speaking) { window.speechSynthesis.cancel(); return; }
    const parsed = new DOMParser().parseFromString(doc.content, "text/html");
    const text = (parsed.body.textContent || "").replace(/\s+/g, " ").trim();
    if (!text) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "fr-FR";
    window.speechSynthesis.speak(utterance);
  };
  const searchableText = useMemo(() => {
    if (!doc) return "";
    return new DOMParser().parseFromString(doc.content, "text/html").body.textContent || "";
  }, [doc?.content]);
  const searchCount = query.trim()
    ? (searchableText.toLocaleLowerCase().split(query.trim().toLocaleLowerCase()).length - 1)
    : 0;

  if (error) return <AppShell><div className="mx-auto max-w-3xl px-4 py-10 text-center"><p className="text-sm text-destructive">{error}</p><Button className="mt-4" onClick={() => { if (localFile) takeDocumentFile(); navigate({ to: localFile ? "/redaction" : "/documents" }); }}>Retour</Button></div></AppShell>;
  if (!doc) return <AppShell minimal><div className="flex min-h-[60dvh] items-center justify-center text-sm text-muted-foreground">Ouverture du document…</div></AppShell>;

  return (
    <AppShell minimal>
      <div className="fixed inset-0 z-30 flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden bg-[#e9edf2] text-slate-900">
        <header className="relative z-30 flex h-[58px] shrink-0 items-center gap-1 border-b border-slate-200 bg-white px-2 shadow-sm">
          <Button variant="ghost" size="icon" aria-label="Retour" className="h-10 w-9 shrink-0" onClick={() => { if (localFile) takeDocumentFile(); navigate({ to: localFile ? "/redaction" : "/documents" }); }}><ArrowLeft className="h-5 w-5" /></Button>
          <div className="min-w-0 flex-1 px-1">
            <p className="truncate text-[12px] font-semibold">{doc.title}</p>
            <p className="text-[10px] text-slate-500">Lecteur {documentFormatLabel(format)} · {doc.word_count.toLocaleString("fr-FR")} mots</p>
          </div>
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label="Lire à voix haute" title="Lire à voix haute" onClick={speak}><AudioLines className="h-5 w-5" /></Button>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center text-emerald-600" title="Document chargé"><CloudCheck className="h-6 w-6" /></span>
          <Button variant="outline" size="sm" className="h-8 min-w-[42px] shrink-0 px-1.5 text-xs tabular-nums" title="Réduire ou agrandir le document" onClick={() => setZoom(value => value >= 1.5 ? 0.75 : value + 0.25)}>{Math.round(zoom * 100)}</Button>
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label="Partager" onClick={() => void share()}><Share2 className="h-5 w-5" /></Button>
          <div className="relative">
            <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label="Menu du lecteur" onClick={() => setToolsOpen(value => !value)}><Menu className="h-6 w-6" /></Button>
            {toolsOpen && <div className="absolute right-0 top-10 z-50 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
              <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs hover:bg-slate-100" onClick={print}><Printer className="h-4 w-4" /> Imprimer / enregistrer en PDF</button>
              <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs hover:bg-slate-100" onClick={() => void download()}><Download className="h-4 w-4" /> Télécharger une copie</button>
              <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs hover:bg-slate-100" onClick={() => { setZoom(1); setToolsOpen(false); }}><Maximize2 className="h-4 w-4" /> Ajuster à l’écran</button>
            </div>}
          </div>
        </header>

        {searchOpen && <div className="z-20 flex shrink-0 items-center gap-2 border-b bg-white px-3 py-2">
          <Search className="h-4 w-4 text-slate-500" />
          <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Rechercher dans le document" className="min-w-0 flex-1 bg-transparent text-sm outline-none" autoFocus />
          <span className="text-[10px] text-slate-500">{searchCount} résultat(s)</span>
          <button aria-label="Fermer la recherche" onClick={() => { setSearchOpen(false); setQuery(""); }}><X className="h-4 w-4" /></button>
        </div>}

        <main className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain" onClick={() => toolsOpen && setToolsOpen(false)}>
          {pdf
            ? <PdfReaderPages url={sourceUrl} zoom={zoom} query={searchOpen ? query : ""} onPageCount={setPageCount} onPageChange={onPageChange} />
            : <div className="mx-auto min-h-full w-full max-w-[900px] py-3">
                {format === "image" && !/<img\b/i.test(html)
                  ? <div className="m-4 flex min-h-64 flex-col items-center justify-center gap-2 bg-white p-8 text-center text-slate-500"><FileText className="h-10 w-10" /><p className="text-sm">Aucune image originale n’est intégrée à ce document.</p></div>
                  : <DocumentReaderPaper content={doc.content} title={doc.title} zoom={zoom} query={searchOpen ? query : ""} layout={doc.layout} onPageCount={setPageCount} onPageChange={onPageChange} />}
              </div>}
        </main>

        <div className="pointer-events-none absolute bottom-[86px] left-4 z-20">
          <div className="pointer-events-auto flex h-12 items-center gap-3 rounded-full border border-slate-100 bg-white/95 px-4 shadow-lg backdrop-blur">
            <span className="text-sm tabular-nums underline decoration-slate-400 underline-offset-4">{page} / {pageCount}</span>
            <span className="h-6 w-px bg-slate-200" />
            <button className="text-blue-600" title="Ajuster à la largeur" aria-label="Ajuster à la largeur" onClick={() => setZoom(1)}><Grid2X2 className="h-5 w-5" /></button>
          </div>
        </div>

        <nav className="relative z-30 grid h-[86px] shrink-0 grid-cols-5 items-center gap-1 rounded-t-[28px] border-t border-slate-100 bg-white px-2 pb-[max(8px,env(safe-area-inset-bottom))] pt-2 shadow-[0_-5px_24px_rgba(15,23,42,.08)]">
          <button className="flex min-w-0 flex-col items-center justify-center gap-1 text-center text-[10px] leading-tight" onClick={() => { if (localFile) queueDocumentFile(localFile); else { try { sessionStorage.setItem("bersa-document-id", id); } catch {} } navigate({ to: "/redaction" }); }}>
            <Pencil className="h-6 w-6" /><span>Autoriser la<br />modification</span>
          </button>
          <button className="flex min-w-0 flex-col items-center justify-center gap-1 text-center text-[10px] leading-tight" onClick={() => setZoom(1)}>
            <Maximize2 className="h-6 w-6" /><span>Ajuster à<br />l’écran</span>
          </button>
          <button className="flex min-w-0 flex-col items-center justify-center gap-1 text-center text-[10px] leading-tight" onClick={() => setSearchOpen(value => !value)}>
            <Search className="h-6 w-6" /><span>Rechercher<br />dans le texte</span>
          </button>
          <button className="flex min-w-0 flex-col items-center justify-center gap-1 text-center text-[10px] leading-tight" onClick={() => setToolsOpen(value => !value)}>
            <Grid2X2 className="h-6 w-6" /><span>Outils</span>
          </button>
          <button className="flex min-w-0 flex-col items-center justify-center gap-1 text-center text-[10px] leading-tight" onClick={() => { if (localFile) queueDocumentFile(localFile); else { try { sessionStorage.setItem("bersa-document-id", id); } catch {} } navigate({ to: "/redaction" }); }}>
            <Monitor className="h-6 w-6" /><span>Modifier sur<br />PC</span>
          </button>
        </nav>
      </div>
    </AppShell>
  );
}
