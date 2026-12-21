import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, Download, Pencil, Printer, FileText } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeDocumentHtml } from "@/lib/document-import";
import { getDocumentFormat, getDocumentType, documentFormatLabel, DocumentFormatIcon, DocumentTypeIcon } from "@/lib/document-format";
import { signedCommunity } from "@/lib/community";

export const Route = createFileRoute("/lecteur/$id")({ component: DocumentReader });

type ReaderDoc = { id: string; title: string; content: string; category: string; updated_at: string; word_count: number };

function DocumentReader() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const [doc, setDoc] = useState<ReaderDoc | null>(null);
  const [error, setError] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  useEffect(() => {
    let active = true;
    void supabase.from("user_docs").select("id,title,content,category,updated_at,word_count").eq("id", id).maybeSingle()
      .then(async ({ data, error: e }) => {
        if (!active) return;
        if (e || !data) { setError("Ce document est introuvable ou vous n’y avez pas accès."); return; }
        setDoc(data);
        const sourcePath = data.content.match(/data-bersa-source-path="([^"]+)"/)?.[1];
        if (sourcePath && /\.pdf$/i.test(data.title)) {
          try { const url = await signedCommunity(sourcePath); if (active) setSourceUrl(url); } catch { if (active) setSourceUrl(""); }
        }
      });
    return () => { active = false; };
  }, [id]);

  if (error) return <AppShell><div className="mx-auto max-w-3xl px-4 py-10 text-center"><p className="text-sm text-destructive">{error}</p><Button asChild className="mt-4"><Link to="/documents">Retour aux fichiers</Link></Button></div></AppShell>;
  if (!doc) return <AppShell><p className="px-4 py-8 text-sm text-muted-foreground">Ouverture du document…</p></AppShell>;

  const format = getDocumentFormat(doc.title, doc.category);
  const html = sanitizeDocumentHtml(doc.content || "");
  const print = () => {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${doc.title.replace(/[<>&"]/g, "")}</title><style>body{font-family:Arial,sans-serif;line-height:1.65;margin:24px}img{max-width:100%;height:auto}.page-break{break-after:page;page-break-after:always;border-top:0;margin:0}</style></head><body>${html}</body></html>`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 250);
  };
  const downloadText = () => {
    const blob = new Blob([doc.content], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `${doc.title.replace(/[^\p{L}\p{N}._ -]/gu, "_") || "document"}.html`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <AppShell>
      <div className="mx-auto min-h-[calc(100dvh-5rem)] w-full max-w-4xl min-w-0 overflow-x-hidden pb-28">
        <header className="sticky top-12 z-20 flex min-w-0 flex-wrap items-center gap-1.5 border-b bg-background/95 px-2 py-1.5 backdrop-blur sm:flex-nowrap sm:gap-2.5 sm:px-3 sm:py-2">
          <Button variant="ghost" size="icon" aria-label="Retour" onClick={() => navigate({ to: "/documents" })}><ArrowLeft className="h-5 w-5" /></Button>
          <DocumentTypeIcon type={getDocumentType(doc.category + " " + doc.title)} className="h-8 w-8 rounded-lg" /><DocumentFormatIcon format={format} className="h-9 w-9 rounded-lg" />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-bold">{doc.title}</h1>
            <p className="text-[10px] leading-tight text-muted-foreground">Lecteur {documentFormatLabel(format)} · {doc.word_count.toLocaleString("fr-FR")} mots</p>
          </div>
          <Button variant="ghost" size="icon" aria-label="Imprimer ou enregistrer en PDF" onClick={print}><Printer className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" aria-label="Télécharger une copie HTML" onClick={downloadText}><Download className="h-4 w-4" /></Button>
        </header>

        <main className="mx-auto mt-1 w-full min-w-0 max-w-[820px] overflow-x-hidden px-2 sm:mt-2 sm:px-3">
          <article className="min-h-[55vh] w-full min-w-0 overflow-x-auto overflow-y-hidden rounded-xl bg-white px-3 py-2 text-slate-900 shadow-sm sm:min-h-[65vh] sm:px-12 sm:py-10">
            {format === "pdf" && sourceUrl ? <iframe src={sourceUrl} title={"Lecteur PDF — " + doc.title} className="h-[68dvh] min-h-[360px] w-full max-w-full rounded-lg border-0 bg-slate-100 sm:h-[72vh] sm:min-h-[520px]" /> :
              format === "image" && !/<img\b/i.test(html) ? <div className="flex min-h-64 flex-col items-center justify-center gap-2 text-center text-slate-500"><FileText className="h-10 w-10" /><p className="text-sm">Aucune image originale n’est intégrée à ce document.</p></div> :
              <div className="document-reader-content min-w-0 break-words text-[15px] leading-[1.75] [&>*:first-child]:!mt-0 [&_h1:first-child]:!mt-0 [&_h2:first-child]:!mt-0 [&_img]:mx-auto [&_img]:h-auto [&_img]:max-w-full [&_table]:w-full [&_table]:max-w-full [&_table]:border-collapse [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:whitespace-pre-wrap [&_iframe]:max-w-full [&_video]:max-w-full [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_th]:border [&_th]:border-slate-300 [&_th]:p-2 [&_h1]:my-4 [&_h1]:text-2xl [&_h1]:font-bold [&_h2]:my-3 [&_h2]:text-xl [&_h2]:font-bold [&_p]:my-2 [&_.page-break]:my-8 [&_.page-break]:border-t [&_.page-break]:border-dashed [&_.page-break]:border-slate-300 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6" dangerouslySetInnerHTML={{ __html: html }} />}
          </article>
          <p className="mt-3 text-center text-[11px] text-muted-foreground">Dernière modification : {new Date(doc.updated_at).toLocaleString("fr-FR")}</p>
        </main>

        <div className="fixed inset-x-0 bottom-0 z-40 w-full border-t bg-background/95 px-2 py-2 pb-[max(10px,env(safe-area-inset-bottom))] backdrop-blur">
          <div className="mx-auto flex w-full max-w-4xl min-w-0 gap-2 sm:gap-3">
            <Button variant="outline" className="h-11 min-w-0 flex-1 px-2 text-xs sm:text-sm" onClick={() => navigate({ to: "/documents" })}><ArrowLeft className="mr-1 h-4 w-4 shrink-0 sm:mr-2" /><span className="truncate">Fermer</span></Button>
            <Button className="h-11 min-w-0 flex-[1.6] whitespace-normal px-2 text-[11px] leading-tight sm:text-sm" onClick={() => { try { sessionStorage.setItem("bersa-document-id", id); } catch {} navigate({ to: "/redaction" }); }}><Pencil className="mr-1 h-4 w-4 shrink-0 sm:mr-2" /><span className="line-clamp-2 text-center">Modifier avec BERSA Rédaction</span></Button>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
