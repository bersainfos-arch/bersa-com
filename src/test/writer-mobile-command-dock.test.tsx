import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import { WriterMobileCommandDock } from "@/components/WriterMobileCommandDock";

vi.mock("@/components/EditorRibbon", () => ({
  EditorRibbon: ({ tab }: { tab: string }) => <div data-testid="mock-ribbon">{tab}</div>,
}));
vi.mock("@/lib/writer-commands", () => ({
  changeIndent: vi.fn(() => true),
  findTextMatches: vi.fn(() => [{ from: 1, to: 4 }]),
  replaceAllText: vi.fn(() => 1),
}));
vi.mock("@/lib/writer-layout", () => ({
  setParagraphLayout: vi.fn(() => true),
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
  run: vi.fn(() => true),
};
for (const key of ["focus", "undo", "redo", "setTextSelection", "scrollIntoView", "setTextAlign", "toggleBulletList", "toggleOrderedList"] as const) {
  chain[key].mockImplementation(() => chain);
}

function makeEditor() {
  return {
    chain: vi.fn(() => chain),
    isActive: vi.fn(() => false),
    getText: vi.fn(() => "Bonjour monde\nDeuxième paragraphe"),
    getAttributes: vi.fn(() => ({})),
    state: {
      selection: { empty: true, from: 1, to: 1 },
      doc: { textBetween: vi.fn(() => "Bonjour monde") },
    },
    view: { dom: { dataset: { pages: "2" } } },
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

function renderDock(editor = makeEditor(), overrides: Record<string, unknown> = {}) {
  const setSettings = vi.fn();
  const fitPaper = vi.fn();
  const rendered = render(
    <WriterMobileCommandDock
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
  return { editor, setSettings, fitPaper, container: rendered.container };
}

describe("barre mobile BERSA Writer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("conserve l’ordre des commandes, fixe Outils/Ajouter/Clavier et sépare les pistes défilantes", () => {
    renderDock();
    const bar = screen.getByRole("group", { name: "Barres principales de Writer" });
    const labels = Array.from(bar.querySelectorAll(":scope > button, :scope > .writer-dock-scroll-lane"))
      .map((node) => node.classList.contains("writer-dock-scroll-lane")
        ? Array.from(node.querySelectorAll("button > span")).map((span) => span.textContent).join(",")
        : node.querySelector("span")?.textContent);
    expect(labels).toEqual(["Ajuster,Texte,Paragraphe,Image", "Outils", "Insérer,Améliorer,Scanner", "Ajouter", "Clavier"]);
    const originalLane = within(bar.querySelector(".writer-dock-scroll-lane-original") as HTMLElement);
    const extraLane = within(bar.querySelector(".writer-dock-scroll-lane-extra") as HTMLElement);
    expect(originalLane.getByRole("button", { name: "Ajuster à l’écran" })).toBeInTheDocument();
    for (const label of ["Texte", "Paragraphe", "Image"]) {
      expect(originalLane.getByRole("button", { name: label })).toBeInTheDocument();
    }
    for (const label of ["Insérer", "Améliorer", "Scanner"]) {
      expect(extraLane.getByRole("button", { name: label })).toBeInTheDocument();
    }
    expect(within(bar).getByRole("button", { name: "Outils" })).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: "Ajouter" })).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: "Clavier" })).toBeInTheDocument();
    expect(bar.querySelectorAll('button[aria-expanded][class*="writer-dock-fixed"]')).toHaveLength(3);
    expect(bar.querySelectorAll('button[aria-expanded]')).toHaveLength(10);
    expect(originalLane.getByRole("button", { name: "Image" })).toBeInTheDocument();
    expect(bar.querySelectorAll('button[aria-expanded="false"]')).toHaveLength(10);
  });

  it("monte la barre directement sous document.body pour échapper aux conteneurs transformés", () => {
    renderDock();
    const portal = document.body.querySelector(".writer-mobile-dock-portal");
    expect(portal).toBeInTheDocument();
    expect(portal?.parentElement).toBe(document.body);
    expect(portal?.querySelector(".writer-bottom-dock-bar")).toBeInTheDocument();
  });

  it("conserve les trois icônes exigées", () => {
    renderDock();
    const bar = screen.getByRole("group", { name: "Barres principales de Writer" });
    expect(within(bar).getByRole("button", { name: "Paragraphe" }).querySelector('svg[data-testid="writer-paragraph-toolbar-icon"]')).toBeInTheDocument();
    const menuIcon = within(bar).getByRole("button", { name: "Outils" }).querySelector("img.writer-dock-tools-icon");
    expect(menuIcon).toHaveAttribute("src", "/outils-icon.png");
    expect(within(bar).getByRole("button", { name: "Insérer" }).querySelector("svg")).toBeInTheDocument();
  });

  it("ancre le dock au-dessus du clavier à partir du décalage visualViewport", () => {
    renderDock(makeEditor(), { keyboardOffset: 236 });
    const bar = screen.getByRole("group", { name: "Barres principales de Writer" });
    expect(bar).toHaveStyle({ left: "50%", transform: "translateX(-50%)", width: "min(82vw, 680px)" });
    expect(bar).toHaveStyle({ order: "1" });
    const dock = bar.closest(".writer-bottom-dock");
    expect(dock).toHaveStyle({
      bottom: "242px",
      left: "0px",
      right: "0px",
      marginLeft: "auto",
      marginRight: "auto",
      transform: "none",
      width: "min(calc(100vw - 12px), 760px)",
    });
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
      width: "min(calc(100vw - 12px), 760px)",
    });
  });

  it("ouvre le panneau Texte avec le ruban Accueil existant", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Texte" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Accueil");
  });

  it("ouvre Paragraphe et exécute réellement l’alignement choisi", () => {
    const { editor } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Paragraphe" }));
    fireEvent.click(screen.getByRole("button", { name: "Centrer" }));
    expect((editor.chain as any)().setTextAlign).toHaveBeenCalledWith("center");
  });

  it("ouvre Image sur les commandes d’insertion quand aucune image n’est sélectionnée", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Image" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Image");
  });

  it("ouvre Menu et donne accès aux sections Tableau, Dessin et Paramètres", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Outils" }));
    fireEvent.click(screen.getByRole("button", { name: "Tableau" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Tableau");
    fireEvent.click(screen.getByRole("button", { name: "Dessin" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Insérer");
    fireEvent.click(screen.getByRole("button", { name: "Paramètres" }));
    expect(screen.getByTestId("mock-ribbon")).toHaveTextContent("Afficher");
  });

  it("affiche les statistiques, lance la recherche et remplace le texte dans Améliorer", () => {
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

  it("garde les actions Annuler et Rétablir dans Améliorer", () => {
    const { editor } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Améliorer" }));
    fireEvent.click(screen.getByRole("button", { name: /Annuler/ }));
    fireEvent.click(screen.getByRole("button", { name: /Rétablir/ }));
    expect(editor.chain).toHaveBeenCalled();
  });

  it("ouvre directement Améliorer si une demande de l’assistant est transmise", () => {
    renderDock(makeEditor(), { openAssistantPanel: true, assistantPanel: <div>Assistant BERSA — toutes les actions</div> });
    expect(screen.getByText("Assistant BERSA — toutes les actions")).toBeInTheDocument();
  });

  it("associe une icône fonctionnelle distincte à chaque rubrique du Menu", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Outils" }));
    const shortcuts = document.querySelector(".writer-mobile-menu-shortcuts");
    expect(shortcuts).toBeInTheDocument();
    for (const label of ["Accueil", "Insérer", "Fichier", "Mise en page", "Révision", "Afficher", "Tableau", "Dessin", "Paramètres", "Références"]) {
      const button = within(shortcuts as HTMLElement).getByRole("button", { name: label });
      expect(button.querySelector("svg")).toBeInTheDocument();
    }
  });

  it("affiche les icônes fonctionnelles dans les panneaux Paragraphe, Améliorer et Clavier", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Paragraphe" }));
    expect(screen.getByRole("button", { name: "Augmenter le retrait" }).querySelector("svg")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Améliorer" }));
    expect(screen.getByText("Mots").parentElement?.querySelector("svg")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clavier" }));
    expect(screen.getByRole("button", { name: "Masquer le clavier" }).querySelector("svg")).toBeInTheDocument();
  });

  it("expose le scanner de texte et son entrée de capture d’image", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Scanner" }));
    expect(screen.getByRole("button", { name: "Scanner le texte" })).toBeInTheDocument();
    expect(screen.getByLabelText("Choisir ou photographier une page")).toBeInTheDocument();
  });

  it("affiche et masque le clavier Android sans perdre la position du curseur", () => {
    const { editor } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Clavier" }));
    fireEvent.click(screen.getByRole("button", { name: "Afficher le clavier Android" }));
    expect(editor.commands.focus).toHaveBeenCalled();
  });
});
