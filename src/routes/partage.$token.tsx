import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Download, FileText, Loader2, Pencil, Printer, Save, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { sanitizeDocumentHtml } from "@/lib/document-import";
import { countWords } from "@/lib/docs";

export const Route = createFileRoute("/partage/$token")({
  head: () => ({ meta: [{ name: "referrer", content: "no-referrer" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: SharedWriterDocument,
});

type SharedDocument = { title: string; content: string; category: string; updatedAt: string; wordCount: number; permission: "read" | "edit" };

function SharedWriterDocument() {
  const { token } = Route.useParams();
  const contentRef = useRef<HTMLDivElement>(null);
  const [documentData, setDocumentData] = useState<SharedDocument | null>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/writer-share?token=" + encodeURIComponent(token), { cache: "no-store", headers: { "accept": "application/json" } })
      .then(async response => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Lien de partage indisponible.");
        if (!active) return;
        const safe = { ...payload, content: sanitizeDocumentHtml(String(payload.content || "")) } as SharedDocument;
        setDocumentData(safe);
        setTitle(safe.title);
        if (contentRef.current) contentRef.current.innerHTML = safe.content;
      })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "Impossible d’ouvrir ce document."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  async function saveDocument() {
    if (!documentData || documentData.permission !== "edit" || !contentRef.current) return;
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      const content = sanitizeDocumentHtml(contentRef.current.innerHTML);
      const response = await fetch("/api/writer-share?token=" + encodeURIComponent(token), {
        method: "PUT",
        headers: { "content-type": "application/json", "accept": "application/json" },
        body: JSON.stringify({ title, content, baseUpdatedAt: documentData.updatedAt }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "La sauvegarde a échoué.");
      setSaved(true);
      setDocumentData(current => current ? { ...current, title, content, wordCount: payload.wordCount, updatedAt: payload.updatedAt } : current);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "La sauvegarde a échoué.");
    } finally { setSaving(false); }
  }

  function downloadCopy() {
    if (!documentData) return;
    const safeTitle = (title.trim() || "Document BERSA").replace(/[<>&"]/g, "");
    const safeName = (title.trim() || "Document_BERSA").replace(/[\\/:*?"<>|]/g, "_").slice(0, 160) || "Document_BERSA";
    const content = sanitizeDocumentHtml(contentRef.current?.innerHTML || documentData.content);
    const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title><style>body{max-width:850px;margin:32px auto;padding:0 24px;color:#111827;font:16px/1.65 Arial,sans-serif}img{max-width:100%;height:auto}table{max-width:100%;border-collapse:collapse}td,th{border:1px solid #cbd5e1;padding:6px}h1,h2,h3{line-height:1.25}blockquote{margin-inline:0;padding-left:16px;border-left:3px solid #94a3b8}@media print{@page{size:A4;margin:18mm}body{max-width:none;margin:0;padding:0;font-size:11pt}tr,img{break-inside:avoid}}</style></head><body><h1>${safeTitle}</h1>${content}</body></html>`;
    const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = safeName + ".html";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (loading) return <main className="flex min-h-[100dvh] items-center justify-center bg-slate-100 p-4 text-sm text-slate-600"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Ouverture du document partagé…</main>;
  if (error && !documentData) return <main className="flex min-h-[100dvh] items-center justify-center bg-slate-100 p-4"><div className="w-full max-w-md rounded-xl border bg-white p-6 text-center shadow-sm"><ShieldCheck className="mx-auto mb-3 h-9 w-9 text-slate-400" /><h1 className="text-lg font-semibold text-slate-900">Lien indisponible</h1><p className="mt-2 text-sm text-slate-600">{error}</p><a href="/" className="mt-4 inline-flex text-sm font-medium text-blue-700">Retour à BERSA</a></div></main>;
  if (!documentData) return null;

  const canEdit = documentData.permission === "edit";
  return (
    <main className="shared-writer-document min-h-[100dvh] bg-slate-100 pb-24 text-slate-900">
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 18mm; }
          html, body { background: #fff !important; }
          body * { visibility: hidden !important; }
          .shared-writer-document, .shared-writer-document * { visibility: visible !important; }
          .shared-writer-header, .shared-writer-share-hint, .shared-writer-metadata, .shared-writer-error { display: none !important; }
          .shared-writer-document { min-height: 0 !important; padding: 0 !important; background: #fff !important; }
          .shared-writer-content { width: auto !important; max-width: none !important; margin: 0 !important; padding: 0 !important; }
          .shared-writer-title { margin: 0 0 12mm !important; padding: 0 !important; border: 0 !important; color: #000 !important; font-size: 20pt !important; }
          .shared-writer-paper { min-height: 0 !important; padding: 0 !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; background: #fff !important; }
          .document-reader-content { min-height: 0 !important; color: #000 !important; overflow: visible !important; }
          .document-reader-content img { max-width: 100% !important; height: auto !important; break-inside: avoid; }
          .document-reader-content table { width: 100% !important; max-width: 100% !important; border-collapse: collapse !important; }
          .document-reader-content tr { break-inside: avoid; page-break-inside: avoid; }
        }
      `}</style>
      <header className="shared-writer-header sticky top-0 z-20 border-b bg-white/95 shadow-sm backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-2 px-3 py-2">
          <a href="/" aria-label="Retour à BERSA" className="rounded-md p-2 hover:bg-slate-100"><ArrowLeft className="h-4 w-4" /></a>
          <FileText className="h-5 w-5 shrink-0 text-blue-700" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">BERSA Writer · Document partagé</div>
            <div className="flex items-center gap-1 text-[11px] text-slate-500"><ShieldCheck className="h-3 w-3" />{canEdit ? "Accès : lecture et modification" : "Accès : lecture uniquement"}</div>
          </div>
          <Button type="button" size="icon" variant="ghost" aria-label="Télécharger une copie" onClick={downloadCopy}><Download className="h-4 w-4" /></Button>
          <Button type="button" size="icon" variant="ghost" aria-label="Imprimer" onClick={() => window.print()}><Printer className="h-4 w-4" /></Button>
          {canEdit && <Button type="button" size="sm" disabled={saving} onClick={() => void saveDocument()}>{saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : saved ? <Check className="mr-1 h-4 w-4" /> : <Save className="mr-1 h-4 w-4" />}{saving ? "Enregistrement…" : saved ? "Enregistré" : "Enregistrer"}</Button>}
        </div>
      </header>
      <section className="shared-writer-content mx-auto max-w-4xl px-3 py-5 sm:py-8">
        {canEdit && <div className="shared-writer-share-hint mb-3 flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900"><Pencil className="h-4 w-4 shrink-0" />Vous pouvez modifier ce document. Enregistrez vos changements pour les partager.</div>}
        <input aria-label="Titre du document" value={title} readOnly={!canEdit} onChange={event => setTitle(event.target.value)} className="shared-writer-title mb-3 w-full border-0 bg-transparent px-1 text-xl font-bold outline-none read-only:cursor-default focus:border-b focus:border-blue-500" />
        <article className="shared-writer-paper min-h-[70dvh] rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-10">
          <div
            ref={contentRef}
            className={"document-reader-content min-h-[60dvh] break-words text-[15px] leading-[1.75] text-slate-900 [&_img]:mx-auto [&_img]:h-auto [&_img]:max-w-full [&_svg]:mx-auto [&_svg]:block [&_svg]:h-auto [&_svg]:max-w-full [&_table]:w-full [&_table]:max-w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_th]:border [&_th]:border-slate-300 [&_th]:p-2 [&_h1]:my-4 [&_h1]:text-2xl [&_h1]:font-bold [&_h2]:my-3 [&_h2]:text-xl [&_h2]:font-bold [&_p]:my-2 " + (canEdit ? "outline-none focus-visible:ring-1 focus-visible:ring-blue-200" : "")}
            contentEditable={canEdit}
            suppressContentEditableWarning
            aria-label={canEdit ? "Contenu modifiable du document partagé" : "Contenu du document partagé"}
            dangerouslySetInnerHTML={{ __html: documentData.content }}
            onInput={() => setSaved(false)}
          />
        </article>
        <p className="shared-writer-metadata mt-3 text-center text-[11px] text-slate-500">{countWords(documentData.content.replace(/<[^>]*>/g, " "))} mots · Dernière mise à jour : {new Date(documentData.updatedAt).toLocaleString("fr-FR")}</p>
        {error && <p role="alert" className="shared-writer-error mt-3 text-center text-xs text-red-600">{error}</p>}
      </section>
    </main>
  );
}
