import { useEffect, useState } from "react";
import { Copy, Link2, Loader2, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { createWriterDocumentShare, listWriterDocumentShares, revokeWriterDocumentShare } from "@/lib/writer-sharing.functions";

type ShareRow = { id: string; permission: "read" | "edit"; expires_at: string | null; revoked_at: string | null; created_at: string };
type Props = { open: boolean; onOpenChange: (open: boolean) => void; documentId: string | null; documentTitle: string };

export function WriterShareManager({ open, onOpenChange, documentId, documentTitle }: Props) {
  const [permission, setPermission] = useState<"read" | "edit">("read");
  const [expiry, setExpiry] = useState("7");
  const [shares, setShares] = useState<ShareRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newLink, setNewLink] = useState("");

  async function refresh() {
    if (!documentId) return;
    setLoading(true);
    try { setShares(await listWriterDocumentShares({ data: { documentId } }) as ShareRow[]); }
    catch (error) { toast.error((error as Error).message || "Impossible de charger les liens."); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    if (open) { setNewLink(""); void refresh(); }
  }, [open, documentId]);

  async function createLink() {
    if (!documentId) return;
    setCreating(true);
    try {
      const result = await createWriterDocumentShare({
        data: { documentId, permission, expiresInDays: expiry === "never" ? null : Number(expiry) },
      });
      setNewLink(result.url);
      toast.success("Lien de partage sécurisé créé.");
      await refresh();
    } catch (error) {
      toast.error((error as Error).message || "Création du lien impossible.");
    } finally { setCreating(false); }
  }

  async function copyLink(value: string) {
    try { await navigator.clipboard.writeText(value); toast.success("Lien copié."); }
    catch { toast.error("Copie impossible sur cet appareil."); }
  }

  async function revoke(id: string) {
    try {
      await revokeWriterDocumentShare({ data: { shareId: id } });
      setShares(rows => rows.map(row => row.id === id ? { ...row, revoked_at: new Date().toISOString() } : row));
      toast.success("Lien révoqué. Il ne permet plus d’ouvrir le document.");
    } catch (error) { toast.error((error as Error).message || "Révocation impossible."); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[68dvh] w-[calc(100vw-1rem)] max-w-[22rem] overflow-y-auto p-2.5 sm:max-w-[22rem]">
        <DialogHeader className="space-y-1">
          <DialogTitle>Partager le document</DialogTitle>
          <DialogDescription className="break-words">{documentTitle}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2.5">
          <div className="rounded-lg border bg-muted/30 p-2">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="h-4 w-4 text-primary" />Créer un lien sécurisé</div>
            <label className="mb-1 block text-xs font-medium" htmlFor="writer-share-permission">Autorisation</label>
            <select id="writer-share-permission" value={permission} onChange={event => setPermission(event.target.value as "read" | "edit")} className="mb-2 h-8 w-full rounded-md border bg-background px-2 text-xs">
              <option value="read">Lecture uniquement</option>
              <option value="edit">Autoriser la modification</option>
            </select>
            <label className="mb-1 block text-xs font-medium" htmlFor="writer-share-expiry">Validité du lien</label>
            <select id="writer-share-expiry" value={expiry} onChange={event => setExpiry(event.target.value)} className="mb-2.5 h-8 w-full rounded-md border bg-background px-2 text-xs">
              <option value="1">24 heures</option>
              <option value="7">7 jours</option>
              <option value="30">30 jours</option>
              <option value="90">90 jours</option>
              <option value="never">Sans expiration</option>
            </select>
            <Button type="button" size="sm" className="h-8 w-full" disabled={creating || !documentId} onClick={() => void createLink()}>
              {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Link2 className="mr-2 h-4 w-4" />}
              Créer le lien
            </Button>
            {newLink && (
              <div className="mt-2 rounded-md border bg-background p-2">
                <p className="mb-2 text-xs font-medium text-green-700">Nouveau lien — copiez-le maintenant</p>
                <p className="break-all text-xs text-muted-foreground">{newLink}</p>
                <Button type="button" size="sm" variant="outline" className="mt-2 h-8 w-full" onClick={() => void copyLink(newLink)}><Copy className="mr-2 h-4 w-4" />Copier le lien</Button>
              </div>
            )}
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Liens de partage</h3>
              <Button type="button" size="sm" variant="ghost" disabled={loading} onClick={() => void refresh()}>{loading ? "Actualisation…" : "Actualiser"}</Button>
            </div>
            {loading ? <p className="py-3 text-center text-xs text-muted-foreground">Chargement…</p> : shares.length === 0 ? (
              <p className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">Aucun lien de partage créé pour ce document.</p>
            ) : (
              <div className="max-h-28 space-y-1 overflow-y-auto">
                {shares.map(share => (
                  <div key={share.id} className="flex items-center gap-2 rounded-md border p-1.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold">{share.permission === "edit" ? "Lecture et modification" : "Lecture uniquement"}</p>
                      <p className="text-[11px] text-muted-foreground">{share.revoked_at ? "Révoqué" : share.expires_at ? "Expire le " + new Date(share.expires_at).toLocaleString("fr-FR") : "Sans expiration"}</p>
                    </div>
                    {!share.revoked_at && <Button type="button" size="icon" variant="ghost" aria-label="Révoquer le lien" onClick={() => void revoke(share.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>}
                  </div>
                ))}
              </div>
            )}
          </div>
          <p className="text-[9px] leading-snug text-muted-foreground">Toute personne possédant le lien peut accéder au document selon le droit choisi. Vous pouvez révoquer un lien à tout moment. Le lien complet n’est affiché qu’à sa création : si vous le perdez, créez-en un nouveau puis révoquez l’ancien.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
