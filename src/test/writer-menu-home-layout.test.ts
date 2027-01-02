import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const dock = readFileSync("src/components/WriterMobileCommandDock.tsx", "utf8");
const ribbon = readFileSync("src/components/EditorRibbon.tsx", "utf8");
const styles = readFileSync("src/styles.css", "utf8");

describe("BERSA Writer — Menu Afficher", () => {
  it("affiche les onglets du Menu par leurs seuls noms, sans icônes", () => {
    expect(dock).toContain('menuTabOptions.map(([label, groupKey], index) => (');
    expect(dock).not.toContain('<TabIcon className="h-4 w-4 shrink-0" aria-hidden="true" />');
    expect(dock).toContain('["Affichage", "Afficher", Eye]');
    expect(styles).toContain(".writer-mobile-menu-shortcuts button { display: inline-flex; align-items: center; justify-content: center; gap: 5px;");
    expect(styles).toContain("min-height: 36px");
  });

  it("relie l’onglet Affichage au panneau Afficher et à ses commandes", () => {
    expect(dock).toContain('setMenuGroup(groupKey)');
    expect(dock).toContain('ribbon(menuGroup, true, null, true)');
    expect(ribbon).toContain('{activeMenu === "Afficher" && (');
    for (const command of ["Rechercher et remplacer", "Mode nuit", "Protection des yeux", "Page d’impression", "Plusieurs pages", "Lecture mobile", "Progression", "Arrière-plan", "Volet de navigation", "Atteindre un signet", "Atteindre une page", "Réduire", "Agrandir", "100 %", "Ajuster à la page", "Ajuster à la largeur", "Marges", "Taille du papier", "Orientation", "Règle", "Numéros de ligne à l’export DOCX", "Marques de mise en forme", "Commentaires", "Marques de révision", "Plein écran"]) {
      expect(ribbon).toContain(command);
    }
  });

  it("relie les réglages d’affichage à l’espace de travail réel", () => {
    const homeEditor = readFileSync("src/components/HomeEditor.tsx", "utf8");
    expect(homeEditor).toContain('view-${settings.viewMode}');
    expect(homeEditor).toContain('writer-night');
    expect(homeEditor).toContain('writer-eye-care');
    expect(homeEditor).toContain('settings.ruler &&');
    expect(homeEditor).toContain('settings.pageColor');
  });
});

describe("BERSA Writer — Menu Accueil", () => {
  it("relie les styles mobiles à la vraie classe rendue par le panneau Accueil", () => {
    expect(dock).toContain('className="writer-menu-home-sections writer-menu-ribbon-sections"');
    expect(styles).toContain('.writer-dock-open-panel[data-open-panel="menu"] .writer-menu-home-sections .writer-home-ribbon-approved');
    expect(styles).not.toContain(".writer-menu-home-surface");
  });

  it("conserve les cinq rubriques validées dans leur ordre", () => {
    const start = ribbon.indexOf('{activeMenu === "Accueil" && <div className="writer-home-ribbon writer-home-ribbon-approved">');
    const end = ribbon.indexOf('{activeMenu === "Paragraphe"', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const home = ribbon.slice(start, end);
    const labels = ["Format de police", "Surlignage", "Paragraphe", "Numérotation", "Colonne"];
    const positions = labels.map(label => home.indexOf(`group("${label}"`));
    expect(positions.every(position => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it("garde le contenu complet défilant dans la fenêtre Menu sans agrandir celle-ci", () => {
    const menuContent = styles.slice(styles.lastIndexOf("/* Accueil du Menu : la hauteur doit provenir uniquement des commandes."));
    expect(menuContent).toContain('#writer-menu-content');
    expect(menuContent).toContain("overflow-y: auto !important");
    expect(menuContent).toContain("min-height: 0 !important");
    expect(menuContent).toContain(".writer-home-ribbon-approved > .writer-home-single-surface > .writer-tool-group");
  });

  it("supprime le grand vide entre Styles de titres et Surlignage sur mobile", () => {
    const compact = styles.slice(styles.lastIndexOf("/* Accueil — suppression de l'espace excessif"));
    expect(compact).toContain(".writer-home-ribbon-approved > .writer-home-single-surface > .writer-tool-group:first-child");
    expect(compact).toContain(".writer-home-heading-gallery");
    expect(compact).toContain(".writer-home-ribbon-approved > .writer-home-single-surface > .writer-tool-group:nth-child(2)");
    expect(compact).toContain("padding-bottom: 1px !important");
    expect(compact).toContain("padding-top: 1px !important");
  });

  it("ne réserve aucune hauteur aux rubriques et zones réellement vides sur mobile", () => {
    const compact = styles.slice(styles.lastIndexOf("/* BERSA Writer — Menu > Accueil : aucune rubrique"));
    expect(compact).toContain(".writer-tool-group:empty");
    expect(compact).toContain(".writer-tool-group:has(> .writer-tool-surface:empty)");
    expect(compact).toContain(".writer-home-command-grid:empty");
    expect(compact).toContain("height: 0 !important");
    expect(compact).toContain("padding-bottom: 0 !important");
  });

  it("compacte réellement le premier groupe avant Surlignage sur mobile", () => {
    const terminal = styles.slice(styles.lastIndexOf("/* Correctif terminal — espace entre Format de police"));
    expect(terminal).toContain("> .writer-home-single-surface > .writer-tool-group:first-child");
    expect(terminal).toContain("grid-auto-rows: min-content !important");
    expect(terminal).toContain("flex: 0 0 auto !important");
    expect(terminal).toContain("gap: 0 !important");
  });

  it("compacte les commandes du Menu Accueil sans réduire les zones tactiles sous 44 px", () => {
    const compact = styles.slice(styles.lastIndexOf("/* BERSA Writer — compactage final des rangées Menu Accueil"));
    expect(compact).toContain(".writer-home-font-select");
    expect(compact).toContain("min-height: 44px !important");
    expect(compact).toContain("grid-auto-rows: minmax(44px, auto) !important");
    expect(compact).toContain("gap: 0 !important");
    expect(compact).toContain("margin: 0 0 2px !important");
  });


  it("regroupe les règles mobiles du Menu Accueil dans un seul bloc sans changer la cascade", () => {
    const consolidated = styles.slice(styles.lastIndexOf("/* BERSA Writer — Menu > Accueil : règles mobiles consolidées."));
    expect(consolidated.match(/@media screen and \(max-width: 768px\)/g)).toHaveLength(1);
    expect(consolidated).toContain("grid-auto-rows: minmax(44px, auto) !important");
    expect(consolidated).toContain("min-height: 44px !important");
    expect(styles).toContain("#writer-menu-content");
    expect(styles).toContain("overflow-y: auto !important");
  });


  it("supprime précisément l'espace entre Styles de titres et Surlignage sans réduire les cibles tactiles", () => {
    const terminal = styles.slice(styles.lastIndexOf("/* Jonction Styles de titres → Surlignage"));
    expect(terminal).toContain("> .writer-home-single-surface > .writer-tool-group:first-child");
    expect(terminal).toContain(".writer-home-heading-gallery");
    expect(terminal).toContain("> .writer-home-single-surface > .writer-tool-group:nth-child(2)");
    expect(terminal).toContain("padding-bottom: 0 !important");
    expect(terminal).toContain("padding-top: 0 !important");
    expect(styles).toContain("grid-auto-rows: minmax(44px, auto) !important");
    expect(styles).toContain("min-height: 44px !important");
  });



  it("regroupe les cinq rubriques dans un seul panneau blanc continu", () => {
    const start = ribbon.indexOf('{activeMenu === "Accueil" && <div className="writer-home-ribbon writer-home-ribbon-approved">');
    const end = ribbon.indexOf('{activeMenu === "Paragraphe"', start);
    const home = ribbon.slice(start, end);
    expect(home).toContain('<div className="writer-home-single-surface">');
    expect(home).toContain('group("Format de police"');
    expect(home).toContain('group("Surlignage"');
    expect(home).toContain('group("Paragraphe"');
    expect(home).toContain('group("Numérotation"');
    expect(home).toContain('group("Colonne"');
    const terminal = styles.slice(styles.lastIndexOf("/* Menu Accueil : un seul conteneur blanc continu"));
    expect(terminal).toContain("> .writer-home-single-surface");
    expect(terminal).toContain("background: #fff !important");
    expect(terminal).toContain("border: 1px solid #e2e8f0 !important");
    expect(terminal).toContain("border-radius: 10px !important");
    expect(terminal).toContain("> .writer-home-single-surface > .writer-tool-group");
    expect(terminal).toContain("background: transparent !important");
    expect(terminal).toContain("border-bottom: 1px solid #edf0f4 !important");
    expect(terminal).toContain("> .writer-home-single-surface > .writer-tool-group:first-child");
    expect(terminal).toContain("> .writer-home-single-surface > .writer-tool-group:nth-child(2)");
    expect(terminal).toContain("> .writer-home-single-surface > .writer-tool-group {");
    expect(terminal).toContain("> .writer-home-single-surface > .writer-tool-group > .writer-tool-surface");
    expect(terminal).toContain("display: contents !important");
    expect(terminal).toContain("grid-auto-rows: minmax(44px, auto) !important");
    expect(styles).not.toContain("toutes les rubriques partagent une vraie surface blanche uniforme");
    expect(styles).toContain("grid-auto-rows: minmax(44px, auto) !important");
    expect(styles).toContain("min-height: 44px !important");
  });
});


describe("BERSA Writer — Menu Fichier", () => {
  it("affiche la fenêtre Fichier dans le Menu mobile au lieu de laisser son contenu vide", () => {
    expect(dock).toContain('["Fichier", "Fichier", File]');
    expect(dock).toContain('menuTab === "Fichier" ? (');
    expect(dock).toContain('className="writer-menu-file-sections writer-menu-ribbon-sections writer-menu-standard-sections"');
    expect(dock).toContain('ribbon("Fichier", true, null, true)');
    expect(ribbon).toContain('{activeMenu === "Fichier" && (');
  });

  it("conserve les vraies actions d’import, d’export, d’impression et de versions", () => {
    const start = ribbon.indexOf('{activeMenu === "Fichier" && (');
    const end = ribbon.indexOf('{activeMenu === "Accueil"', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const panel = ribbon.slice(start, end);
    for (const token of [
      'onClick={() => objectInput.current?.click()}',
      'onClick={() => exportDocument?.("docx")}',
      'onClick={() => exportDocument?.("txt")}',
      'onClick={exportPdf}',
      'onClick={() => window.print()}',
      'onClick={saveVersion}',
      'onClick={openVersions}',
      'role="status"',
      '{cloudState && <p className="writer-file-status" role="status">{cloudState}</p>}',
    ]) expect(panel).toContain(token);
    for (const label of ["Ouvrir avec", "Importer", "Insérer dans le document", "Word (.docx)", "Texte (.txt)", "PDF", "Imprimer", "Enregistrer", "Historique"]) {
      expect(panel).toContain(label);
    }
  });

  it("dispose d’un style compact et adaptatif pour les petits écrans", () => {
    expect(styles).toContain(".writer-menu-window-surface .writer-file-tools");
    expect(styles).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(styles).toContain("@media (max-width: 380px)");
    expect(styles).toContain(".writer-file-tile");
  });
});


describe("BERSA Writer — correction finale Accueil et Fichier", () => {
  it("conserve une vraie zone de défilement verticale jusqu’au dernier groupe Accueil", () => {
    const terminal = styles.slice(styles.lastIndexOf("/* BERSA Writer — correction finale Accueil + équilibrage Fichier (mobile). */"));
    expect(terminal).toContain("#writer-menu-content");
    expect(terminal).toContain("flex: 1 1 0% !important");
    expect(terminal).toContain("min-height: 0 !important");
    expect(terminal).toContain("overflow-y: auto !important");
    expect(terminal).toContain("touch-action: pan-y !important");
    expect(terminal).toContain(".writer-home-ribbon-approved > .writer-home-single-surface > .writer-tool-group");
    expect(terminal).toContain("grid-auto-rows: minmax(44px, auto) !important");
  });

  it("retire les étirements qui recréent des espaces vides entre les groupes Fichier", () => {
    const terminal = styles.slice(styles.lastIndexOf("/* BERSA Writer — correction finale Accueil + équilibrage Fichier (mobile). */"));
    expect(terminal).toContain(".writer-file-tools");
    expect(terminal).toContain("align-items: start !important");
    expect(terminal).toContain("grid-auto-rows: min-content !important");
    expect(terminal).toContain(".writer-file-group");
    expect(terminal).toContain("align-self: start !important");
    expect(terminal).toContain(".writer-file-tile");
    expect(terminal).toContain("min-height: 56px !important");
  });
});


describe("BERSA Writer — flux mobile Menu verrouillé", () => {
  it("borne le panneau et réserve le défilement vertical au contenu sous les onglets", () => {
    const terminal = styles.slice(styles.lastIndexOf("/* BERSA Writer — verrouillage final du flux Menu mobile."));
    expect(terminal).toContain('height: min(58dvh, 520px) !important');
    expect(terminal).toContain('flex: 1 1 0% !important');
    expect(terminal).toContain('height: 0 !important');
    expect(terminal).toContain('flex: 0 0 38px !important');
    expect(terminal).toContain('#writer-menu-content');
    expect(terminal).toContain('overflow-y: auto !important');
    expect(terminal).toContain('overflow-x: hidden !important');
    expect(terminal).toContain('touch-action: pan-y !important');
  });

  it("garde Accueil et Fichier dans le flux naturel sans étirement vertical", () => {
    const terminal = styles.slice(styles.lastIndexOf("/* BERSA Writer — verrouillage final du flux Menu mobile."));
    expect(terminal).toContain('.writer-menu-home-sections');
    expect(terminal).toContain('.writer-menu-file-sections');
    expect(terminal).toContain('flex: 0 0 auto !important');
    expect(terminal).toContain('grid-auto-rows: min-content !important');
    expect(terminal).toContain('align-self: start !important');
  });
});

describe("BERSA Writer — unification des panneaux Insérer", () => {
  it("réutilise exactement le même panneau pour la barre inférieure et le Menu > Insertion", () => {
    expect(dock).toContain("const insertPanel = (");
    expect(dock).toContain('{panel === "insert" && insertPanel}');
    const menuStart = dock.indexOf('menuTab === "Insertion" ? (');
    const menuEnd = dock.indexOf('menuTab === "Mise en page" ? (', menuStart);
    expect(menuStart).toBeGreaterThanOrEqual(0);
    expect(menuEnd).toBeGreaterThan(menuStart);
    const menuInsertion = dock.slice(menuStart, menuEnd);
    expect(menuInsertion).toContain("{insertPanel}");
    expect(menuInsertion).not.toContain('ribbon("Insérer"');
    expect(menuInsertion).not.toContain('ribbon("Image"');
  });

  it("présente le sélecteur de grille WPS pour créer un vrai tableau à la dimension choisie", () => {
    expect(dock).toContain('aria-label="Insérer un tableau"');
    expect(dock).toContain('Array.from({ length: 80 }');
    expect(dock).toContain('grid grid-cols-8 gap-1');
    expect(dock).toContain('insertTable({ rows, cols, withHeaderRow: true })');
    expect(dock).toContain('aria-label={`Insérer un tableau de ${rowIndex + 1} lignes et ${colIndex + 1} colonnes`}');
    expect(dock).not.toContain("Choisir un modèle de tableau");
    expect(dock).not.toContain("Professionnel bleu");
    expect(dock).not.toContain("Élégant vert");
  });

  it("conserve les catégories, sous-catégories et panneaux fonctionnels dans le composant partagé", () => {
    const start = dock.indexOf("const insertPanel = (");
    const end = dock.indexOf("  return createPortal(", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const shared = dock.slice(start, end);
    for (const label of [
      "Pages", "Tableaux", "Formes", "Illustration", "Notes de bas de page",
      "En-tête", "Pied de page", "Textes", "Équation et symboles",
      "Commentaires", "Table des matières", "Objet à partir d’un fichier",
      "insertTableFromGrid", "Grille de sélection des dimensions du tableau", "runFootnoteSubcategory",
    ]) expect(shared).toContain(label);
    expect(shared).toContain('ribbon(subcategoryTab[insertCategory] || "Insérer", false, insertSubcategory, true)');
  });
});


describe("BERSA Writer — présentation stabilisée du Menu Accueil", () => {
  it("impose une surface unique et continue pour les cinq rubriques", () => {
    const terminal = styles.slice(styles.lastIndexOf("/* BERSA Writer — présentation stabilisée de Menu > Accueil."));
    expect(terminal).toContain(".writer-home-ribbon-approved > .writer-home-single-surface");
    expect(terminal).toContain("background: #fff !important");
    expect(terminal).toContain("border-radius: 10px !important");
    expect(terminal).toContain(".writer-home-single-surface > .writer-tool-group");
    expect(terminal).toContain("border-bottom: 1px solid #edf0f4 !important");
    expect(terminal).toContain(".writer-home-single-surface > .writer-tool-group:last-child");
  });

  it("aligne les commandes sur quatre colonnes et conserve des cibles tactiles de 44 px", () => {
    const terminal = styles.slice(styles.lastIndexOf("/* BERSA Writer — présentation stabilisée de Menu > Accueil."));
    expect(terminal).toContain("grid-template-columns: repeat(4, minmax(0, 1fr)) !important");
    expect(terminal).toContain("grid-auto-rows: minmax(44px, auto) !important");
    expect(terminal).toContain("min-height: 44px !important");
    expect(terminal).toContain("overflow-wrap: anywhere !important");
  });

  it("garde les groupes dans le flux naturel et le contenu du menu défilant", () => {
    const terminal = styles.slice(styles.lastIndexOf("/* BERSA Writer — présentation stabilisée de Menu > Accueil."));
    expect(terminal).toContain("flex: 0 0 auto !important");
    expect(terminal).toContain("height: auto !important");
    expect(terminal).toContain(".writer-home-heading-gallery");
    expect(styles).toContain("#writer-menu-content");
    expect(styles).toContain("overflow-y: auto !important");
  });
});

describe("BERSA Writer — insertion des formes", () => {
  it("ouvre le véritable canevas de dessin libre depuis Insérer > Formes", () => {
    expect(ribbon).toContain('if (initialSubcategory === "Dessin libre") {');
    expect(ribbon).toContain('setInkToolMode("manuscrit")');
    expect(ribbon).toContain('setInkDrawingOpen(true)');
    expect(ribbon).toContain('aria-label="Surface de dessin tactile"');
    expect(ribbon).toContain('type: "writerShape"');
    expect(ribbon).toContain('const shape = inkToolMode === "stylet" ? "Dessin au stylet" : inkToolMode === "crayon" ? "Dessin au crayon" : "Dessin manuscrit";');
    expect(ribbon).toContain('attrs: { shape, customPath, width: 320, height: 180, fill: "none", stroke, strokeWidth, shapeId }');
    const writingStart = ribbon.indexOf('{activeMenu === "Écrire" && (');
    const drawingDialog = ribbon.indexOf('{inkDrawingOpen && (');
    const displayStart = ribbon.indexOf('{/* 7. AFFICHER */}');
    expect(writingStart).toBeGreaterThanOrEqual(0);
    expect(drawingDialog).toBeGreaterThan(writingStart);
    expect(displayStart).toBeGreaterThan(drawingDialog);
    expect(ribbon.slice(writingStart, drawingDialog)).not.toContain('{inkDrawingOpen && (');
  });
});
