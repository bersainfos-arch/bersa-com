import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import { WriterMobileCommandDock } from "@/components/WriterMobileCommandDock";
import { collectFootnotes, insertFootnote, applyFootnoteOptions } from "@/lib/footnotes";
import { toast } from "sonner";
import * as LucideIcons from "lucide-react";

vi.mock("@/components/EditorRibbon", () => ({
  EditorRibbon: ({ tab, initialSubcategory, hideTabs, menuPresentation }: { tab: string; initialSubcategory?: string | null; hideTabs?: boolean; menuPresentation?: boolean }) => <div data-testid="mock-ribbon" data-subcategory={initialSubcategory || ""} data-hide-tabs={String(!!hideTabs)} data-menu-presentation={String(!!menuPresentation)}>{tab}</div>,
}));
vi.mock("@/lib/writer-commands", () => ({
  changeIndent: vi.fn(() => true),
  findTextMatches: vi.fn(() => [{ from: 1, to: 4 }]),
  replaceAllText: vi.fn(() => 1),
}));
vi.mock("@/lib/writer-layout", () => ({
  setParagraphLayout: vi.fn(() => true),
}));
vi.mock("@/lib/footnotes", () => ({
  insertFootnote: vi.fn(),
  collectFootnotes: vi.fn(() => []),
  updateFootnote: vi.fn(),
  deleteFootnote: vi.fn(),
  applyFootnoteOptions: vi.fn(() => true),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

const chain = {
  focus: vi.fn(),
  undo: vi.fn(),
  redo: vi.fn(),
  setTextSelection: vi.fn(),
  scrollIntoView: vi.fn(),
  setTextAlign: vi.fn(),
  toggleBulletList: vi.fn(),
  toggleOrderedList: vi.fn(),
  insertContent: vi.fn(),
  insertContentAt: vi.fn(),
  insertTable: vi.fn(),
  setNodeSelection: vi.fn(),
  run: vi.fn(() => true),
};
for (const key of ["focus", "undo", "redo", "setTextSelection", "scrollIntoView", "setTextAlign", "toggleBulletList", "toggleOrderedList", "insertContent", "insertContentAt", "insertTable", "setNodeSelection"] as const) {
  chain[key].mockImplementation(() => chain);
}

function makeEditor() {
  return {
    chain: vi.fn(() => chain),
    setEditable: vi.fn(),
    isEditable: true,
    isActive: vi.fn(() => false),
    getText: vi.fn(() => "Bonjour monde\nDeuxième paragraphe"),
    getAttributes: vi.fn(() => ({})),
    state: {
      selection: { empty: true, from: 1, to: 1, $from: { depth: 0 } },
      doc: { textBetween: vi.fn(() => "Bonjour monde"), descendants: vi.fn() },
    },
    view: { dom: { dataset: { pages: "2" }, blur: vi.fn() } },
    isFocused: false,
    commands: { focus: vi.fn() },
  } as unknown as Editor;
}

const settings = {
  margin: "Normales", orientation: "Portrait", format: "A4", zoom: "100%",
  ruler: false, watermark: "", lineNumbers: false, viewMode: "page",
  headerText: "", footerText: "", lineSpacing: "1.15",
  fontFamily: "Aptos", fontSize: "11pt",
  spellcheck: true, spellcheckLanguage: "fr-FR",
} as const;

function renderDock(editor = makeEditor(), overrides: Record<string, unknown> = {}, closeInitialPanel = true) {
  const setSettings = vi.fn();
  const fitPaper = vi.fn();
  const rendered = render(
    <WriterMobileCommandDock
      documentKey="writer-test-document"
      editor={editor}
      settings={settings as any}
      setSettings={setSettings as any}
      fitPaper={fitPaper}
      attach={vi.fn()}
      correct={vi.fn()}
      translate={vi.fn()}
      exportPdf={vi.fn()}
      exportDocument={vi.fn()}
      saveVersion={vi.fn()}
      openVersions={vi.fn()}
      cloudState=""
      keyboardOffset={0}
      {...overrides}
    />,
  );
  return { editor, setSettings, fitPaper, container: rendered.container, unmount: rendered.unmount };
}

describe("barre mobile BERSA Writer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(collectFootnotes).mockReturnValue([]);
  });

  it("ouvre la barre Texte lorsqu’une commande Format la demande", async () => {
    renderDock(makeEditor(), { openTextPanelRequest: 1 });
    expect(await screen.findByRole("region", { name: "Panneau Texte" })).toBeInTheDocument();
  });

  it("ouvre directement Accueil au premier appui sur Menu", () => {
    renderDock(makeEditor());
    expect(screen.queryByRole("region", { name: "Panneau Menu" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    expect(screen.getByRole("region", { name: "Panneau Menu" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Accueil" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("region", { name: "Commandes Accueil" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Menu" })).toHaveAttribute("aria-expanded", "true");
  });

  it("garde sept commandes visibles et fixes/scrollables selon l’organisation convenue", () => {
    renderDock();
    const bar = screen.getByRole("group", { name: "Barres principales de Writer" });
    const lane = within(bar.querySelector(".writer-dock-scroll-lane") as HTMLElement);
    for (const label of ["Ajuster à l’écran", "Texte", "Paragraphe", "Image", "Scanner", "Améliorer"]) {
      expect(lane.getByRole("button", { name: label })).toBeInTheDocument();
    }
    const fixed = Array.from(bar.querySelectorAll(":scope > button.writer-dock-fixed"))
      .map((button) => button.querySelector("span")?.textContent);
    expect(fixed).toEqual(["Menu", "Insérer", "Clavier"]);
    expect(bar.querySelectorAll('button[aria-expanded]')).toHaveLength(9);
    expect(bar.querySelectorAll('button[aria-expanded="false"]')).toHaveLength(9);
  });

  it("monte la barre directement sous document.body pour échapper aux conteneurs transformés", () => {
    renderDock();
    const portal = document.body.querySelector(".writer-mobile-dock-portal");
    expect(portal).toBeInTheDocument();
    expect(portal?.parentElement).toBe(document.body);
    expect(portal?.querySelector(".writer-bottom-dock-bar")).toBeInTheDocument();
  });

  it("maintient la barre Insérer dans le dock fixe au-dessus du clavier", () => {
    renderDock();
    const dock = document.body.querySelector(".writer-bottom-dock") as HTMLElement;
    const bar = screen.getByRole("group", { name: "Barres principales de Writer" });
    const insert = within(bar).getByRole("button", { name: "Insérer" });
    expect(dock).toHaveStyle({ position: "fixed", bottom: "6px" });
    fireEvent.click(insert);
    expect(screen.getByRole("region", { name: "Panneau Insérer" })).toBeInTheDocument();
    expect(insert).toHaveAttribute("aria-expanded", "true");
    expect(dock).toContainElement(bar);
  });

  it("applique la même classe de dimension aux neuf icônes de la barre mobile", () => {
    renderDock();
    const bar = screen.getByRole("group", { name: "Barres principales de Writer" });
    const labels = ["Ajuster à l’écran", "Texte", "Paragraphe", "Image", "Scanner", "Améliorer", "Menu", "Insérer", "Clavier"];
    for (const label of labels) {
      const button = within(bar).getByRole("button", { name: label });
      const icon = button.querySelector("svg, img");
      expect(icon, `icône manquante pour ${label}`).toBeInTheDocument();
      expect(icon).toHaveClass("writer-dock-unified-icon");
    }
  });

  it("ajoute en dernière position la rubrique Objet à partir d’un fichier et ouvre l’outil d’insertion existant", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    const panel = screen.getByRole("region", { name: "Panneau Insérer" });
    const categoryButtons = within(panel).getAllByRole("button");
    expect(categoryButtons[categoryButtons.length - 1]).toHaveAccessibleName("Objet à partir d’un fichier");
    fireEvent.click(within(panel).getByRole("button", { name: "Objet à partir d’un fichier" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Textes");
  });

  it("affiche les onze fenêtres du Menu approuvé et retire l’ancienne navigation par sous-catégories", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const panel = screen.getByRole("region", { name: "Panneau Menu" });
    expect(panel).toHaveAttribute("data-open-panel", "menu");
    expect(panel.querySelector(":scope > .writer-dock-open-panel-header")).toBeInTheDocument();
    expect(panel.querySelector(":scope > .writer-dock-open-panel-body")).toBeInTheDocument();
    const tabs = within(panel).getAllByRole("tab");
    expect(tabs.map(tab => tab.textContent?.trim())).toEqual(["Accueil", "Fichier", "Insertion", "Affichage", "Révision", "Références", "Mise en page", "Écrire", "Outils", "Protection", "Aide"]);
    expect(tabs.every(tab => tab.querySelector("svg.lucide, img") === null)).toBe(true);
    expect(tabs[3]).toHaveAttribute("title", "Affichage");
    expect(tabs[3]).toHaveAttribute("aria-label", "Affichage");
    expect(tabs.every(tab => tab.getAttribute("aria-label") === tab.textContent?.trim())).toBe(true);
    expect(panel.querySelector(".writer-mobile-menu-shortcuts")).toBeInTheDocument();
    expect(panel.querySelector(".writer-mobile-menu-content")).toBeInTheDocument();
    expect(panel.querySelector(".writer-mobile-menu-content")).toHaveAttribute("aria-label", "Commandes Accueil");
    expect(panel.querySelector(".writer-mobile-menu-groups")).not.toBeInTheDocument();
    expect(within(panel).getByRole("region", { name: "Commandes Accueil" })).toBeInTheDocument();
    const ribbons = within(panel).getAllByTestId("mock-ribbon");
    expect(ribbons).toHaveLength(1);
    expect(ribbons[0]).toHaveTextContent("Accueil");
    expect(ribbons[0]).toHaveAttribute("data-hide-tabs", "true");
    expect(panel.querySelector(".writer-menu-home-sections")).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("tab", { name: "Insertion" }));
    const insertionContent = within(panel).getByRole("region", { name: "Commandes Insertion" });
    expect(insertionContent.querySelector(".writer-insert-panel")).toBeInTheDocument();
    expect(within(insertionContent).getByRole("group", { name: "Catégories d’insertion" })).toBeInTheDocument();
    expect(within(insertionContent).getByRole("button", { name: "Pages" })).toBeInTheDocument();
    expect(within(insertionContent).getByRole("button", { name: "Tableaux" })).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("tab", { name: "Affichage" }));
    expect(within(panel).getAllByTestId("mock-ribbon").map(item => item.textContent)).toEqual(["Afficher"]);
    fireEvent.click(within(panel).getByRole("tab", { name: "Révision" }));
    const reviewRibbons = within(panel).getAllByTestId("mock-ribbon");
    expect(reviewRibbons.map(item => item.textContent)).toEqual(["Révision", "Révision linguistique"]);
    expect(reviewRibbons.every(item => item.getAttribute("data-hide-tabs") === "true")).toBe(true);
    fireEvent.click(within(panel).getByRole("tab", { name: "Mise en page" }));
    expect(within(panel).getAllByTestId("mock-ribbon").map(item => item.textContent)).toEqual(["Mise en page", "Paragraphe"]);
    fireEvent.click(within(panel).getByRole("tab", { name: "Écrire" }));
    expect(within(panel).getAllByTestId("mock-ribbon").map(item => item.textContent)).toEqual(["Écrire"]);
  });

  it("permet de parcourir les onze fenêtres du Menu au clavier et relie correctement les onglets au contenu", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const panel = screen.getByRole("region", { name: "Panneau Menu" });
    const accueil = within(panel).getByRole("tab", { name: "Accueil" });
    const fichier = within(panel).getByRole("tab", { name: "Fichier" });
    const aide = within(panel).getByRole("tab", { name: "Aide" });
    const content = within(panel).getByRole("region", { name: "Commandes Accueil" });

    expect(accueil).toHaveAttribute("tabindex", "0");
    expect(fichier).toHaveAttribute("tabindex", "-1");
    expect(content).toHaveAttribute("id", "writer-menu-content");
    expect(content).toHaveAttribute("aria-describedby", accueil.id);
    expect(accueil).toHaveAttribute("aria-controls", content.id);

    accueil.focus();
    fireEvent.keyDown(accueil, { key: "ArrowRight" });
    expect(fichier).toHaveAttribute("aria-selected", "true");
    expect(fichier).toHaveAttribute("tabindex", "0");
    expect(document.activeElement).toBe(fichier);
    expect(within(panel).getByRole("region", { name: "Commandes Fichier" })).toHaveAttribute("aria-describedby", fichier.id);

    fireEvent.keyDown(fichier, { key: "ArrowLeft" });
    expect(accueil).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(accueil);

    fireEvent.keyDown(accueil, { key: "End" });
    expect(aide).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(aide);

    fireEvent.keyDown(aide, { key: "Home" });
    expect(accueil).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(accueil);
  });

  it("ouvre les fenêtres Outils, Protection et Aide dans le Menu horizontal", () => {
    const { editor } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const panel = screen.getByRole("region", { name: "Panneau Menu" });
    fireEvent.click(within(panel).getByRole("tab", { name: "Outils" }));
    expect(within(panel).getByRole("heading", { name: "Recherche et remplacement" })).toBeInTheDocument();
    expect(within(panel).getByRole("heading", { name: "Statistiques du document" })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Occurrence précédente" })).toBeDisabled();
    expect(within(panel).getByRole("button", { name: "Occurrence suivante" })).toBeDisabled();
    expect(within(panel).getByText("Mots")).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("tab", { name: "Protection" }));
    expect(within(panel).getByRole("heading", { name: "Limites de cette protection" })).toBeInTheDocument();
    expect(within(panel).getByTestId("writer-protection-state")).toHaveTextContent("Ouvert");
    fireEvent.click(within(panel).getByRole("button", { name: "Verrouiller l’édition" }));
    expect((editor as any).setEditable).toHaveBeenCalledWith(false);
    expect(within(panel).getByTestId("writer-protection-state")).toHaveTextContent("Verrouillé");
    expect(within(panel).getByRole("button", { name: "Autoriser l’édition" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(panel).getByRole("button", { name: "Autoriser l’édition" }));
    expect((editor as any).setEditable).toHaveBeenLastCalledWith(true);
    expect(within(panel).getByTestId("writer-protection-state")).toHaveTextContent("Ouvert");
    fireEvent.click(within(panel).getByRole("tab", { name: "Aide" }));
    expect(within(panel).getByRole("heading", { name: "Guide d’orientation BERSA Writer" })).toBeInTheDocument();
    expect(within(panel).getByText("Démarrer en 4 étapes")).toBeInTheDocument();
    expect(within(panel).getByRole("group", { name: "Accès direct aux rubriques du Menu" })).toBeInTheDocument();
    expect(within(panel).getByRole("group", { name: "Accès rapide aux barres de l’éditeur" })).toBeInTheDocument();
    expect(within(panel).getByText("Retrouver rapidement une fonction")).toBeInTheDocument();
    expect(within(panel).getByText("Gestes utiles sur téléphone")).toBeInTheDocument();
    expect(within(panel).getByText("Fichier et gestion du document")).toBeInTheDocument();
    expect(within(panel).getByText("Ajouter et organiser le contenu")).toBeInTheDocument();
    expect(within(panel).getByText("Images et numérisation")).toBeInTheDocument();
    expect(within(panel).getByText("Révision et références")).toBeInTheDocument();
    expect(within(panel).getByText("Outils et sécurité")).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Fichier" }));
    expect(within(panel).getByRole("region", { name: "Commandes Fichier" })).toBeInTheDocument();
  });

  it("recherche une fonction dans l’aide et filtre les fenêtres correspondantes", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const menu = screen.getByRole("region", { name: "Panneau Menu" });
    fireEvent.click(within(menu).getByRole("tab", { name: "Aide" }));

    const search = within(menu).getByRole("searchbox", { name: "Rechercher une fonction dans l’aide" });
    fireEvent.change(search, { target: { value: "tableau" } });
    const shortcuts = within(menu).getByRole("group", { name: "Accès direct aux rubriques du Menu" });
    expect(within(shortcuts).getByRole("button", { name: "Insertion" })).toBeInTheDocument();
    expect(within(shortcuts).queryByRole("button", { name: "Protection" })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "mot-inexistant" } });
    expect(within(menu).getByRole("status")).toHaveTextContent("Aucune rubrique ne correspond");
    fireEvent.click(within(menu).getByRole("button", { name: "Effacer" }));
    expect(within(shortcuts).getByRole("button", { name: "Protection" })).toBeInTheDocument();
  });

  it("ouvre chaque barre principale depuis les accès rapides du guide Aide", () => {
    const quickAccess = [
      ["Texte", "Texte"],
      ["Paragraphe", "Paragraphe"],
      ["Image", "Image"],
      ["Améliorer", "Améliorer"],
      ["Scanner", "Scanner"],
      ["Insérer", "Insérer"],
      ["Ajuster", "Ajuster à l’écran"],
    ] as const;

    for (const [label, panelLabel] of quickAccess) {
      const { unmount } = renderDock();
      fireEvent.click(screen.getByRole("button", { name: "Menu" }));
      const menu = screen.getByRole("region", { name: "Panneau Menu" });
      fireEvent.click(within(menu).getByRole("tab", { name: "Aide" }));
      const shortcuts = within(menu).getByRole("group", { name: "Accès rapide aux barres de l’éditeur" });
      fireEvent.click(within(shortcuts).getByRole("button", { name: label }));
      expect(within(screen.getByRole("region", { name: `Panneau ${panelLabel}` })).getByRole("button", { name: "Fermer le panneau" })).toBeInTheDocument();
      unmount();
    }
  });

  it("navigue entre les occurrences et remplace uniquement l’occurrence active", () => {
    const { editor } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const panel = screen.getByRole("region", { name: "Panneau Menu" });
    fireEvent.click(within(panel).getByRole("tab", { name: "Outils" }));
    fireEvent.change(within(panel).getByRole("textbox", { name: "Rechercher dans le document" }), { target: { value: "monde" } });
    fireEvent.change(within(panel).getByRole("textbox", { name: "Remplacer par" }), { target: { value: "univers" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Occurrence suivante" }));
    expect((editor as any).chain).toHaveBeenCalled();
    expect(chain.setTextSelection).toHaveBeenCalledWith({ from: 1, to: 4 });
    fireEvent.click(within(panel).getByRole("button", { name: /^Remplacer$/ }));
    expect(chain.insertContentAt).toHaveBeenCalledWith({ from: 1, to: 4 }, "univers");
  });

  it("restaure le mode d’édition initial lorsque le panneau est démonté pendant le verrouillage", () => {
    const { editor, unmount } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const panel = screen.getByRole("region", { name: "Panneau Menu" });
    fireEvent.click(within(panel).getByRole("tab", { name: "Protection" }));
    fireEvent.click(within(panel).getByRole("button", { name: "Verrouiller l’édition" }));
    unmount();
    expect((editor as any).setEditable).toHaveBeenLastCalledWith(true);
  });

  it("garde les commandes de recherche accessibles dans l’onglet Affichage", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const panel = screen.getByRole("region", { name: "Panneau Menu" });
    fireEvent.click(within(panel).getByRole("tab", { name: "Affichage" }));
    expect(within(panel).getByTestId("mock-ribbon")).toHaveTextContent("Afficher");
  });

  it("garde les réglages avancés de paragraphe dans l’onglet Accueil", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const panel = screen.getByRole("region", { name: "Panneau Menu" });
    expect(within(panel).getAllByTestId("mock-ribbon")).toHaveLength(1);
    expect(within(panel).getByTestId("mock-ribbon")).toHaveTextContent("Accueil");
  });

  it("expose les commandes de paragraphe dans la rubrique Accueil du nouveau Menu", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const panel = screen.getByRole("region", { name: "Panneau Menu" });
    expect(within(panel).getAllByTestId("mock-ribbon").map(item => item.textContent)).toEqual(["Accueil"]);
  });

  it("relie la rubrique Commentaires de Menu > Insertion au panneau Commentaire et non à Révision", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const panel = screen.getByRole("region", { name: "Panneau Menu" });
    fireEvent.click(within(panel).getByRole("tab", { name: "Insertion" }));
    const insertion = within(panel).getByRole("region", { name: "Commandes Insertion" });
    fireEvent.click(within(insertion).getByRole("button", { name: "Commentaires" }));
    fireEvent.click(within(insertion).getByRole("button", { name: "Ouvrir la sous-rubrique Nouveau commentaire" }));
    expect(within(insertion).getByTestId("mock-ribbon")).toHaveTextContent("Commentaire");
    expect(within(insertion).getByTestId("mock-ribbon")).not.toHaveTextContent("Révision");
  });

  it("conserve les trois icônes exigées", () => {
    renderDock();
    const bar = screen.getByRole("group", { name: "Barres principales de Writer" });
    expect(within(bar).getByRole("button", { name: "Paragraphe" }).querySelector('svg[data-testid="writer-paragraph-toolbar-icon"]')).toBeInTheDocument();
    const menuIcon = within(bar).getByRole("button", { name: "Menu" }).querySelector("img.writer-dock-tools-icon");
    expect(menuIcon).toHaveAttribute("src", "/outils-icon.png");
    expect(menuIcon).toHaveAttribute("loading", "eager");
    expect(menuIcon).toHaveAttribute("fetchPriority", "high");
    expect(menuIcon).toHaveAttribute("decoding", "async");
    expect(within(bar).getByRole("button", { name: "Insérer" }).querySelector("svg")).toBeInTheDocument();
  });

  it("ancre le dock au-dessus du clavier à partir du décalage visualViewport", () => {
    renderDock(makeEditor(), { keyboardOffset: 236 });
    const bar = screen.getByRole("group", { name: "Barres principales de Writer" });
    expect(bar).toHaveStyle({ left: "50%", transform: "translateX(-50%)", width: "calc(100vw - 12px)" });
    expect(bar).toHaveStyle({ order: "1" });
    const dock = bar.closest(".writer-bottom-dock");
    expect(dock).toHaveStyle({
      bottom: "242px",
      left: "0px",
      right: "0px",
      marginLeft: "auto",
      marginRight: "auto",
      transform: "none",
      width: "calc(100vw - 12px)",
    });
  });

  it("masque le dock lorsque le chat Assistant occupe la zone du clavier", () => {
    renderDock(makeEditor(), { assistantChatOpen: true });
    const dock = document.body.querySelector(".writer-bottom-dock");
    expect(dock).toHaveStyle({ display: "none" });
  });

  it("garde une marge de sécurité lorsque le clavier est fermé", () => {
    renderDock(makeEditor(), { keyboardOffset: 0 });
    const dock = screen.getByRole("group", { name: "Barres principales de Writer" }).closest(".writer-bottom-dock");
    expect(dock).toHaveStyle({
      bottom: "6px",
      left: "0px",
      right: "0px",
      marginLeft: "auto",
      marginRight: "auto",
      transform: "none",
      width: "calc(100vw - 12px)",
    });
  });

  it("bascule le clavier : premier toucher donne le focus, second le retire", () => {
    const { editor } = renderDock();
    const button = screen.getByRole("button", { name: "Clavier" });
    fireEvent.click(button);
    expect(editor.commands.focus).toHaveBeenCalledTimes(1);
    (editor as any).isFocused = true;
    fireEvent.click(button);
    expect(editor.view.dom.blur).toHaveBeenCalledTimes(1);
  });

  it("présente Améliorer dans l’ordre convenu sans déplacer la barre", () => {
    renderDock(makeEditor(), {
      openAssistantPanel: true,
      assistantPanel: <section aria-label="Amélioration intelligente">Amélioration intelligente</section>,
    });
    const panel = screen.getByRole("region", { name: "Panneau Améliorer" });
    const scrollRegion = within(panel).getByRole("region", { name: "Contenu défilant du panneau Améliorer" });
    expect(scrollRegion).toHaveAttribute("tabindex", "0");
    expect(scrollRegion).toHaveClass("writer-dock-open-panel-body");
    const content = panel.textContent ?? "";
    expect(content).not.toContain("Actions rapides");
    expect(content).not.toContain("Annuler");
    expect(content).not.toContain("Rétablir");
    expect(content).not.toContain("Historique");
    expect(content.indexOf("Amélioration intelligente")).toBeLessThan(content.indexOf("Recherche et remplacement"));
    expect(content.indexOf("Recherche et remplacement")).toBeLessThan(content.indexOf("Statistiques du document"));
    expect(within(panel).getByRole("button", { name: "Fermer le panneau" })).toBeInTheDocument();
    const mainBar = screen.getByRole("group", { name: "Barres principales de Writer" });
    expect(within(mainBar).getByRole("button", { name: "Améliorer" })).toBeInTheDocument();
  });

  it("présente le panneau Paragraphe dans la même feuille compacte que le panneau Ajuster", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Paragraphe" }));
    const panel = screen.getByRole("region", { name: "Panneau Paragraphe" });
    expect(panel).toHaveClass("writer-dock-open-panel");
    expect(within(panel).getByLabelText("Commandes de paragraphe")).toHaveClass("writer-fit-panel", "writer-paragraph-panel");
    expect(within(panel).getByTestId("mock-ribbon")).toHaveTextContent("Paragraphe");
    expect(within(panel).getByRole("button", { name: "Fermer le panneau" })).toBeInTheDocument();
  });

  it("affiche le panneau Texte en feuille plein écran avec son bouton de fermeture", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Texte" }));
    const panel = screen.getByRole("region", { name: "Panneau Texte" });
    expect(panel).toHaveClass("writer-dock-open-panel");
    const scrollRegion = within(panel).getByTestId("writer-dock-panel-scroll-region");
    expect(scrollRegion).toHaveAttribute("tabindex", "0");
    expect(scrollRegion).toHaveAttribute("aria-label", "Commandes du panneau Texte");
    expect(scrollRegion.parentElement).toBe(panel);
    const dock = screen.getByRole("group", { name: "Barres principales de Writer" }).closest(".writer-bottom-dock");
    expect(dock?.contains(panel)).toBe(false);
    expect(panel.parentElement?.contains(dock)).toBe(true);
    expect(within(panel).getByRole("button", { name: "Fermer le panneau" })).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Fermer le panneau" }));
    expect(screen.queryByRole("region", { name: "Panneau Texte" })).not.toBeInTheDocument();
  });

  it("ouvre le panneau Texte avec le ruban Accueil existant", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Texte" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Accueil");
  });

  it("ouvre le ruban dédié Paragraphe sans mélanger les commandes de texte", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Paragraphe" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Paragraphe");
  });

  it("ouvre Image sur les commandes d’insertion quand aucune image n’est sélectionnée", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Image" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Image");
  });

  it("organise les onze fenêtres du Menu et relie chacune au ruban Writer existant", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const panel = screen.getByRole("region", { name: "Panneau Menu" });
    const tabs = within(panel).getAllByRole("tab");
    expect(tabs.map(tab => tab.textContent?.trim())).toEqual(["Accueil", "Fichier", "Insertion", "Affichage", "Révision", "Références", "Mise en page", "Écrire", "Outils", "Protection", "Aide"]);
    for (const [label, ribbonLabel] of [["Affichage", "Afficher"], ["Révision", "Révision"], ["Écrire", "Écrire"], ["Références", "Références"], ["Mise en page", "Mise en page"], ["Fichier", "Fichier"]] as const) {
      fireEvent.click(within(panel).getByRole("tab", { name: label }));
      expect(within(panel).getAllByTestId("mock-ribbon").some(item => item.textContent === ribbonLabel)).toBe(true);
    }
    fireEvent.click(within(panel).getByRole("tab", { name: "Insertion" }));
    expect(within(panel).getByRole("region", { name: "Commandes Insertion" }).querySelector(".writer-insert-panel")).toBeInTheDocument();
  });
  it("utilise des icônes Lucide réelles pour chaque sous-catégorie du Menu", () => {
    const iconNames = [
      "ClipboardCopy", "Type", "Heading1", "Bold", "Palette", "CaseSensitive", "Paintbrush",
      "AlignLeft", "ListOrdered", "Pilcrow", "IndentIncrease", "Columns2",
      "File", "Table", "Workflow", "Image", "ScanText", "BookOpen", "List",
      "PanelTop", "PanelBottom", "Sigma", "MessageSquare", "Search", "History",
      "PanelsTopLeft", "Eye", "Maximize", "Monitor", "Globe", "Hash", "Check",
      "Sparkles", "CheckSquare", "PenLine", "Highlighter", "Eraser", "Layers",
    ];
    for (const iconName of iconNames) {
      expect(LucideIcons).toHaveProperty(iconName);
    }
  });

  it("garde les notes de bas de page accessibles depuis le panneau Insérer dédié", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    const panel = screen.getByRole("region", { name: "Panneau Insérer" });
    expect(within(panel).getByRole("group", { name: "Catégories d’insertion" })).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Notes de bas de page" }));
    expect(screen.getByRole("region", { name: /Notes de bas de page/ })).toBeInTheDocument();
  });  it("affiche les statistiques, lance la recherche et remplace le texte dans Améliorer", () => {
    const { editor } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Améliorer" }));
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("Pages")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Rechercher dans le document" }), { target: { value: "Bonjour" } });
    fireEvent.click(screen.getByRole("button", { name: /Rechercher/ }));
    expect((editor.chain as any)().setTextSelection).toHaveBeenCalledWith({ from: 1, to: 4 });
    fireEvent.change(screen.getByRole("textbox", { name: "Remplacer par" }), { target: { value: "Salut" } });
    fireEvent.click(screen.getByRole("button", { name: /Remplacer/ }));
  });

  it("retire uniquement les actions rapides du panneau Améliorer et conserve ses autres sections", () => {
    renderDock(makeEditor(), { assistantPanel: <section aria-label="Amélioration intelligente">Amélioration intelligente</section> });
    fireEvent.click(screen.getByRole("button", { name: "Améliorer" }));
    const panel = screen.getByRole("region", { name: "Panneau Améliorer" });
    expect(panel).toHaveTextContent("Amélioration intelligente");
    expect(panel).toHaveTextContent("Recherche et remplacement");
    expect(panel).toHaveTextContent("Statistiques du document");
    expect(panel).not.toHaveTextContent("Actions rapides");
    expect(panel).not.toHaveTextContent("Annuler");
    expect(panel).not.toHaveTextContent("Rétablir");
    expect(panel).not.toHaveTextContent("Historique");
  });


  it("masque le bouton flottant du chat pendant l’ouverture d’un panneau de barre", () => {
    const onPanelVisibilityChange = vi.fn();
    renderDock(makeEditor(), { onPanelVisibilityChange });
    expect(onPanelVisibilityChange).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByRole("button", { name: "Texte" }));
    expect(onPanelVisibilityChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole("button", { name: "Fermer le panneau" }));
    expect(onPanelVisibilityChange).toHaveBeenLastCalledWith(false);
  });

  it("ouvre directement Améliorer si une demande de l’assistant est transmise", () => {
    renderDock(makeEditor(), { openAssistantPanel: true, assistantPanel: <div>Assistant BERSA — toutes les actions</div> });
    expect(screen.getByText("Assistant BERSA — toutes les actions")).toBeInTheDocument();
  });

  it("affiche les onze fenêtres par leurs seuls noms au-dessus d'un panneau commun", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const panel = screen.getByRole("region", { name: "Panneau Menu" });
    const shortcuts = panel.querySelector(".writer-mobile-menu-shortcuts");
    expect(shortcuts).toBeInTheDocument();
    for (const label of ["Accueil", "Fichier", "Insertion", "Affichage", "Révision", "Références", "Mise en page", "Écrire", "Outils", "Protection", "Aide"]) {
      const button = within(shortcuts as HTMLElement).getByRole("tab", { name: label });
      expect(button.querySelector("svg.lucide, img")).not.toBeInTheDocument();
    }
    expect(within(shortcuts as HTMLElement).getAllByRole("tab")).toHaveLength(11);
    expect(shortcuts).toHaveClass("writer-mobile-menu-shortcuts");
    expect(shortcuts).toHaveClass("overflow-x-auto");
    const commands = screen.getByRole("region", { name: "Commandes Accueil" });
    expect(commands).toHaveClass("writer-mobile-menu-content");
    expect(commands).toHaveAttribute("tabindex", "0");
    expect(commands).toHaveAttribute("aria-label", "Commandes Accueil");
    expect(shortcuts!.compareDocumentPosition(commands) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("conserve l’accès à l’outil Améliorer depuis la barre mobile", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Améliorer" }));
    expect(screen.getByRole("region", { name: "Panneau Améliorer" })).toBeInTheDocument();
  });

  it("ouvre Menu directement sur Accueil sans hériter d’un ancien panneau Fichier", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const panel = screen.getByRole("region", { name: "Panneau Menu" });
    expect(within(panel).getByRole("tab", { name: "Accueil" })).toHaveAttribute("aria-selected", "true");
    expect(within(panel).getAllByTestId("mock-ribbon").some(item => item.textContent === "Accueil")).toBe(true);
  });

  it("affiche les outils de Paragraphe et les commandes existantes du Clavier", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Paragraphe" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Paragraphe");
    fireEvent.click(screen.getByRole("button", { name: "Améliorer" }));
    expect(screen.getByText("Mots").parentElement?.querySelector("svg")).toBeInTheDocument();
    const keyboardButton = screen.getByRole("button", { name: "Clavier" });
    vi.useFakeTimers();
    fireEvent.touchStart(keyboardButton);
    act(() => { vi.advanceTimersByTime(600); });
    expect(screen.getByRole("button", { name: "Masquer le clavier" }).querySelector("svg")).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("expose les six groupes du Scanner et ses trois modes de capture", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Scanner" }));
    const panel = screen.getByRole("region", { name: "Panneau Scanner" });
    for (const group of [
      "Capture et numérisation",
      "Détection et correction",
      "Amélioration de l’image",
      "Reconnaissance et extraction",
      "Gestion des pages",
      "Enregistrement et exportation",
    ]) {
      expect(within(panel).getByRole("region", { name: group })).toBeInTheDocument();
    }
    expect(within(panel).getByRole("button", { name: "Photographier" })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Galerie" })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Pages multiples" })).toBeInTheDocument();
    expect(within(panel).getByLabelText("Photographier un document")).toHaveAttribute("capture", "environment");
    expect(within(panel).getByLabelText("Choisir des images dans la galerie")).toBeInTheDocument();
    expect(within(panel).getByLabelText("Sélectionner plusieurs pages à scanner")).toHaveAttribute("multiple");
    expect(within(panel).getByRole("button", { name: "Détecter les bords" })).toBeDisabled();
    expect(within(panel).getByRole("button", { name: "Recadrer" })).toBeDisabled();
    expect(within(panel).getByRole("button", { name: "Rotation" })).toBeDisabled();
    expect(within(panel).getByLabelText("Langue")).toBeInTheDocument();
    expect(within(panel).getByRole("textbox")).toBeInTheDocument();
  });

  it("affiche le clavier Android au toucher bref et les options à l’appui long", () => {
    const { editor } = renderDock();
    const keyboardButton = screen.getByRole("button", { name: "Clavier" });
    fireEvent.click(keyboardButton);
    expect(editor.commands.focus).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Afficher le clavier Android" })).not.toBeInTheDocument();

    vi.useFakeTimers();
    fireEvent.touchStart(keyboardButton);
    act(() => { vi.advanceTimersByTime(600); });
    expect(screen.getByRole("button", { name: "Afficher le clavier Android" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Masquer le clavier" }));
    expect(screen.queryByRole("button", { name: "Masquer le clavier" })).not.toBeInTheDocument();
    vi.useRealTimers();
  });
});


describe("panneau Ajuster — états réels et valeurs visibles", () => {
  it("met en évidence le mode d’ajustement réellement actif", () => {
    const { fitPaper } = renderDock(makeEditor(), { fitMode: "width", fitActive: true });
    fireEvent.click(screen.getByRole("button", { name: "Ajuster à l’écran" }));
    const panel = screen.getByRole("region", { name: "Panneau Ajuster à l’écran" });
    expect(within(panel).getByRole("button", { name: /Ajuster largeur/ })).toHaveClass("selected");
    expect(within(panel).getByRole("button", { name: /Ajuster largeur/ })).toHaveAttribute("aria-pressed", "true");
    expect(within(within(panel).getByRole("button", { name: /Ajuster largeur/ })).getByText("Actif")).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: /Ajuster à la page/ }));
    expect(fitPaper).toHaveBeenCalledWith("page");
  });

  it("affiche la valeur du zoom et applique une valeur précise sans prompt", () => {
    const { setSettings } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Ajuster à l’écran" }));
    const panel = screen.getByRole("region", { name: "Panneau Ajuster à l’écran" });
    expect(within(panel).getByText("100%")).toBeInTheDocument();
    const input = panel.querySelector("#writer-fit-zoom-value") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "135" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Appliquer" }));
    expect(setSettings).toHaveBeenCalledWith(expect.any(Function));
    expect(within(panel).getByText("100%")).toBeInTheDocument();
  });

  it("marque la présentation choisie et expose la page courante sur le nombre total", () => {
    renderDock(makeEditor(), { settings: { ...settings, viewMode: "multiple" } });
    fireEvent.click(screen.getByRole("button", { name: "Ajuster à l’écran" }));
    const panel = screen.getByRole("region", { name: "Panneau Ajuster à l’écran" });
    expect(within(panel).getByRole("button", { name: /Plusieurs pages/ })).toHaveClass("selected");
    expect(within(panel).getByRole("button", { name: /Plusieurs pages/ })).toHaveAttribute("aria-pressed", "true");
    expect(within(panel).getByText("Page affichée")).toBeInTheDocument();
    expect(panel.querySelector(".writer-fit-page-status strong")).toHaveTextContent("/ 2");
  });

  it("active un véritable mode multipage au lieu d’un simple zoom à 70 %", () => {
    const { setSettings } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Ajuster à l’écran" }));
    const panel = screen.getByRole("region", { name: "Panneau Ajuster à l’écran" });
    fireEvent.click(within(panel).getByRole("button", { name: /Plusieurs pages/ }));
    expect(setSettings).toHaveBeenCalledWith(expect.any(Function));
    const update = setSettings.mock.calls[0]?.[0] as (current: any) => any;
    expect(update({ ...settings, zoom: "70%" })).toMatchObject({
      viewMode: "multiple",
      zoom: "100%",
    });
  });

  it("désactive la navigation hors limites et met à jour le numéro de page demandé", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Ajuster à l’écran" }));
    const panel = screen.getByRole("region", { name: "Panneau Ajuster à l’écran" });
    const previous = within(panel).getByRole("button", { name: /Page précédente/ });
    const next = within(panel).getByRole("button", { name: /Page suivante/ });
    expect(previous).toBeDisabled();
    expect(next).toBeEnabled();
    fireEvent.click(next);
    expect(panel.querySelector(".writer-fit-page-status strong")).toHaveTextContent("2 / 2");
    expect(next).toBeDisabled();
  });
});


describe("panneau Insérer — rubriques et notes autonomes", () => {
  it("présente les onze rubriques validées dans l’ordre demandé en deux colonnes", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    const panel = screen.getByRole("region", { name: "Panneau Insérer" });
    const categories = within(panel).getByRole("group", { name: "Catégories d’insertion" });
    for (const label of [
      "Pages", "Table des matières", "Tableaux", "Formes", "Illustration",
      "Notes de bas de page", "En-tête", "Pied de page", "Textes",
      "Équation et symboles", "Commentaires",
    ]) {
      expect(within(categories).getByRole("button", { name: label })).toBeInTheDocument();
    }
    expect(categories).toHaveClass("grid-cols-2");
  });

  it("fournit des sous-rubriques utilisables pour chaque catégorie d’insertion", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    const panel = screen.getByRole("region", { name: "Panneau Insérer" });
    const labels = [
      "Pages", "Table des matières", "Tableaux", "Formes", "Illustration",
      "Notes de bas de page", "En-tête", "Pied de page", "Textes",
      "Équation et symboles", "Commentaires",
    ];
    for (const label of labels) {
      const categories = within(panel).getByRole("group", { name: "Catégories d’insertion" });
      fireEvent.click(within(categories).getByRole("button", { name: label }));
      if (["Formes", "En-tête", "Pied de page"].includes(label)) {
        const autonomousPanel = within(panel).getByRole("region", { name: `Fonctionnalités ${label}` });
        expect(within(autonomousPanel).getAllByRole("button").length, label).toBeGreaterThan(0);
      } else {
        const subcategories = within(panel).getByRole("group", { name: `Sous-rubriques ${label}` });
        expect(within(subcategories).getAllByRole("button").length, label).toBeGreaterThan(0);
      }
      const returnButton = within(panel).queryByRole("button", { name: "Retour" })
        ?? within(panel).queryByRole("button", { name: "Toutes les rubriques" });
      expect(returnButton, `retour depuis ${label}`).not.toBeNull();
      fireEvent.click(returnButton!);
    }
    const categories = within(panel).getByRole("group", { name: "Catégories d’insertion" });
    fireEvent.click(within(categories).getByRole("button", { name: "Objet à partir d’un fichier" }));
    expect(screen.getByRole("region", { name: "Commandes Insérer" })).toBeInTheDocument();
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Textes");
  });

  it("affiche une icône Lucide dédiée pour chaque sous-rubrique d’insertion", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    const panel = screen.getByRole("region", { name: "Panneau Insérer" });
    const labels = [
      "Pages", "Table des matières", "Tableaux", "Formes", "Illustration",
      "Notes de bas de page", "En-tête", "Pied de page", "Textes",
      "Équation et symboles", "Commentaires",
    ];
    for (const label of labels) {
      fireEvent.click(within(panel).getByRole("button", { name: label }));
      const buttons = within(panel).getAllByRole("button", { name: /^Ouvrir la sous-rubrique / });
      for (const button of buttons) {
        const icon = button.querySelector("svg");
        expect(icon, `icône manquante pour ${button.getAttribute("aria-label")}`).not.toBeNull();
        expect(icon?.getAttribute("class")).toMatch(/lucide-/);
      }
      fireEvent.click(within(panel).getByRole("button", { name: /^(Retour|Toutes les rubriques)$/ }));
    }

    fireEvent.click(within(panel).getByRole("button", { name: "Notes de bas de page" }));
    const footnoteGroup = within(panel).getByRole("group", { name: "Sous-rubriques Notes de bas de page" });
    for (const button of within(footnoteGroup).getAllByRole("button", { name: /^Ouvrir la sous-rubrique / })) {
      expect(button.querySelector("svg")?.getAttribute("class")).toMatch(/lucide-/);
    }
  });

  it("ouvre un panneau autonome pour les notes de bas de page", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    fireEvent.click(screen.getByRole("button", { name: "Notes de bas de page" }));
    const panel = screen.getByRole("region", { name: "Panneau Insérer" });
    expect(within(panel).getByRole("region", { name: "Panneau autonome Notes de bas de page" })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Insérer une note" })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Insérer une note de fin" })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Note précédente" })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Note suivante" })).toBeInTheDocument();
    expect(within(panel).getByText("Afficher et modifier les notes")).toBeInTheDocument();
    expect(within(panel).getByText(/Numérotation automatique/)).toBeInTheDocument();
  });

  it("ne confirme pas une note si l’appel de note n’a pas été créé", () => {
    vi.mocked(insertFootnote).mockClear();
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    fireEvent.click(screen.getByRole("button", { name: "Notes de bas de page" }));
    const panel = screen.getByRole("region", { name: "Panneau autonome Notes de bas de page" });
    fireEvent.click(within(panel).getByRole("button", { name: "Insérer une note" }));
    expect(insertFootnote).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith("La note n’a pas pu être insérée.");
    expect(toast.success).not.toHaveBeenCalledWith("Note de bas de page insérée.");
  });

  it("navigue vers la note voisine sans rester bloqué sur la première ou la dernière", () => {
    const editor = makeEditor();
    const selection = editor.state.selection as { from: number; to: number; empty: boolean; $from: { depth: number } };
    vi.mocked(collectFootnotes).mockReturnValue([
      { number: 1, pos: 10, note: "Première", displayNumber: "1", separatorStyle: "solid" },
      { number: 2, pos: 20, note: "Deuxième", displayNumber: "2", separatorStyle: "solid" },
    ] as never);
    renderDock(editor);
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    fireEvent.click(screen.getByRole("button", { name: "Notes de bas de page" }));
    const panel = screen.getByRole("region", { name: "Panneau autonome Notes de bas de page" });

    selection.from = 10;
    fireEvent.click(within(panel).getByRole("button", { name: "Note précédente" }));
    expect(toast.info).toHaveBeenCalledWith("Aucune note précédente.");
    expect(chain.setNodeSelection).not.toHaveBeenCalled();

    fireEvent.click(within(panel).getByRole("button", { name: "Note suivante" }));
    expect(chain.setNodeSelection).toHaveBeenCalledWith(20);

    vi.mocked(chain.setNodeSelection).mockClear();
    selection.from = 20;
    fireEvent.click(within(panel).getByRole("button", { name: "Note suivante" }));
    expect(toast.info).toHaveBeenCalledWith("Aucune note suivante.");
    expect(chain.setNodeSelection).not.toHaveBeenCalled();

    fireEvent.click(within(panel).getByRole("button", { name: "Note précédente" }));
    expect(chain.setNodeSelection).toHaveBeenCalledWith(10);
  });

  it("exécute l’action de la sous-rubrique Insérer une note", () => {
    vi.mocked(insertFootnote).mockClear();
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    fireEvent.click(screen.getByRole("button", { name: "Notes de bas de page" }));
    const actions = screen.getAllByRole("button", { name: "Insérer une note" });
    fireEvent.click(actions[0]!);
    expect(insertFootnote).toHaveBeenCalledTimes(1);
  });

  it("n’affiche plus l’ancien ruban sous les panneaux actuels d’insertion", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    fireEvent.click(screen.getByRole("button", { name: "Tableaux" }));
    const currentPanel = screen.getByRole("region", { name: "Contenu défilant du panneau insert" });
    expect(within(currentPanel).getByRole("region", { name: "Fonctionnalités Tableaux" })).toBeInTheDocument();
    expect(within(currentPanel).queryByText("Outils Writer")).not.toBeInTheDocument();
    expect(within(currentPanel).queryByLabelText("Panneau Tableau")).not.toBeInTheDocument();
  });

  it("affiche la grille de dimensions WPS et insère réellement le tableau choisi", () => {
    const { editor } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    fireEvent.click(screen.getByRole("button", { name: "Tableaux" }));
    expect(screen.queryByRole("group", { name: "Grille de sélection des dimensions du tableau" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la sous-rubrique Insérer" }));
    expect(screen.getByRole("region", { name: "Contenu de la sous-rubrique Insérer" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Grille de sélection des dimensions du tableau" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Insérer un tableau de 4 lignes et 3 colonnes" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Insérer un tableau de 4 lignes et 3 colonnes" }));
    expect(editor.chain).toHaveBeenCalled();
    expect(chain.insertTable).toHaveBeenCalledWith({ rows: 4, cols: 3, withHeaderRow: true });
  });

  it("réserve les actions directes de notes à la rubrique Notes de bas de page", () => {
    renderDock();
    vi.mocked(insertFootnote).mockClear();
    fireEvent.click(screen.getByRole("button", { name: /^Insérer$/ }));
    const insertPanel = screen.getByRole("region", { name: "Panneau Insérer" });
    fireEvent.click(within(insertPanel).getByRole("button", { name: /^Pages$/ }));
    expect(insertFootnote).not.toHaveBeenCalled();
    fireEvent.click(within(insertPanel).getByRole("button", { name: /^Ouvrir la sous-rubrique Page de garde$/ }));
    expect(insertFootnote).not.toHaveBeenCalled();
  });

  it("insère une note uniquement depuis sa sous-rubrique dédiée", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    fireEvent.click(screen.getByRole("button", { name: "Notes de bas de page" }));
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la sous-rubrique Insérer une note" }));
    expect(insertFootnote).toHaveBeenCalledWith(expect.anything(), "");
  });

  it("redirige une sous-rubrique vers son panneau Writer fonctionnel", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    fireEvent.click(screen.getByRole("button", { name: "Pages" }));
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la sous-rubrique Page de garde" }));
    expect(screen.queryByRole("region", { name: "Panneau Menu" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Contenu de la sous-rubrique Page de garde" })).toBeInTheDocument();
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Pages");
  });

  it("garde les fenêtres en haut et ouvre un corps verticalement défilant pour chaque panneau", () => {
    renderDock();
    const panelIds = ["fit", "text", "paragraph", "image", "insert", "menu", "improve", "scan"];
    for (const id of panelIds) {
      const trigger = document.querySelector<HTMLButtonElement>(`[data-dock-panel="${id}"]`);
      expect(trigger, `déclencheur ${id}`).not.toBeNull();
      fireEvent.click(trigger!);
      const panel = document.querySelector<HTMLElement>(`.writer-dock-open-panel[data-open-panel="${id}"]`);
      expect(panel, `fenêtre ${id}`).not.toBeNull();
      const scrollBody = panel!.querySelector<HTMLElement>(".writer-dock-open-panel-body");
      expect(scrollBody).not.toBeNull();
      expect(scrollBody).toHaveAttribute("tabindex", "0");
      expect(scrollBody).toHaveAttribute("data-testid", "writer-dock-panel-scroll-region");
    }

    const menuTrigger = document.querySelector<HTMLButtonElement>('[data-dock-panel="menu"]');
    fireEvent.click(menuTrigger!);
    const menu = screen.getByRole("region", { name: "Panneau Menu" });
    const tabs = within(menu).getByRole("tablist", { name: "Rubriques du Menu" });
    expect(within(tabs).getAllByRole("tab")).toHaveLength(11);
    expect(within(tabs).getByRole("tab", { name: "Accueil" })).toBeInTheDocument();
    expect(within(tabs).getByRole("tab", { name: "Insertion" })).toBeInTheDocument();
    expect(within(tabs).getByRole("tab", { name: "Révision" })).toBeInTheDocument();
    expect(within(menu).getByRole("region", { name: "Commandes Accueil" })).toBeInTheDocument();
  });

  it("applique l'architecture Texte et le mode Menu à toutes les fenêtres", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const menu = screen.getByRole("region", { name: "Panneau Menu" });

    for (const label of [
      "Accueil", "Fichier", "Insertion", "Affichage", "Révision",
      "Références", "Mise en page", "Écrire", "Outils", "Protection", "Aide",
    ]) {
      fireEvent.click(within(menu).getByRole("tab", { name: label }));
      const content = within(menu).getByRole("region", { name: `Commandes ${label}` });
      expect(content).toHaveClass("writer-menu-window-surface");
      expect(content).toHaveAttribute("tabindex", "0");
      if (label === "Insertion") {
        expect(content.querySelector(".writer-insert-panel")).toBeInTheDocument();
        expect(within(content).getByRole("group", { name: "Catégories d’insertion" })).toBeInTheDocument();
      } else if (["Accueil", "Fichier", "Affichage", "Révision", "Références", "Mise en page", "Écrire"].includes(label)) {
        const ribbons = within(content).getAllByTestId("mock-ribbon");
        expect(ribbons.length).toBeGreaterThan(0);
        for (const ribbon of ribbons) {
          expect(ribbon).toHaveAttribute("data-menu-presentation", "true");
          expect(ribbon.closest(".writer-menu-ribbon-sections")).not.toBeNull();
        }
      }
    }

    fireEvent.click(within(menu).getByRole("tab", { name: "Insertion" }));
    expect(within(menu).getByRole("region", { name: "Commandes Insertion" }).querySelector(".writer-insert-panel")).toBeInTheDocument();
    expect(within(menu).getByRole("group", { name: "Catégories d’insertion" })).toBeInTheDocument();

    fireEvent.click(within(menu).getByRole("tab", { name: "Mise en page" }));
    expect(within(menu).getAllByTestId("mock-ribbon").map(item => item.textContent)).toEqual(["Mise en page", "Paragraphe"]);
  });

  it("affiche le ruban Révision dans le Menu à cinq rubriques", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const panel = screen.getByRole("region", { name: "Panneau Menu" });
    fireEvent.click(within(panel).getByRole("tab", { name: "Révision" }));
    expect(within(panel).getByRole("region", { name: "Commandes Révision" })).toBeInTheDocument();
    const reviewRibbons = within(panel).getAllByTestId("mock-ribbon");
    expect(reviewRibbons.map(item => item.textContent)).toEqual(["Révision", "Révision linguistique"]);
    expect(reviewRibbons.every(item => item.getAttribute("data-hide-tabs") === "true")).toBe(true);
  });

  it("ouvre des rubriques autonomes pour Formes, Table des matières, En-tête et Pied de page", () => {
    renderDock();
    fireEvent.click(document.querySelector<HTMLButtonElement>('[data-dock-panel="insert"]')!);

    fireEvent.click(screen.getByRole("button", { name: "Formes" }));
     expect(screen.getByRole("region", { name: "Fonctionnalités Formes" })).toBeInTheDocument();
    expect(screen.queryByTestId("mock-ribbon")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la sous-rubrique Formes géométriques" }));
    expect(screen.queryByRole("region", { name: "Panneau Menu" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Contenu de la sous-rubrique Formes géométriques" })).toBeInTheDocument();
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Formes");
    fireEvent.click(screen.getByRole("button", { name: "Sous-catégories" }));

    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la sous-rubrique Étoiles" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveAttribute("data-subcategory", "Étoiles");
    fireEvent.click(screen.getByRole("button", { name: "Sous-catégories" }));

    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la sous-rubrique Bannières" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveAttribute("data-subcategory", "Bannières");
    fireEvent.click(screen.getByRole("button", { name: "Sous-catégories" }));
    fireEvent.click(screen.getByRole("button", { name: "Retour" }));

    fireEvent.click(screen.getByRole("button", { name: "Table des matières" }));
     expect(screen.getByRole("region", { name: "Fonctionnalités Table des matières" })).toBeInTheDocument();
    expect(screen.queryByTestId("mock-ribbon")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la sous-rubrique Automatique" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Table des matières");
    fireEvent.click(screen.getByRole("button", { name: "Sous-catégories" }));
    fireEvent.click(screen.getByRole("button", { name: "Retour" }));

    fireEvent.click(screen.getByRole("button", { name: "En-tête" }));
     expect(screen.getByRole("region", { name: "Fonctionnalités En-tête" })).toBeInTheDocument();
    expect(screen.queryByTestId("mock-ribbon")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la sous-rubrique Insérer" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("En-tête");
    fireEvent.click(screen.getByRole("button", { name: "Sous-catégories" }));
    fireEvent.click(screen.getByRole("button", { name: "Retour" }));

    fireEvent.click(screen.getByRole("button", { name: "Pied de page" }));
     expect(screen.getByRole("region", { name: "Fonctionnalités Pied de page" })).toBeInTheDocument();
    expect(screen.queryByTestId("mock-ribbon")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la sous-rubrique Insérer" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Pied de page");
  });

  it("ouvre le panneau Image dédié depuis la rubrique Illustration", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    fireEvent.click(screen.getByRole("button", { name: "Illustration" }));
    expect(screen.getByRole("region", { name: "Fonctionnalités Illustration" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la sous-rubrique Images" }));
    expect(screen.queryByRole("region", { name: "Panneau Menu" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Contenu de la sous-rubrique Images" })).toBeInTheDocument();
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Image");
  });
  it("ouvre le panneau Textes depuis la sous-rubrique WordArt", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    fireEvent.click(screen.getByRole("button", { name: "Textes" }));
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la sous-rubrique WordArt" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Textes");
  });

  it("ouvre le panneau Équation et symboles depuis la sous-rubrique Fractions", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    fireEvent.click(screen.getByRole("button", { name: "Équation et symboles" }));
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la sous-rubrique Fractions" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Équation et symboles");
  });

  it("transmet la famille choisie au panneau Formes", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    fireEvent.click(screen.getByRole("button", { name: "Formes" }));
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la sous-rubrique Flèches" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Formes");
    expect(screen.getByTestId("mock-ribbon")).toHaveAttribute("data-subcategory", "Flèches");
  });

  it("affiche la grille WPS et insère le tableau depuis Menu > Insertion", () => {
    const { editor } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const menu = screen.getByRole("region", { name: "Panneau Menu" });
    fireEvent.click(within(menu).getByRole("tab", { name: "Insertion" }));
    fireEvent.click(within(menu).getByRole("button", { name: "Tableaux" }));
    fireEvent.click(within(menu).getByRole("button", { name: "Ouvrir la sous-rubrique Insérer" }));
    expect(within(menu).getByRole("group", { name: "Grille de sélection des dimensions du tableau" })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("button", { name: "Insérer un tableau de 5 lignes et 4 colonnes" }));
    expect(editor.chain).toHaveBeenCalled();
    expect(chain.insertTable).toHaveBeenCalledWith({ rows: 5, cols: 4, withHeaderRow: true });
  });

  it("transmet la sous-rubrique Formes depuis Menu > Insertion au ruban spécialisé", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const menu = screen.getByRole("region", { name: "Panneau Menu" });
    fireEvent.click(within(menu).getByRole("tab", { name: "Insertion" }));
    fireEvent.click(within(menu).getByRole("button", { name: "Formes" }));
    fireEvent.click(within(menu).getByRole("button", { name: "Ouvrir la sous-rubrique Étoiles" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveAttribute("data-subcategory", "Étoiles");
  });

  it("applique les options de numérotation et de séparateur des notes", () => {
    renderDock();
    const prompt = vi.spyOn(window, "prompt")
      .mockReturnValueOnce("roman")
      .mockReturnValueOnce("5")
      .mockReturnValueOnce("dotted");
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    fireEvent.click(screen.getByRole("button", { name: "Notes de bas de page" }));
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la sous-rubrique Options des notes" }));
    expect(applyFootnoteOptions).toHaveBeenCalledWith(expect.anything(), { numberFormat: "roman", startAt: 5, separatorStyle: "dotted" });
    prompt.mockRestore();
  });

});

describe("navigation des sous-rubriques Insérer", () => {
  it("conserve le contexte Insérer et ouvre le panneau Commentaire de la sous-rubrique Commentaires", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Insérer" }));
    fireEvent.click(screen.getByRole("button", { name: "Commentaires" }));
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la sous-rubrique Nouveau commentaire" }));

    expect(screen.getByRole("region", { name: "Panneau Insérer" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Contenu de la sous-rubrique Nouveau commentaire" })).toBeInTheDocument();
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Commentaire");
    expect(screen.getByTestId("mock-ribbon")).not.toHaveTextContent("Révision");
    expect(screen.getByTestId("mock-ribbon")).toHaveAttribute("data-subcategory", "Nouveau commentaire");
  });
});


describe("Menu Outils et Protection", () => {
  it("navigue vers Outils et expose la recherche, le remplacement et les statistiques", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const menu = screen.getByRole("region", { name: "Panneau Menu" });
    fireEvent.click(within(menu).getByRole("tab", { name: "Outils" }));
    expect(within(menu).getByRole("region", { name: "Commandes Outils" })).toBeInTheDocument();
    expect(within(menu).getByRole("textbox", { name: "Rechercher dans le document" })).toBeInTheDocument();
    expect(within(menu).getByRole("textbox", { name: "Remplacer par" })).toBeInTheDocument();
    expect(within(menu).getByText("Statistiques du document")).toBeInTheDocument();
    expect(within(menu).getByText("Mots")).toBeInTheDocument();
    expect(within(menu).getByText("Pages")).toBeInTheDocument();
  });

  it("verrouille puis restaure l'état d'édition initial", () => {
    const { editor } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const menu = screen.getByRole("region", { name: "Panneau Menu" });
    fireEvent.click(within(menu).getByRole("tab", { name: "Protection" }));
    expect(within(menu).getByRole("region", { name: "Commandes Protection" })).toBeInTheDocument();
    expect(within(menu).getByTestId("writer-protection-state")).toHaveTextContent("Ouvert");
    fireEvent.click(within(menu).getByRole("button", { name: "Verrouiller l’édition" }));
    expect(editor.setEditable).toHaveBeenLastCalledWith(false);
    expect(within(menu).getByTestId("writer-protection-state")).toHaveTextContent("Verrouillé");
    fireEvent.click(within(menu).getByRole("button", { name: "Autoriser l’édition" }));
    expect(editor.setEditable).toHaveBeenLastCalledWith(true);
    expect(within(menu).getByTestId("writer-protection-state")).toHaveTextContent("Ouvert");
  });

  it("rétablit l'édition si l'éditeur est démonté pendant le verrouillage", () => {
    const { editor, unmount } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const menu = screen.getByRole("region", { name: "Panneau Menu" });
    fireEvent.click(within(menu).getByRole("tab", { name: "Protection" }));
    fireEvent.click(within(menu).getByRole("button", { name: "Verrouiller l’édition" }));
    expect(editor.setEditable).toHaveBeenLastCalledWith(false);
    unmount();
    expect(editor.setEditable).toHaveBeenLastCalledWith(true);
  });
});
