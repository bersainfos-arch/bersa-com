import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import { WriterSelectionTools } from "@/components/WriterSelectionTools";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

const chain = {
  focus: vi.fn(),
  setTextAlign: vi.fn(),
  undo: vi.fn(),
  redo: vi.fn(),
  deleteSelection: vi.fn(),
  run: vi.fn(() => true),
};
chain.focus.mockImplementation(() => chain);
chain.setTextAlign.mockImplementation(() => chain);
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
    expect(menu?.querySelectorAll(".writer-selection-scroll-line")).toHaveLength(2);
    expect(Number.parseFloat((menu as HTMLElement).style.maxHeight)).toBeLessThanOrEqual(156);
    expect((menu as HTMLElement).style.overflowY || getComputedStyle(menu as HTMLElement).overflowY).toBe("auto");
    const rows = Array.from(menu?.querySelectorAll(".writer-selection-scroll-line") || []);
    expect(rows.map(row => Array.from(row.querySelectorAll("button")).map(button => button.getAttribute("aria-label")))).toEqual([
      ["Copier", "Couper", "Coller", "Tout sélectionner"],
      ["Gras", "Italique", "Paragraphe : left", "Format"],
    ]);
    const extras = within(menu as HTMLElement).getByRole("group", { name: "Commandes supplémentaires" });
    expect(within(extras).getByRole("button", { name: "Annuler" })).toBeInTheDocument();
    expect(within(extras).getByRole("button", { name: "Rétablir" })).toBeInTheDocument();
    expect(within(extras).getByRole("button", { name: "Effacer la sélection" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Gras" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Paragraphe : left" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Format" })).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Commandes supplémentaires" })).getByRole("button", { name: "Orthographe" })).toBeInTheDocument();
  });


  it("propose les commandes supplémentaires dans la zone verticale défilante", async () => {
    render(<WriterSelectionTools editor={makeEditor()} />);
    const extras = screen.getByRole("group", { name: "Commandes supplémentaires" });
    await waitFor(() => expect(within(extras).getByRole("button", { name: "Annuler" })).toBeInTheDocument());
    fireEvent.click(within(extras).getByRole("button", { name: "Annuler" }));
    fireEvent.click(within(extras).getByRole("button", { name: "Rétablir" }));
    fireEvent.click(within(extras).getByRole("button", { name: "Effacer la sélection" }));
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
    const extras = screen.getByRole("group", { name: "Commandes supplémentaires" });
    expect(within(extras).getByRole("region", { name: "Amélioration assistée" }).querySelectorAll('button[aria-label="Corriger"], button[aria-label="Reformuler"], button[aria-label="Résumer"], button[aria-label="Développer"], button[aria-label="Humaniser"]')).toHaveLength(5);
    expect(rows?.item(1)?.querySelectorAll('button[aria-label="Améliorer le style"], button[aria-label="Raccourcir"], button[aria-label="Changer le ton"], button[aria-label="Corriger la ponctuation"], button[aria-label="Améliorer la structure"], button[aria-label="Créer un plan"], button[aria-label="Clarifier"], button[aria-label="Développer les idées"]')).toHaveLength(0);
    expect(within(extras).getAllByRole("button", { name: "Traduire" })).toHaveLength(1);
    expect(within(extras).queryByRole("button", { name: "Changer le ton" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Corriger" }));
    expect(improve).toHaveBeenLastCalledWith("correct", "Bonjour");
    fireEvent.click(within(extras).getByRole("button", { name: "Historique" }));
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

  it("ouvre la véritable barre Texte depuis la commande Format", async () => {
    const openTextPanel = vi.fn();
    render(<WriterSelectionTools editor={makeEditor()} openTextPanel={openTextPanel} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Format" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Format" }));
    expect(openTextPanel).toHaveBeenCalledOnce();
    expect(document.querySelector(".writer-selection-format")).not.toBeInTheDocument();
  });
});
