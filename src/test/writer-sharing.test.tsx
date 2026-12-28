import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { WriterShareManager } from "@/components/WriterShareManager";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  list: vi.fn(),
  revoke: vi.fn(),
}));

vi.mock("@/lib/writer-sharing.functions", () => ({
  createWriterDocumentShare: mocks.create,
  listWriterDocumentShares: mocks.list,
  revokeWriterDocumentShare: mocks.revoke,
}));

describe("partage sécurisé BERSA Writer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.list.mockResolvedValue([]);
    mocks.create.mockResolvedValue({
      id: "11111111-1111-4111-8111-111111111111",
      permission: "read",
      expires_at: null,
      created_at: "2026-12-28T10:00:00.000Z",
      token: "A".repeat(43),
      url: "https://bersa.example/partage/" + "A".repeat(43),
    });
    mocks.revoke.mockResolvedValue({ success: true });
  });

  it("propose Lecture par défaut et permet de créer un lien avec modification", async () => {
    const { container } = render(<WriterShareManager open onOpenChange={vi.fn()} documentId="22222222-2222-4222-8222-222222222222" documentTitle="Mémoire.docx" />);
    expect(screen.getByRole("heading", { name: "Partager le document" })).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveClass("max-h-[68dvh]", "max-w-[22rem]");
    expect(screen.getByLabelText("Autorisation")).toHaveValue("read");
    fireEvent.change(screen.getByLabelText("Autorisation"), { target: { value: "edit" } });
    fireEvent.change(screen.getByLabelText("Validité du lien"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Créer le lien" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith({
      data: { documentId: "22222222-2222-4222-8222-222222222222", permission: "edit", expiresInDays: 30 },
    }));
    expect(await screen.findByText(/Nouveau lien/)).toBeInTheDocument();
    expect(screen.getByText(/bersa\.example\/partage/)).toBeInTheDocument();
  });

  it("affiche les liens existants et permet de révoquer un lien actif", async () => {
    mocks.list.mockResolvedValue([{
      id: "33333333-3333-4333-8333-333333333333",
      permission: "edit",
      expires_at: null,
      revoked_at: null,
      created_at: "2026-12-28T10:00:00.000Z",
    }]);
    render(<WriterShareManager open onOpenChange={vi.fn()} documentId="22222222-2222-4222-8222-222222222222" documentTitle="Mémoire.docx" />);
    expect(await screen.findByText("Lecture et modification")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Révoquer le lien" }));
    await waitFor(() => expect(mocks.revoke).toHaveBeenCalledWith({ data: { shareId: "33333333-3333-4333-8333-333333333333" } }));
    expect(await screen.findByText("Révoqué")).toBeInTheDocument();
  });
});
