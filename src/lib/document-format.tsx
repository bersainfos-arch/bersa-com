import { FileText, FileType, FileImage, FileSpreadsheet, FileCode, FileArchive, Contact, Mail, Megaphone, CalendarDays, FileCheck, Scale, BriefcaseBusiness, GraduationCap, BookOpen, ClipboardList, type LucideIcon } from "lucide-react";

export type DocumentFormat = "pdf" | "word" | "image" | "spreadsheet" | "presentation" | "text" | "code" | "archive" | "cv" | "document";

const formats: Record<DocumentFormat, { label: string; color: string; Icon: LucideIcon; mark?: string; markColor?: string }> = {
  pdf: { label: "PDF", color: "bg-red-50 text-red-700", Icon: FileType, mark: "PDF", markColor: "bg-[#D93025] text-white" },
  word: { label: "Word", color: "bg-blue-50 text-blue-700", Icon: FileText, mark: "W", markColor: "bg-[#185ABD] text-white" },
  image: { label: "Image", color: "bg-violet-50 text-violet-700", Icon: FileImage },
  spreadsheet: { label: "Excel", color: "bg-emerald-50 text-emerald-700", Icon: FileSpreadsheet, mark: "X", markColor: "bg-[#107C41] text-white" },
  presentation: { label: "PowerPoint", color: "bg-orange-50 text-orange-700", Icon: FileText, mark: "P", markColor: "bg-[#D24726] text-white" },
  text: { label: "Texte", color: "bg-slate-100 text-slate-700", Icon: FileText },
  code: { label: "HTML", color: "bg-cyan-50 text-cyan-700", Icon: FileCode, mark: "</>", markColor: "bg-[#0E7490] text-white" },
  archive: { label: "Archive", color: "bg-amber-50 text-amber-700", Icon: FileArchive, mark: "ZIP", markColor: "bg-[#A16207] text-white" },
  cv: { label: "CV", color: "bg-indigo-50 text-indigo-700", Icon: FileText },
  document: { label: "Document", color: "bg-slate-100 text-slate-700", Icon: FileText },
};

export function getDocumentFormat(title: string, category?: string | null, mimeType?: string | null): DocumentFormat {
  // L'extension du nom original prévaut sur le MIME d'une prévisualisation HTML.
  const cleanTitle = ((title || "").trim().split(/[?#]/, 1)[0] ?? "").replace(/\\/g, "/");
  const ext = (cleanTitle.match(/\.([a-z0-9]{1,8})$/i)?.[1] ?? "").toLowerCase();
  const byExtension: Record<string, DocumentFormat> = {
    pdf: "pdf", doc: "word", docx: "word", docm: "word", dotx: "word", dotm: "word", odt: "word", rtf: "word",
    png: "image", jpg: "image", jpeg: "image", webp: "image", gif: "image", bmp: "image", svg: "image",
    xls: "spreadsheet", xlsx: "spreadsheet", csv: "spreadsheet", ods: "spreadsheet",
    ppt: "presentation", pptx: "presentation", odp: "presentation",
    txt: "text", md: "text", html: "code", htm: "code", xml: "code", json: "code",
    zip: "archive", rar: "archive", "7z": "archive",
  };
  if (byExtension[ext]) return byExtension[ext];

  const mime = ((mimeType || "").split(";", 1)[0] ?? "").trim().toLowerCase();
  if (mime === "application/pdf") return "pdf";
  if (mime.includes("wordprocessingml") || mime === "application/msword" || mime === "application/rtf") return "word";
  if (mime.startsWith("image/")) return "image";
  if (mime.includes("spreadsheet") || mime === "text/csv" || mime.includes("excel")) return "spreadsheet";
  if (mime.includes("presentation") || mime.includes("powerpoint")) return "presentation";
  if (mime.startsWith("text/plain") || mime === "text/markdown") return "text";
  if (mime.includes("html") || mime.includes("xml") || mime === "application/json") return "code";
  if (mime.includes("zip") || mime.includes("compressed") || mime.includes("rar")) return "archive";
  return "text";
}

// Les documents rédigés dans l'éditeur BERSA sont stockés en HTML, mais leur format bureautique est Word.
// Une extension explicite reste prioritaire : un vrai fichier .html garde son icône HTML.
export function getStoredDocumentFormat(title: string, content?: string | null): DocumentFormat {
  const explicit = getDocumentFormat(title);
  const cleanTitle = ((title || "").trim().split(/[?#]/, 1)[0] ?? "").replace(/\\/g, "/");
  const hasExtension = /\.[a-z0-9]{1,8}$/i.test(cleanTitle);
  if (hasExtension) return explicit;
  const body = (content || "").trim();
  const isEditorHtml = /<(?:!doctype\s+html|html|body|p|div|span|h[1-6]|table|ul|ol|section|article|blockquote)\b/i.test(body);
  return isEditorHtml ? "word" : explicit;
}

export function DocumentFormatIcon({ format, className = "" }: { format: DocumentFormat; className?: string }) {
  const safeFormat: DocumentFormat = format in formats ? format : "document";
  const { Icon, label, color, mark, markColor } = formats[safeFormat];
  return <span data-file-format={safeFormat} title={`${label} · fichier ${safeFormat.toUpperCase()}`} aria-label={`Fichier ${label}`} className={`inline-flex h-10 w-10 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl ${color} ${className}`}>
    {mark ? <span className={`grid h-[21px] min-w-[21px] place-items-center rounded-[5px] px-0.5 text-[11px] font-black leading-none tracking-tight ${markColor}`}>{mark}</span> : <Icon className="h-[19px] w-[19px]" strokeWidth={2.2} />}
    <span className="max-w-full truncate px-0.5 text-[6px] font-extrabold leading-none tracking-tight">{label.toUpperCase()}</span>
  </span>;
}

export function documentFormatLabel(format: DocumentFormat) { return formats[format].label; }


export type DocumentType = "cv" | "letter" | "poster" | "invitation" | "contract" | "legal" | "business" | "academic" | "book" | "administrative" | "generic";

const documentTypes: Record<DocumentType, { label: string; Icon: LucideIcon; color: string }> = {
  cv: { label: "CV", Icon: Contact, color: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
  letter: { label: "Lettre", Icon: Mail, color: "bg-sky-50 text-sky-700 ring-sky-200" },
  poster: { label: "Affiche", Icon: Megaphone, color: "bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200" },
  invitation: { label: "Invitation", Icon: CalendarDays, color: "bg-rose-50 text-rose-700 ring-rose-200" },
  contract: { label: "Contrat", Icon: FileCheck, color: "bg-amber-50 text-amber-800 ring-amber-200" },
  legal: { label: "Juridique", Icon: Scale, color: "bg-slate-100 text-slate-800 ring-slate-300" },
  business: { label: "Business", Icon: BriefcaseBusiness, color: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  academic: { label: "Académique", Icon: GraduationCap, color: "bg-blue-50 text-blue-700 ring-blue-200" },
  book: { label: "Livre", Icon: BookOpen, color: "bg-orange-50 text-orange-700 ring-orange-200" },
  administrative: { label: "Administratif", Icon: ClipboardList, color: "bg-cyan-50 text-cyan-800 ring-cyan-200" },
  generic: { label: "Général", Icon: FileText, color: "bg-slate-50 text-slate-700 ring-slate-200" },
};

export function getDocumentType(idOrLabel: string): DocumentType {
  const value = (idOrLabel || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[_-]+/g, " ");
  // Identifiants de catégories BERSA et libellés visibles sont tous reconnus.
  if (/(^|\b)(cv|curriculum|resume)(\b|$)/.test(value)) return "cv";
  if (/(^|\b)(administratif|administrative)(\b|$)/.test(value)) return "administrative";
  if (/(lettre|courrier|mail|letter)/.test(value)) return "letter";
  if (/(affiche|flyer|poster|publicite)/.test(value)) return "poster";
  if (/(invitation|faire part|evenement)/.test(value)) return "invitation";
  if (/(contrat|convention|accord)/.test(value)) return "contract";
  if (/(jurid|plainte|requete|acte|statut|legal)/.test(value)) return "legal";
  if (/(business|entreprise|affaire|commerce|plan d affaires)/.test(value)) return "business";
  if (/(memoire|these|rapport|recherche|academ|academic)/.test(value)) return "academic";
  if (/(livre|ouvrage|manuel|book)/.test(value)) return "book";
  return "generic";
}

export function DocumentTypeIcon({ type, className = "" }: { type: DocumentType; className?: string }) {
  const item = documentTypes[type];
  const Icon = item.Icon;
  return <span title={item.label} aria-label={item.label} className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${item.color} ${className}`}><Icon className="h-5 w-5" strokeWidth={2.1} /></span>;
}
