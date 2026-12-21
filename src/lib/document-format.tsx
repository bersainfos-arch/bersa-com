import { FileText, FileImage, FileSpreadsheet, FileCode, FileArchive, Contact, Mail, Megaphone, CalendarDays, FileCheck, Scale, BriefcaseBusiness, GraduationCap, BookOpen, ClipboardList, type LucideIcon } from "lucide-react";

export type DocumentFormat = "pdf" | "word" | "image" | "spreadsheet" | "presentation" | "text" | "code" | "archive" | "cv" | "document";

const formats: Record<DocumentFormat, { label: string; color: string; Icon: LucideIcon }> = {
  pdf: { label: "PDF", color: "text-[#D92D20]", Icon: FileText },
  word: { label: "Word", color: "text-[#185ABD]", Icon: FileText },
  image: { label: "Image", color: "text-violet-600", Icon: FileImage },
  spreadsheet: { label: "Excel", color: "text-[#107C41]", Icon: FileSpreadsheet },
  presentation: { label: "PowerPoint", color: "text-[#D24726]", Icon: FileText },
  text: { label: "Texte", color: "text-slate-600", Icon: FileText },
  code: { label: "HTML", color: "text-cyan-700", Icon: FileCode },
  archive: { label: "Archive", color: "text-amber-700", Icon: FileArchive },
  cv: { label: "CV", color: "text-indigo-700", Icon: Contact },
  document: { label: "Document", color: "text-slate-600", Icon: FileText },
};

function FormatArtwork({ format }: { format: DocumentFormat }) {
  const brand = format === "word" ? "#185ABD" : format === "spreadsheet" ? "#107C41" : format === "presentation" ? "#D24726" : format === "pdf" ? "#D92D20" : "#64748b";
  if (format === "word" || format === "spreadsheet" || format === "presentation") {
    const letter = format === "word" ? "W" : format === "spreadsheet" ? "X" : "P";
    return <svg viewBox="0 0 40 40" width="40" height="40" focusable="false" aria-hidden="true" style={{ display: "block", width: 32, height: 32, flex: "none" }}>
      <path d="M10 3h18l8 8v25a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" fill="#fff" />
      <path d="M28 3v8h8" fill="#dbeafe" />
      <path d="M4 10a2 2 0 0 1 2-2h18v25H6a2 2 0 0 1-2-2Z" fill={brand} />
      <path d="M28 3v8h8" fill="none" stroke={brand} strokeWidth="1.5" />
      <text x="15" y="27" textAnchor="middle" fontSize="16" fontWeight="800" fill="#fff">{letter}</text>
      <path d="M27 17h5M27 22h5M27 27h5" stroke={brand} strokeWidth="1.6" strokeLinecap="round" opacity=".75" />
    </svg>;
  }
  if (format === "pdf") return <svg viewBox="0 0 40 40" width="40" height="40" focusable="false" aria-hidden="true" style={{ display: "block", width: 32, height: 32, flex: "none" }}>
    <path d="M9 2h16l8 8v27a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" fill="#fff" stroke="#fecaca" />
    <path d="M25 2v9h8" fill="#fee2e2" />
    <path d="M25 2v9h8" fill="none" stroke="#ef4444" />
    <rect x="4" y="19" width="32" height="13" rx="3" fill="#D92D20" />
    <text x="20" y="28.5" textAnchor="middle" fontSize="9" fontWeight="900" fill="#fff" letterSpacing=".5">PDF</text>
  </svg>;
  if (format === "image") return <svg viewBox="0 0 40 40" width="40" height="40" focusable="false" aria-hidden="true" style={{ display: "block", width: 32, height: 32, flex: "none" }}>
    <rect x="3" y="5" width="34" height="29" rx="4" fill="#7c3aed" />
    <circle cx="27" cy="13" r="3.5" fill="#fef3c7" />
    <path d="m5 29 10-11 6 6 4-4 10 10v2H5Z" fill="#ddd6fe" />
    <path d="M3 31h34" stroke="#fff" strokeWidth="1.5" opacity=".8" />
  </svg>;
  if (format === "text" || format === "cv" || format === "document") return <svg viewBox="0 0 40 40" width="40" height="40" focusable="false" aria-hidden="true" style={{ display: "block", width: 32, height: 32, flex: "none" }}>
    <path d="M9 3h16l8 8v26H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" fill="#fff" stroke="#94a3b8" strokeWidth="1.5" />
    <path d="M25 3v9h8" fill="#e2e8f0" />
    <path d="M13 18h15M13 23h15M13 28h11" stroke="#64748b" strokeWidth="2" strokeLinecap="round" />
  </svg>;
  if (format === "code") return <svg viewBox="0 0 40 40" width="40" height="40" focusable="false" aria-hidden="true" style={{ display: "block", width: 32, height: 32, flex: "none" }}>
    <rect x="3" y="5" width="34" height="30" rx="5" fill="#0e7490" />
    <path d="m15 14-6 6 6 6M25 14l6 6-6 6M23 12l-6 16" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
  if (format === "archive") return <svg viewBox="0 0 40 40" width="40" height="40" focusable="false" aria-hidden="true" style={{ display: "block", width: 32, height: 32, flex: "none" }}>
    <path d="M5 11h30v24H5z" fill="#d97706" />
    <path d="M3 6h34v8H3z" fill="#f59e0b" />
    <path d="M17 14h6v5h-6zM17 23h6v5h-6z" fill="#fff7ed" />
    <path d="M17 19h6v4h-6z" fill="#92400e" />
  </svg>;
  return <svg viewBox="0 0 40 40" width="40" height="40" focusable="false" aria-hidden="true" style={{ display: "block", width: 32, height: 32, flex: "none" }}><path d="M9 3h16l8 8v26H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" fill="#fff" stroke={brand} strokeWidth="1.5"/><path d="M25 3v9h8" fill="none" stroke={brand}/><path d="M13 20h15M13 26h12" stroke={brand} strokeWidth="2" strokeLinecap="round"/></svg>;
}

export function getDocumentFormat(title: string, category?: string | null, mimeType?: string | null): DocumentFormat {
  // Les noms importés peuvent contenir une URL, une query string ou des espaces finaux.
  const cleanTitle = ((title || "").trim().split(/[?#]/, 1)[0] ?? "").replace(/\\/g, "/");
  const ext = (cleanTitle.match(/\.([a-z0-9]{1,8})$/i)?.[1] ?? "").toLowerCase();
  const mime = ((mimeType || "").split(";", 1)[0] ?? "").trim().toLowerCase();
  if (mime === "application/pdf") return "pdf";
  if (mime.includes("wordprocessingml") || mime === "application/msword" || mime === "application/rtf") return "word";
  if (mime.startsWith("image/")) return "image";
  if (mime.includes("spreadsheet") || mime === "text/csv" || mime.includes("excel")) return "spreadsheet";
  if (mime.includes("presentation") || mime.includes("powerpoint")) return "presentation";
  if (mime.startsWith("text/plain") || mime === "text/markdown") return "text";
  if (mime.includes("html") || mime.includes("xml") || mime === "application/json") return "code";
  if (mime.includes("zip") || mime.includes("compressed") || mime.includes("rar")) return "archive";
  if (ext === "pdf") return "pdf";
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
  const safeFormat: DocumentFormat = format in formats ? format : "document";
  const { label, color } = formats[safeFormat];
  return <span
    data-file-format={safeFormat}
    title={`${label} · fichier ${safeFormat.toUpperCase()}`}
    aria-label={`Format du fichier : ${label}`}
    className={`document-format-icon ${className}`}
    style={{
      display: "inline-flex",
      width: 40,
      height: 40,
      minWidth: 40,
      minHeight: 40,
      flex: "0 0 40px",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: 0,
      overflow: "visible",
      boxSizing: "border-box",
      border: "1px solid rgba(15, 23, 42, 0.14)",
      borderRadius: 10,
      background: "#ffffff",
      padding: 2,
      boxShadow: "0 1px 3px rgba(15, 23, 42, 0.12)",
    }}
  >
    <span style={{ display: "flex", width: 30, height: 28, minWidth: 30, minHeight: 28, alignItems: "center", justifyContent: "center", flex: "none", visibility: "visible", opacity: 1 }}>
      <FormatArtwork format={safeFormat} />
    </span>
    <span className={color} style={{ display: "block", width: "100%", minHeight: 8, overflow: "visible", textAlign: "center", fontSize: 7, fontWeight: 900, lineHeight: "8px", letterSpacing: "-0.02em", whiteSpace: "nowrap", visibility: "visible", opacity: 1 }}>{label.toUpperCase()}</span>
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
