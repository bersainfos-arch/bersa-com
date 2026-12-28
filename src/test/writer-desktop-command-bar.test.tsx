import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import { WriterDesktopCommandBar } from "@/components/WriterDesktopCommandBar";

function makeEditor() {
  const chain: any = {};
  chain.focus = vi.fn(() => chain);
  chain.undo = vi.fn(() => chain);
  chain.redo = vi.fn(() => chain);
  chain.run = vi.fn(() => true);
  return Object.assign({
    can: vi.fn(() => ({ undo: () => true, redo: () => true })),
    chain: vi.fn(() => chain),
  }, { __chain: chain }) as unknown as Editor & { __chain: typeof chain };
}

function renderBar(overrides: Record<string, unknown> = {}) {
  const editor = makeEditor();
  const actions = {
    onBack: vi.fn(),
    onRefreshDrafts: vi.fn(),
    onOpenDraft: vi.fn(),
    onCloseDraft: vi.fn(),
    onSave: vi.fn(),
    onSaveAs: vi.fn(),
    onNew: vi.fn(),
    onOpenFile: vi.fn(),
    onRename: vi.fn(),
    onShare: vi.fn(),
    onShareLink: vi.fn(),
    onDelete: vi.fn(),
    onExportPdf: vi.fn(),
    onVersions: vi.fn(),
    onProperties: vi.fn(),
  };
  const result = render(
    <WriterDesktopCommandBar
      editor={editor}
      drafts={[]}
      {...actions}
      {...overrides}
    />,
  );
  return { ...result, editor, actions };
}

describe("barre compacte de bureau BERSA Writer", () => {
  beforeEach(() => vi.clearAllMocks());

  it("conserve la rangée compacte et la rend collante pendant le défilement du papier", () => {
    const { container } = renderBar();
    const bar = container.querySelector(".writer-desktop-command-bar");
    expect(bar).toBeInTheDocument();
    expect(bar).toHaveClass("sticky", "top-1", "mb-[2px]", "h-7", "shrink-0", "bg-[#f2f3f5]");
    expect(bar).toHaveClass("flex");
    expect(bar).not.toHaveClass("hidden");
    expect(screen.getByRole("button", { name: "Retour" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Annuler" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rétablir" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Annuler" })).toHaveClass("w-10");
    expect(screen.getByRole("button", { name: "Rétablir" })).toHaveClass("w-10");
    expect(screen.getByRole("button", { name: "Retour" }).parentElement).toHaveClass("gap-2");
    expect(screen.getByRole("button", { name: "Documents ouverts" })).toHaveTextContent("0");
    expect(screen.getByRole("button", { name: "Enregistrer" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Menu Fichier" })).toBeInTheDocument();
  });

  it("place le bouton Retour de l’application avant Annuler et Rétablir", () => {
    const { container, actions } = renderBar();
    const buttons = Array.from(container.querySelectorAll("button[aria-label]")).map(button => button.getAttribute("aria-label"));
    expect(buttons.indexOf("Retour")).toBeLessThan(buttons.indexOf("Annuler"));
    expect(buttons.indexOf("Annuler")).toBeLessThan(buttons.indexOf("Rétablir"));
    fireEvent.click(screen.getByRole("button", { name: "Retour" }));
    expect(actions.onBack).toHaveBeenCalledOnce();
  });

  it("relie Annuler et Rétablir aux commandes de l’éditeur", () => {
    const { editor } = renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(editor.chain).toHaveBeenCalledOnce();
    expect(editor.__chain.focus).toHaveBeenCalledOnce();
    expect(editor.__chain.undo).toHaveBeenCalledOnce();
    expect(editor.__chain.run).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Rétablir" }));
    expect(editor.chain).toHaveBeenCalledTimes(2);
    expect(editor.__chain.redo).toHaveBeenCalledOnce();
    expect(editor.__chain.run).toHaveBeenCalledTimes(2);
  });

  it("désactive Annuler et Rétablir lorsqu’aucun éditeur n’est disponible", () => {
    renderBar({ editor: null });
    expect(screen.getByRole("button", { name: "Annuler" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Rétablir" })).toBeDisabled();
  });

  it("ouvre la liste des documents, permet de les rouvrir ou fermer sans supprimer le fichier", () => {
    const onOpenDraft = vi.fn();
    const onCloseDraft = vi.fn();
    const onRefreshDrafts = vi.fn();
    renderBar({
      drafts: [{ id: "local:doc-1", title: "Rapport.docx", updatedAt: "2026-12-27T10:00:00.000Z", wordCount: 125, previewText: "Présentation du rapport annuel" }],
      onOpenDraft,
      onCloseDraft,
      onRefreshDrafts,
    });
    expect(screen.getByRole("button", { name: "Documents ouverts" })).toHaveTextContent("1");
    fireEvent.click(screen.getByRole("button", { name: "Documents ouverts" }));
    expect(onRefreshDrafts).toHaveBeenCalledOnce();
    const panel = screen.getByText("Documents").parentElement?.parentElement;
    expect(panel).toBeInTheDocument();
    expect(within(panel as HTMLElement).getByRole("button", { name: "Ouvrir Rapport.docx" })).toBeInTheDocument();
    expect(within(panel as HTMLElement).getByRole("button", { name: "Fermer Rapport.docx" })).toBeInTheDocument();
    expect(within(panel as HTMLElement).queryByLabelText("Niveau de zoom")).not.toBeInTheDocument();
    fireEvent.click(within(panel as HTMLElement).getByRole("button", { name: "Fermer Rapport.docx" }));
    expect(onCloseDraft).toHaveBeenCalledWith("local:doc-1");
    expect(within(panel as HTMLElement).getByText("Présentation du rapport annuel")).toBeInTheDocument();
    fireEvent.click(within(panel as HTMLElement).getByRole("button", { name: "Ouvrir Rapport.docx" }));
    expect(onOpenDraft).toHaveBeenCalledWith("local:doc-1");
  });


  it("affiche l’aperçu HTML d’un document cloud après suppression des contenus actifs", () => {
    renderBar({
      drafts: [{
        id: "cloud:doc-2",
        title: "Cours de français",
        updatedAt: "date-invalide",
        wordCount: 42,
        previewHtml: "<section><h1>Leçon de français</h1><p>Bonjour à toutes et à tous.</p><img src=\"https://example.com/image.png\" onerror=\"alert(1)\"><script>window.__previewAttack = true</script></section>",
      }],
    });
    fireEvent.click(screen.getByRole("button", { name: "Documents ouverts" }));
    const panel = screen.getByText("Documents").parentElement?.parentElement;
    expect(within(panel as HTMLElement).getByText("Leçon de français")).toBeInTheDocument();
    expect(within(panel as HTMLElement).getByText("Bonjour à toutes et à tous.")).toBeInTheDocument();
    expect(within(panel as HTMLElement).getByText("Date inconnue")).toBeInTheDocument();
    expect(within(panel as HTMLElement).getByRole("button", { name: "Ouvrir Cours de français" })).toBeInTheDocument();
    expect((panel as HTMLElement).querySelector("script")).not.toBeInTheDocument();
    expect((panel as HTMLElement).querySelector("img")?.hasAttribute("onerror")).toBe(false);
  });

  it("ouvre le partage natif Android pour Partager et garde le lien sécurisé séparé", () => {
    const { actions } = renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Menu Fichier" }));
    let menu = screen.getByRole("dialog", { name: "Menu Fichier" });
    fireEvent.click(within(menu).getByRole("button", { name: "Partager" }));
    expect(actions.onShare).toHaveBeenCalledOnce();
    expect(actions.onShareLink).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Menu Fichier" }));
    menu = screen.getByRole("dialog", { name: "Menu Fichier" });
    fireEvent.click(within(menu).getByRole("button", { name: "Partager par lien" }));
    expect(actions.onShareLink).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "Menu Fichier" }));
    menu = screen.getByRole("dialog", { name: "Menu Fichier" });
    fireEvent.click(within(menu).getByRole("button", { name: "Envoyer à (Email / WhatsApp)" }));
    expect(actions.onShare).toHaveBeenCalledTimes(2);
  });

  it("expose la suppression du document depuis le menu Fichier", () => {
    const { actions } = renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Menu Fichier" }));
    const menu = screen.getByRole("dialog", { name: "Menu Fichier" });
    fireEvent.click(within(menu).getByRole("button", { name: "Supprimer" }));
    expect(actions.onDelete).toHaveBeenCalledOnce();
  });

  it("ouvre le menu latéral défilant et relie les commandes Fichier", () => {
    const { actions } = renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Menu Fichier" }));
    const menu = screen.getByRole("dialog", { name: "Menu Fichier" });
    expect(menu).toBeInTheDocument();
    expect(menu.querySelector(".overflow-y-auto")).toBeInTheDocument();
    expect(menu).toHaveClass("max-h-[min(58dvh,28rem)]", "w-[min(17rem,calc(100vw-1rem))]");
    for (const label of [
      "Enregistrer", "Nouveau document", "Ouvrir un fichier", "Renommer",
      "Enregistrer sous…", "Exporter en PDF", "Partager",
      "Partager par lien", "Envoyer à (Email / WhatsApp)", "Supprimer", "Historique des versions", "Propriétés", "Imprimer",
    ]) {
      expect(within(menu).getByRole("button", { name: (name) => name === label })).toBeInTheDocument();
    }
    fireEvent.click(within(menu).getByRole("button", { name: "Exporter en PDF" }));
    expect(actions.onExportPdf).toHaveBeenCalledOnce();
  });
});
