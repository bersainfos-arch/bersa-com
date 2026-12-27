import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import { WriterSelectionTools } from "@/components/WriterSelectionTools";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

const chain = {
  focus: vi.fn(),
  setTextAlign: vi.fn(),
  setTextSelection: vi.fn(),
  scrollIntoView: vi.fn(),
  undo: vi.fn(),
  redo: vi.fn(),
  deleteSelection: vi.fn(),
  run: vi.fn(() => true),
};
chain.focus.mockImplementation(() => chain);
chain.setTextAlign.mockImplementation(() => chain);
chain.setTextSelection.mockImplementation(() => chain);
chain.scrollIntoView.mockImplementation(() => chain);
chain.undo.mockImplementation(() => chain);
chain.redo.mockImplementation(() => chain);
chain.deleteSelection.mockImplementation(() => chain);

function makeEditor() {
  const dom = document.createElement("div");
  const editor = {
    isDestroyed: false,
    isFocused: true,
    state: {
      selection: { empty: false, from: 1, to: 6 },
      doc: {
        textBetween: vi.fn(() => "Bonjour"),
        eq: vi.fn(() => true),
        content: { size: 8 },
      },
    },
    view: {
      dom,
      coordsAtPos: vi.fn((position: number) => ({
        left: position === 1 ? 20 : 80,
        right: position === 1 ? 25 : 85,
        top: 40,
        bottom: 60,
      })),
      posAtCoords: vi.fn(() => ({ pos: 1 })),
    },
    getAttributes: vi.fn(() => ({ textAlign: "left" })),
    isActive: vi.fn(() => false),
    chain: vi.fn(() => chain),
    on: vi.fn(),
    off: vi.fn(),
    commands: { focus: vi.fn() },
  };
  return editor as unknown as Editor;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("panneau flottant de sélection BERSA Writer", () => {
  it("bloque le menu contextuel natif sans désactiver la sélection du texte", async () => {
    const editor = makeEditor();
    render(<WriterSelectionTools editor={editor} />);
    await waitFor(() => expect(screen.getByRole("toolbar", { name: "Commandes du texte sélectionné" })).toBeInTheDocument());
    expect(editor.view.dom.classList.contains("writer-custom-caret-active")).toBe(true);
    expect(fireEvent.contextMenu(editor.view.dom)).toBe(false);
    expect(screen.getByRole("toolbar", { name: "Commandes du texte sélectionné" })).toBeInTheDocument();
  });

  it("affiche un curseur tactile précis lorsque le point d'insertion est actif", async () => {
    const editor = makeEditor();
    (editor.state.selection as { empty: boolean }).empty = true;
    render(<WriterSelectionTools editor={editor} />);
    const handle = await screen.findByRole("button", { name: "Déplacer le curseur d’écriture" });
    expect(handle).toBeInTheDocument();
    expect(handle).toHaveClass("writer-selection-caret-handle");
    expect(handle.querySelector("span")).toBeInTheDocument();
    expect(screen.queryByRole("toolbar", { name: "Commandes du texte sélectionné" })).not.toBeInTheDocument();
  });

  it("affiche uniquement deux rangées indépendantes et supprime l'ancien troisième rang", async () => {
    const editor = makeEditor();
    render(<WriterSelectionTools editor={editor} />);
    await waitFor(() => expect(screen.getByRole("toolbar", { name: "Commandes du texte sélectionné" })).toBeInTheDocument());

    const menu = document.body.querySelector('[data-layout="two-rows"]');
    expect(menu).toBeInTheDocument();
    expect(menu?.querySelectorAll(".writer-selection-primary-line")).toHaveLength(2);
    expect(menu?.querySelectorAll(".writer-selection-submenu")).toHaveLength(0);
    expect(menu?.querySelectorAll(".writer-selection-secondary")).toHaveLength(0);
    expect(menu?.querySelectorAll(".writer-selection-row")).toHaveLength(0);
    expect(menu?.querySelectorAll(".writer-selection-format")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Copier" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tout sélectionner" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sélectionner le mot" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Annuler" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rétablir" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Effacer la sélection" })).toBeInTheDocument();
    expect(menu?.querySelectorAll(".writer-selection-scroll-line")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Gras" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Paragraphe : left" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Format" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Orthographe" })).toBeInTheDocument();
  });


  it("propose les commandes supplémentaires dans la première rangée défilante", async () => {
    render(<WriterSelectionTools editor={makeEditor()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Annuler" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    fireEvent.click(screen.getByRole("button", { name: "Rétablir" }));
    fireEvent.click(screen.getByRole("button", { name: "Effacer la sélection" }));
    expect(chain.undo).toHaveBeenCalled();
    expect(chain.redo).toHaveBeenCalled();
    expect(chain.deleteSelection).toHaveBeenCalled();
  });

  it("intègre les commandes intelligentes dans les deux rangées défilantes existantes", async () => {
    const improve = vi.fn();
    const openHistory = vi.fn();
    render(<WriterSelectionTools editor={makeEditor()} improve={improve} openHistory={openHistory} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Corriger" })).toBeInTheDocument());
    const menu = document.querySelector('[data-layout="two-rows"]');
    expect(menu?.querySelectorAll(".writer-selection-primary-line")).toHaveLength(2);
    expect(menu?.querySelectorAll(".writer-selection-scroll-line")).toHaveLength(2);
    expect(menu?.querySelector(".writer-selection-ai")).not.toBeInTheDocument();
    expect(menu?.querySelector(".writer-selection-ai-grid")).not.toBeInTheDocument();
    const rows = menu?.querySelectorAll(".writer-selection-scroll-line");
    expect(rows).toHaveLength(2);
    expect(rows?.item(0)?.querySelectorAll('button[aria-label="Corriger"], button[aria-label="Reformuler"], button[aria-label="Résumer"], button[aria-label="Développer"], button[aria-label="Humaniser"]')).toHaveLength(5);
    expect(rows?.item(1)?.querySelectorAll('button[aria-label="Améliorer le style"], button[aria-label="Raccourcir"], button[aria-label="Changer le ton"], button[aria-label="Corriger la ponctuation"], button[aria-label="Améliorer la structure"], button[aria-label="Créer un plan"], button[aria-label="Clarifier"], button[aria-label="Développer les idées"]')).toHaveLength(0);
    expect(screen.getAllByRole("button", { name: "Traduire" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Changer le ton" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Corriger" }));
    expect(improve).toHaveBeenLastCalledWith("correct", "Bonjour");
    fireEvent.click(screen.getByRole("button", { name: "Historique" }));
    expect(openHistory).toHaveBeenCalled();
  });

  it("conserve la traduction existante avec anglais comme langue proposée par défaut", async () => {
    const translate = vi.fn();
    const prompt = vi.spyOn(window, "prompt").mockReturnValue("anglais");
    render(<WriterSelectionTools editor={makeEditor()} translate={translate} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Traduire" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Traduire" }));
    expect(prompt).toHaveBeenCalledWith("Langue de traduction (ex. anglais, français, lingala) :", "anglais");
    expect(translate).toHaveBeenCalledWith("anglais");
    prompt.mockRestore();
  });
  it("fait tourner l'alignement du paragraphe depuis le bouton unique", async () => {
    render(<WriterSelectionTools editor={makeEditor()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Paragraphe : left" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Paragraphe : left" }));
    expect(chain.setTextAlign).toHaveBeenCalledWith("center");
    expect(chain.run).toHaveBeenCalled();
  });

  it("conserve le sous-panneau Format local même si un raccourci externe est fourni", async () => {
    const openTextPanel = vi.fn();
    render(<WriterSelectionTools editor={makeEditor()} openTextPanel={openTextPanel} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Format" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Format" }));
    expect(openTextPanel).not.toHaveBeenCalled();
    expect(document.querySelector(".writer-selection-format")).toBeInTheDocument();
  });

  it("n'ouvre le sous-panneau Format qu'après une action explicite", async () => {
    render(<WriterSelectionTools editor={makeEditor()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Format" })).toBeInTheDocument());
    expect(document.querySelector(".writer-selection-format")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Format" }));
    expect(document.querySelector(".writer-selection-format")).toBeInTheDocument();
  });
});
