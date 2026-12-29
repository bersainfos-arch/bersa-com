import type { PageSettings } from "@/components/EditorRibbon";

/**
 * Réglages de départ des nouveaux documents BERSA Writer.
 * Alignés sur les choix usuels de Word : A4, portrait, marges normales,
 * Aptos 11 pt et interligne 1,15. Les numéros de page restent désactivés
 * tant que l'utilisateur ne les insère pas explicitement.
 */
export const DEFAULT_WRITER_PAGE_SETTINGS: PageSettings = {
  margin: "Normales", orientation: "Portrait", format: "A4", zoom: "100%", ruler: false,
  watermark: "", lineNumbers: false, viewMode: "page", headerText: "",
  footerText: "", pageNumbers: false, pageNumberPosition: "footer", pageNumberAlign: "center",
  pageNumberFormat: "arabic", headerDistance: "1.25cm", footerDistance: "1.25cm",
  headerAlign: "center", footerAlign: "center", lineSpacing: "1.15",
  fontFamily: "Aptos", fontSize: "11pt", spellcheck: true, spellcheckLanguage: "fr-FR",
  pageColor: "#ffffff", pageBorderColor: "#cbd5e1", pageBorder: false,
};
