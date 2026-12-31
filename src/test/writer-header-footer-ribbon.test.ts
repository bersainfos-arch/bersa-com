import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const ribbon = readFileSync("src/components/EditorRibbon.tsx", "utf8");

function panelBetween(start: string, end: string): string {
  const from = ribbon.indexOf(start);
  const to = ribbon.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Panneau introuvable : ${start}`);
  return ribbon.slice(from, to);
}

describe("rubriques autonomes En-tête et Pied de page", () => {
  const header = panelBetween('{activeMenu === "En-tête" && (', '{activeMenu === "Pied de page" && (');
  const footer = panelBetween('{activeMenu === "Pied de page" && (', '{activeMenu === "Références" && (');

  it("réserve les commandes de pied de page à leur propre rubrique", () => {
    expect(header).toContain("Texte de l’en-tête");
    expect(header).toContain("En-tête des pages paires");
    expect(header).not.toContain("Pied de page des pages paires");
    expect(header).not.toContain("Modèle · Copyright");
    expect(header).not.toContain("Supprimer le pied de page");
    expect(footer).toContain("Texte du pied de page");
    expect(footer).toContain("Pied de page des pages paires");
    expect(footer).toContain("Modèle · Copyright");
    expect(footer).toContain("Supprimer le pied de page");
  });


  it("relie les sous-catégories Afficher, Réviser et Écrire à leurs commandes propres", () => {
    expect(ribbon).toContain("const showSubcategory = (...labels: string[]) => !initialSubcategory || labels.includes(initialSubcategory);");
    expect(ribbon).toContain('{activeMenu === "Commentaire" && (');
    expect(ribbon).toContain("aria-label=\"Insertion d’un commentaire\"");
    for (const label of [
      "Recherche et remplacement", "Navigation", "Progression", "Arrière-plan",
      "Confort visuel", "Zoom", "Modes d’affichage", "Maquette et structure",
      "Traduction et langue", "Statistiques", "Lecture vocale", "Orthographe et grammaire",
      "Stylet", "Crayon", "Surligneur",
      "Gomme", "Couleurs et épaisseurs", "Dessin manuscrit", "Gestion des dessins",
    ]) {
      expect(ribbon).toContain(`showSubcategory("${label}")`);
    }
    expect(ribbon).toContain('{activeMenu === "Colonnes" && (');
    expect(ribbon).toContain('Panneau autonome Colonnes');
    expect(ribbon).toContain('Tracer au crayon sur la feuille');
    expect(ribbon).toContain('Effacer le trait ou dessin sélectionné');
    expect(ribbon).toContain('openInkDrawing("stylet")');
    expect(ribbon).toContain('openInkDrawing("crayon")');
    expect(ribbon).toContain('strokeDasharray={inkToolMode === "crayon" ? "2 1" : undefined}');
    expect(ribbon).toContain("const inkDrawingPoints = useRef<Array<Array<[number, number]>>>([]);");
    expect(ribbon).toContain("inkDrawingPointerId.current !== event.pointerId");
    expect(ribbon).toContain("if (inkDrawingPointerId.current !== null) return;");
    expect(ribbon).toContain("if (event.currentTarget.hasPointerCapture(event.pointerId)) {");
    expect(ribbon).toContain("event.currentTarget.releasePointerCapture(event.pointerId);");
    expect(ribbon).toContain("// Un geste interrompu ne doit pas laisser un trait partiel dans le dessin.");
    expect(ribbon).toContain("inkDrawingPoints.current.pop();");
    expect(ribbon).toContain("// Inclure la position finale, même si aucun dernier pointermove n’a été émis.");
    expect(ribbon).toContain("event.clientX - rect.left");
    expect(ribbon).toContain("event.clientY - rect.top");
    expect(ribbon).toContain("const closeInkDrawing = () => {");
    expect(ribbon).toContain("inkDrawingPointerId.current = null;");
    expect(ribbon).toContain("onClick={closeInkDrawing}>Fermer</button>");
    expect(ribbon).toContain("inkDrawingPoints.current.push([[x, y]])");
    expect(ribbon).toContain("inkDrawingPoints.current.map(segment => segment.map");
    expect(ribbon).toContain("inkDrawingPointerId.current = null");
    expect(ribbon).toContain("const writerShapeItems: Array<{ pos: number; shape: string; shapeId: string }> = [];");
    expect(ribbon).toContain("setNodeSelection(pos)");
    expect(ribbon).toContain('aria-label="Gestion des dessins du document"');
  });

  it("expose les commandes de navigation, modes, zoom et visibilité dans Afficher", () => {
    const viewStart = ribbon.indexOf('{activeMenu === "Afficher" && (');
    const viewEnd = ribbon.indexOf('{cropDialogOpen && (', viewStart);
    expect(viewStart).toBeGreaterThanOrEqual(0);
    expect(viewEnd).toBeGreaterThan(viewStart);
    const view = ribbon.slice(viewStart, viewEnd);
    for (const label of [
      "Recherche et remplacement", "Navigation", "Volet de navigation",
      "Plan du document", "Atteindre une page", "Modes d’affichage",
      "Page d’impression", "Plusieurs pages", "Lecture mobile",
      "Progression", "Arrière-plan", "Confort visuel",
      "Zoom", "Ajuster à la page", "Ajuster à la largeur",
      "Maquette et structure", "Règle", "Numéros de ligne",
      "Marques de mise en forme", "Plein écran",
      "Commentaires", "Marques de révision",
    ]) expect(view).toContain(label);
    expect(view).toContain('aria-label="Volet de navigation"');
    expect(view).toContain('fitPaper("width")');
    expect(view).toContain('viewMode: "multiple"');
    expect(view).toContain('showMarks: !s.showMarks');
    expect(view).toContain('showComments: s.showComments === false');
    expect(view).toContain('showRevisions: s.showRevisions === false');
  });

  it("ne duplique pas le réglage des pages paires et impaires dans un même panneau", () => {
    const toggle = "Pages paires et impaires différentes";
    expect(header.split(toggle)).toHaveLength(2);
    expect(footer.split(toggle)).toHaveLength(2);
  });
});


describe("panneau Menu > Révision modernisé", () => {
  const review = panelBetween('{activeMenu === "Révision" && (', '{activeMenu === "Écrire" && (');

  it("présente les commandes de commentaires et leur navigation avec des icônes Lucide", () => {
    for (const label of [
      "Commentaires", "Nouveau commentaire", "Commentaire précédent",
      "Commentaire suivant", "Afficher les commentaires", "Nom du réviseur",
      "Liste des commentaires", "Modifier le commentaire", "Supprimer le commentaire",
    ]) expect(review).toContain(label);
    for (const icon of ["MessageSquare", "ChevronLeft", "ChevronRight", "Signature", "PenLine", "Trash2"]) {
      expect(review).toContain(`<${icon} className=`);
    }
    expect(review).toContain("navigateReviewComment(-1)");
    expect(review).toContain("navigateReviewComment(1)");
    expect(review).toContain("updateComment(editor");
    expect(review).toContain("removeComment(editor");
  });

  it("expose le suivi, les affichages et les décisions individuelles ou globales", () => {
    for (const label of [
      "Suivi des modifications", "Activer le suivi", "Désactiver le suivi",
      "Afficher les révisions", "Masquer les révisions",
      "Afficher les marques de paragraphe", "Tout accepter", "Tout refuser",
      "Liste des modifications suivies", "Accepter la modification",
      "Refuser la modification", "Suppression suivie",
      "Accepter la suppression", "Refuser la suppression",
    ]) expect(review).toContain(label);
    for (const icon of ["CheckSquare", "Eye", "Pilcrow"]) {
      expect(review).toContain(`<${icon} className=`);
    }
    expect(review).toContain("acceptTrackedInsertion(editor");
    expect(review).toContain("rejectTrackedInsertion(editor");
    expect(ribbon).toContain("listTrackedDeletions(editor");
    expect(review).toContain("acceptTrackedDeletion(editor");
    expect(review).toContain("rejectTrackedDeletion(editor");
    expect(review).toContain("window.confirm");
    expect(review).toContain("Les suppressions de blocs ou de structures complètes restent hors suivi automatique.");
  });
});


describe("panneau Menu > Références", () => {
  const references = panelBetween('{activeMenu === "Références" && (', '{activeMenu === "Commentaire" && (');

  it("gère les notes de bas de page avec navigation, suppression et options", () => {
    for (const label of [
      "Notes de bas de page", "Insérer une note", "Note précédente", "Note suivante",
      "Liste des notes de bas de page", "Supprimer la note", "Numérotation",
      "Séparateur", "Aucune note",
    ]) expect(references).toContain(label);
    for (const icon of ["FileText", "Plus", "ArrowLeft", "ArrowRight", "Hash", "Trash2"]) {
      expect(references).toContain(`<${icon} className=`);
    }
    expect(ribbon).toContain("const footnotes = collectFootnotes(editor)");
    expect(ribbon).toContain("applyFootnoteOptions(editor");
    expect(ribbon).toContain("deleteFootnote(editor");
    expect(references).toContain("window.confirm");
  });

  it("permet de créer, atteindre et retirer un signet sans supprimer le texte", () => {
    for (const label of ["Signets", "Créer un signet", "Supprimer le signet sélectionné", "Atteindre"]) {
      expect(references).toContain(label);
    }
    expect(ribbon).toContain("setMark(\"bookmark\"");
    expect(ribbon).toContain("unsetMark(\"bookmark\")");
    expect(ribbon).toContain("setTextSelection(target).scrollIntoView()");
    expect(references).toContain("bookmarks.map(name");
  });
});


describe("BERSA Writer — Menu Mise en page", () => {
  it("organise les réglages en rubriques tactiles avec icônes Lucide et états actifs", () => {
    const layoutStart = ribbon.indexOf('{activeMenu === "Mise en page" && (');
    const layoutEnd = ribbon.indexOf('{activeMenu === "Textes" && (', layoutStart);
    expect(layoutStart).toBeGreaterThanOrEqual(0);
    expect(layoutEnd).toBeGreaterThan(layoutStart);
    const panel = ribbon.slice(layoutStart, layoutEnd);
    for (const label of ["Modèles et affichage", "Papier et orientation", "Marges et colonnes", "Apparence de la page", "Format du papier", "Espacement entre les colonnes", "Afficher un séparateur entre les colonnes", "Bordure de page", "Filigrane", "Couleur de bordure", "Couleur de page"]) expect(panel).toContain(label);
    expect(panel).toContain('aria-pressed={settings.orientation === "Portrait"}');
    expect(panel).toContain('aria-pressed={settings.orientation === "Paysage"}');
    expect(panel).toContain('aria-pressed={!!settings.pageBorder}');
    expect(panel).toContain('aria-label="Couleur de bordure"');
    expect(panel).toContain('aria-label="Couleur de page"');
    expect(panel).toContain('writer-menu-layout-panel');
    expect(panel).toContain('<Columns className="h-4 w-4" />');
    expect(panel).toContain('className="flex w-full max-w-full flex-wrap items-center gap-1 rounded-md border border-border p-1"');
    expect(panel).toContain("Array.from({ length: 12 }");
    expect(panel).toContain("Pagination et en-têtes");
    expect(panel).toContain('aria-label="Afficher les numéros de page"');
    expect(panel).toContain('aria-label="Position des numéros de page"');
    expect(panel).toContain('aria-label="Format des numéros de page"');
    expect(panel).toContain('aria-label="Alignement des numéros de page"');
    expect(panel).toContain('aria-label="Première page différente"');
    expect(panel).toContain('aria-label="Texte du filigrane"');
    expect(panel).toContain('aria-label="Effacer le filigrane"');
    expect(panel).not.toContain("window.prompt");
  });
  it("expose deux couleurs globales indépendantes pour le fond et le contour", () => {
    const ribbon = readFileSync("src/components/EditorRibbon.tsx", "utf8");
    const defaults = readFileSync("src/lib/writer-defaults.ts", "utf8");
    const paper = readFileSync("src/components/WriterPageSurface.tsx", "utf8");
    expect(ribbon).toContain('aria-label="Couleur de bordure"');
    expect(ribbon).toContain('aria-label="Couleur de page"');
    expect(defaults).toContain('pageColor: "#ffffff", pageBorderColor: "#cbd5e1"');
    expect(paper).toContain('writer-page-border-edge-top');
    expect(paper).toContain('borderTop: border.edges.top');
    expect(paper).toContain('resolveWriterPageSurfaceBorder(page.settings, documentSettings)');
    expect(paper).toContain('backgroundColor: page.pageColor');
  });

});
