import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, FileText, Pencil, LoaderCircle } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { DocumentReaderPaper } from "@/components/DocumentReaderPaper";
import { PdfReaderPages } from "@/components/PdfReaderPages";
import { importDocumentFile, queueDocumentFile, takeDocumentFile, sanitizeDocumentHtml } from "@/lib/document-import";

export const Route = createFileRoute("/lecteur-local")({
  head: () => ({ meta: [
    { title: "Ouvrir avec — BERSA Writer" },
    { name: "description", content: "Lecture locale du fichier avant sa modification dans BERSA Writer." },
    { name: "robots", content: "noindex, nofollow" },
  ] }),
  component: LocalDocumentReader,
});

function LocalDocumentReader() {
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [content, setContent] = useState("");
  const [pdfUrl, setPdfUrl] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const isPdf = Boolean(file?.name.toLowerCase().endsWith(".pdf"));
  const isImage = Boolean(file && /\.(png|jpe?g|jpe|gif|webp)$/i.test(file.name));
  const safeContent = useMemo(() => sanitizeDocumentHtml(content), [content]);

  useEffect(() => {
    let active = true;
    const incoming = takeDocumentFile();
    if (!incoming) {
      setError("Aucun fichier n’a été transmis au lecteur. Revenez dans Fichier et choisissez « Ouvrir avec ».");
      setLoading(false);
      return;
    }
    setFile(incoming);
    let objectUrl = "";
    void (async () => {
      try {
        if (/\.pdf$/i.test(incoming.name)) {
          objectUrl = URL.createObjectURL(incoming);
          if (active) setPdfUrl(objectUrl);
        } else {
          const result = await importDocumentFile(incoming);
          if (!result.html.trim()) throw new Error("Ce fichier ne contient aucun contenu lisible.");
          if (active) setContent(result.html);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Impossible de lire ce fichier.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, []);

  const edit = () => {
    if (!file) return;
    queueDocumentFile(file);
    navigate({ to: "/redaction" });
  };

  const formatLabel = isPdf ? "PDF" : isImage ? "Image" : (file?.name.split(".").pop() || "Document").toUpperCase();

  return (
    <AppShell minimal>
      <div className="fixed inset-0 z-30 flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden bg-[#e9edf2] text-slate-900">
        <header className="flex h-[58px] shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 shadow-sm">
          <Button variant="ghost" size="icon" aria-label="Retour à Writer" onClick={() => navigate({ to: "/redaction" })}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold">{file?.name || "Ouvrir avec"}</p>
            <p className="text-[10px] text-slate-500">Lecteur local · {formatLabel}</p>
          </div>
          <Button variant="outline" size="sm" className="h-8 px-2 text-xs" onClick={() => setZoom(value => value >= 1.5 ? 0.75 : value + 0.25)}>{Math.round(zoom * 100)}%</Button>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {loading ? (
            <div className="flex min-h-[60dvh] items-center justify-center gap-2 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />Lecture du fichier…</div>
          ) : error ? (
            <div className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
              <FileText className="h-10 w-10 text-slate-400" />
              <p className="text-sm text-slate-600">{error}</p>
            </div>
          ) : isPdf && pdfUrl ? (
            <PdfReaderPages url={pdfUrl} zoom={zoom} onPageCount={setPageCount} />
          ) : (
            <div className="mx-auto min-h-full w-full max-w-[900px] py-3">
              <DocumentReaderPaper content={safeContent} title={file?.name || "Document"} zoom={zoom} onPageCount={setPageCount} />
            </div>
          )}
        </main>

        <footer className="flex h-[76px] shrink-0 items-center justify-center border-t border-slate-200 bg-white px-4 pb-[max(8px,env(safe-area-inset-bottom))]">
          <Button className="h-11 w-full max-w-sm gap-2" disabled={!file || loading || Boolean(error)} onClick={edit}>
            <Pencil className="h-4 w-4" /> Modifier dans BERSA Writer
          </Button>
        </footer>
      </div>
    </AppShell>
  );
}
