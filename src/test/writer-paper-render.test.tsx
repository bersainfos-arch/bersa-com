import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import type { PageSettings } from "@/components/EditorRibbon";
import { WriterPaper } from "@/components/WriterPaper";

const settings = {
  margin: "Normales",
  orientation: "Portrait",
  format: "A4",
  zoom: "100%",
  ruler: false,
  watermark: "",
  lineNumbers: false,
  viewMode: "page",
  headerText: "",
  footerText: "",
  pageNumbers: false,
} satisfies PageSettings;

describe("rendu des couches de marge BERSA Writer", () => {
  it("n'affiche jamais les séquences d'échappement littérales autour de l'en-tête et du pied de page", () => {
    const { container } = render(
      <WriterPaper
        editor={null}
        settings={settings}
        setSettings={vi.fn() as never}
        footnotes={[]}
      >
        <div className="writer-test-content">Contenu du document</div>
      </WriterPaper>,
    );

    expect(container.querySelector(".writer-internal-header")).toBeInTheDocument();
    expect(container.querySelector(".writer-internal-bottom")).toBeInTheDocument();
    expect(container.textContent).not.toContain("\\n");

    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const textNodes: string[] = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode.textContent ?? "");
    expect(textNodes).not.toContain("\\n");
    expect(container.textContent).toContain("Contenu du document");
  });
});
