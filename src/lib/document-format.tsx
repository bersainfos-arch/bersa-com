import { FileText, FileType, FileImage, FileSpreadsheet, FileCode, FileArchive, Presentation, Contact, Mail, Megaphone, CalendarDays, FileCheck, Scale, BriefcaseBusiness, GraduationCap, BookOpen, type LucideIcon } from "lucide-react";

export type DocumentFormat = "pdf" | "word" | "image" | "spreadsheet" | "presentation" | "text" | "code" | "archive" | "cv" | "document";

const formats: Record<DocumentFormat, { label: string; color: string; Icon: LucideIcon; mark?: string; markColor?: string }> = {
  pdf: { label: "PDF", color: "bg-red-50 text-red-700", Icon: FileType, mark: "PDF", markColor: "bg-[#D93025] text-white" },
  word: { label: "Word", color: "bg-blue-50 text-blue-700", Icon: FileText, mark: "W", markColor: "bg-[#185ABD] text-white" },
  image: { label: "Image", color: "bg-violet-50 text-violet-700", Icon: FileImage },
  spreadsheet: { label: "Excel", color: "bg-emerald-50 text-emerald-700", Icon: FileSpreadsheet, mark: "X", markColor: "bg-[#107C41] text-white" },
  presentation: { label: "PowerPoint", color: "bg-orange-50 text-orange-700", Icon: Presentation, mark: "P", markColor: "bg-[#D24726] text-white" },
  text: { label: "Texte", color: "bg-slate-100 text-slate-700", Icon: FileText },
  code: { label: "HTML", color: "bg-cyan-50 text-cyan-700", Icon: FileCode, mark: "</>", markColor: "bg-[#0E7490] text-white" },
  archive: { label: "Archive", color: "bg-amber-50 text-amber-700", Icon: FileArchive, mark: "ZIP", markColor: "bg-[#A16207] text-white" },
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
  const { Icon, label, color, mark, markColor } = formats[format];
  return <span title={`${label} · fichier ${format.toUpperCase()}`} aria-label={`Fichier ${label}`} className={`inline-flex h-10 w-10 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl ${color} ${className}`}>{mark ? <span className={`grid h-[23px] min-w-[23px] place-items-center rounded-md px-1 text-[10px] font-black leading-none tracking-tight ${markColor}`}>{mark}</span> : <Icon className="h-[23px] w-[23px]" strokeWidth={2.1} />}<span className="max-w-full truncate rounded-sm bg-white/75 px-1 text-[6px] font-black leading-[10px] tracking-tight">{label.toUpperCase()}</span></span>;
}

export function documentFormatLabel(format: DocumentFormat) { return formats[format].label; }


export type DocumentType = "cv" | "letter" | "poster" | "invitation" | "contract" | "legal" | "business" | "academic" | "book" | "generic";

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
  generic: { label: "Document", Icon: FileText, color: "bg-slate-50 text-slate-700 ring-slate-200" },
};

export function getDocumentType(idOrLabel: string): DocumentType {
  const value = idOrLabel.toLowerCase();
  if (/(^|\b)(cv|curriculum)(\b|$)/.test(value)) return "cv";
  if (/(lettre|courrier|administrat|mail)/.test(value)) return "letter";
  if (/(affiche|flyer|poster|publicit)/.test(value)) return "poster";
  if (/(invitation|faire-part|événement|evenement)/.test(value)) return "invitation";
  if (/(contrat|convention|accord)/.test(value)) return "contract";
  if (/(jurid|plainte|requête|requete|acte|statut)/.test(value)) return "legal";
  if (/(business|entreprise|affaire|commerce|plan d'affaires)/.test(value)) return "business";
  if (/(mémoire|memoire|thèse|these|rapport|recherche|académ)/.test(value)) return "academic";
  if (/(livre|ouvrage|manuel)/.test(value)) return "book";
  return "generic";
}

export function DocumentTypeIcon({ type, className = "" }: { type: DocumentType; className?: string }) {
  const item = documentTypes[type];
  const Icon = item.Icon;
  return <span title={item.label} aria-label={item.label} className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${item.color} ${className}`}><Icon className="h-5 w-5" strokeWidth={2.1} /></span>;
}
