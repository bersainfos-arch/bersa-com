import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useI18n } from "@/lib/i18n";
import { downloadBook } from "@/lib/books";
import { StatusBadge } from "@/components/StatusBadge";
import { ProfileDetails } from "@/components/ProfileDetails";

export const Route = createFileRoute("/profil")({
  head: () => ({
    meta: [
      { title: "Mon profil — BERSA" },
      { name: "description", content: "Connectez-vous pour suivre vos commandes et formations BERSA." },
      { property: "og:title", content: "Mon profil — BERSA" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:description", content: "Suivi de vos commandes et inscriptions." },
    ],
  }),
  component: Page,
});

type Order = { book_id: string | null; id: string; item: string; kind: string; modality: string | null; status: string; created_at: string; price_usd: number | null; paid: boolean };

function AuthForm() {
  const { t } = useI18n();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email"));
    const password = String(f.get("password"));
    setBusy(true);
    const { error } =
      mode === "in"
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password, options: { emailRedirectTo: "https://bersa.comai.workers.dev/profil" } });
    setBusy(false);
    if (error) return toast.error(error.message);
    if (mode === "up") toast.success("Vérifiez votre e-mail pour confirmer votre compte.");
    return undefined;
  }
  async function google() {
    const canonicalOrigin = "https://bersa.comai.workers.dev";
    if (window.location.origin !== canonicalOrigin) {
      window.location.replace(`${canonicalOrigin}${window.location.pathname}${window.location.search}`);
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          // Keep the OAuth PKCE verifier and callback on the same origin.
          redirectTo: "https://bersa.comai.workers.dev/profil",
        },
      });
      if (error) throw error;
    } catch (error) {
      setBusy(false);
      toast.error(error instanceof Error ? error.message : "Connexion Google indisponible. Réessayez sans actualiser la page.");
    }
  }

  return (
    <div className="mx-auto max-w-sm space-y-4 rounded-2xl border bg-card p-6 shadow-soft">
      <h2 className="text-2xl font-bold">{mode === "in" ? t("signIn") : t("signUp")}</h2>
      <Button variant="outline" className="w-full" onClick={google} disabled={busy}>{t("google")}</Button>
      <form onSubmit={submit} className="space-y-3">
        <Input name="email" type="email" placeholder={t("email")} required />
        <Input name="password" type="password" placeholder={t("password")} required minLength={6} />
        <Button type="submit" className="w-full" disabled={busy}>{mode === "in" ? t("signIn") : t("signUp")}</Button>
      </form>
      <button className="w-full text-sm text-primary underline" onClick={() => setMode(mode === "in" ? "up" : "in")}>
        {mode === "in" ? t("signUp") : t("signIn")}
      </button>
    </div>
  );
}

function Page() {
  const { t } = useI18n();
  const { user, loading } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  useEffect(() => {
    if (!user) return;
    supabase.from("orders").select("id,item,kind,modality,status,created_at,price_usd,paid,book_id").eq("user_id", user.id).order("created_at", { ascending: false })
      .then(({ data }) => setOrders(data ?? []));
  }, [user]);
  return (
    <AppShell>
      <PageHeader title={t("profile")} />
      <div className="mx-auto max-w-3xl px-3 py-4 sm:px-4 sm:py-6">
        {loading ? null : !user ? (
          <AuthForm />
        ) : (
          <div className="space-y-4">
            <ProfileDetails />
            <div className="flex items-center justify-between rounded-xl border bg-card p-4">
              <span className="font-semibold">{user.email}</span>
              <Button variant="outline" size="sm" onClick={() => supabase.auth.signOut()}>{t("signOut")}</Button>
            </div>
            <h2 className="text-lg font-bold">{t("myOrders")}</h2>
            {orders.length === 0 && <p className="text-muted-foreground">—</p>}
            {orders.map((o) => (
              <div key={o.id} className="flex items-center justify-between gap-3 rounded-xl border bg-card p-4">
                <div>
                  <div className="font-semibold">{o.item}</div>
                  <div className="text-xs text-muted-foreground">{o.kind}{o.modality ? ` · ${o.modality}` : ""} · {new Date(o.created_at).toLocaleDateString()}</div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <StatusBadge status={o.status} />
                  {o.book_id && o.paid && <Button size="sm" onClick={async () => { if (!o.book_id) return; try { await downloadBook(o.book_id); } catch (e) { toast.error(e instanceof Error ? e.message : "Fichier indisponible."); } }}>Télécharger</Button>}
                  <Link to="/facture/$id" params={{ id: o.id }} className="text-xs text-primary underline">Facture</Link>
                  {o.price_usd ? <span className="text-xs text-muted-foreground">{o.paid ? "Payé ✓" : "Paiement en vérification"}</span> : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
