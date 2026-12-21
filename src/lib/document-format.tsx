import { FileText, FileType, FileImage, FileSpreadsheet, FileCode, FileArchive, type LucideIcon } from "lucide-react";

export type DocumentFormat = "pdf" | "word" | "image" | "spreadsheet" | "presentation" | "text" | "code" | "archive" | "cv" | "document";

const formats: Record<DocumentFormat, { label: string; color: string; Icon: LucideIcon }> = {
  pdf: { label: "PDF", color: "bg-red-50 text-red-700", Icon: FileType },
  word: { label: "Word", color: "bg-blue-50 text-blue-700", Icon: FileText },
  image: { label: "Image", color: "bg-violet-50 text-violet-700", Icon: FileImage },
  spreadsheet: { label: "Tableur", color: "bg-emerald-50 text-emerald-700", Icon: FileSpreadsheet },
  presentation: { label: "Présentation", color: "bg-orange-50 text-orange-700", Icon: FileText },
  text: { label: "Texte", color: "bg-slate-100 text-slate-700", Icon: FileText },
  code: { label: "HTML", color: "bg-cyan-50 text-cyan-700", Icon: FileCode },
  archive: { label: "Archive", color: "bg-amber-50 text-amber-700", Icon: FileArchive },
  cv: { label: "CV", color: "bg-indigo-50 text-indigo-700", Icon: FileText },
  document: { label: "Document", color: "bg-slate-100 text-slate-700", Icon: FileText },
};

export function getDocumentFormat(title: string, category?: string | null): DocumentFormat {
  const ext = (title.match(/\.([a-z0-9]{1,8})$/i)?.[1] ?? "").toLowerCase();
  if (["pdf"].includes(ext)) return "pdf";
  if (["doc", "docx", "odt", "rtf"].includes(ext)) return "word";
  if (["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg"].includes(ext)) return "image";
  if (["xls", "xlsx", "csv", "ods"].includes(ext)) return "spreadsheet";
  if (["ppt", "pptx", "odp"].includes(ext)) return "presentation";
  if (["txt", "md"].includes(ext)) return "text";
  if (["html", "htm", "xml", "json"].includes(ext)) return "code";
  if (["zip", "rar", "7z"].includes(ext)) return "archive";
  if (category?.toLowerCase().includes("cv") || /curriculum|\bcv\b/i.test(title)) return "cv";
  return "document";
}

export function DocumentFormatIcon({ format, className = "" }: { format: DocumentFormat; className?: string }) {
  const { Icon, label, color } = formats[format];
  return <span title={label} aria-label={label} className={`inline-flex h-10 w-10 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl ${color} ${className}`}><Icon className="h-[17px] w-[17px]" strokeWidth={2.2} /><span className="max-w-full truncate px-0.5 text-[6px] font-extrabold leading-none tracking-tight">{label.toUpperCase()}</span></span>;
}

export function documentFormatLabel(format: DocumentFormat) { return formats[format].label; }
