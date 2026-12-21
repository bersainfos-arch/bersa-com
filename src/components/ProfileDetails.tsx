import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { signedCommunity, uploadCommunity } from "@/lib/community";
import { toast } from "sonner";
import type { Database } from "@/integrations/supabase/types";
type Profile = Database["public"]["Tables"]["profiles"]["Row"];

async function resolveAvatar(path: string) {
  return /^https?:\/\//i.test(path) ? path : signedCommunity(path);
}

export function ProfileDetails() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [avatar, setAvatar] = useState("");
  const [photoPreview, setPhotoPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [counts, setCounts] = useState({ documents: 0, words: 0, courses: 0, messages: 0, role: "Utilisateur", plan: "Gratuit" });
  const photoRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
      supabase.from("user_docs").select("word_count").eq("user_id", user.id),
      supabase.from("course_enrollments").select("id").eq("user_id", user.id).eq("status", "active"),
      supabase.from("user_roles").select("role").eq("user_id", user.id),
      supabase.from("subscriptions").select("plan_code").eq("user_id", user.id).eq("status", "active").gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1),
      supabase.from("user_messages").select("id").eq("recipient_id", user.id),
    ]).then(async ([p, d, c, r, s, m]) => {
      if (!active) return;
      if (p.data) setProfile(p.data);
      setCounts({
        documents: d.data?.length ?? 0,
        words: (d.data ?? []).reduce((n, x) => n + (x.word_count ?? 0), 0),
        courses: c.data?.length ?? 0,
        messages: m.data?.length ?? 0,
        role: r.data?.some(x => x.role === "admin") ? "Administrateur" : "Utilisateur",
        plan: s.data?.[0]?.plan_code ?? "Gratuit",
      });
      if (p.data?.avatar_url) {
        try { const url = await resolveAvatar(p.data.avatar_url); if (active) setAvatar(url); } catch { if (active) setAvatar(""); }
      }
    }).catch(() => { if (active) toast.error("Impossible de charger toutes les informations du profil."); });
    return () => { active = false; };
  }, [user]);

  useEffect(() => () => { if (photoPreview) URL.revokeObjectURL(photoPreview); }, [photoPreview]);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!profile || !user) return;
    setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      let path = profile.avatar_url;
      const file = f.get("photo");
      if (file instanceof File && file.size) {
        if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("Photo : PNG, JPEG ou WebP.");
        if (file.size > 5 * 1024 * 1024) throw new Error("La photo doit faire 5 Mo maximum.");
        path = await uploadCommunity(user.id, file);
      }
      const email = String(f.get("email")).trim();
      if (email !== user.email && email) {
        const result = await supabase.auth.updateUser({ email });
        if (result.error) throw result.error;
        toast.info("Confirmez votre nouvelle adresse e-mail pour la modifier.");
      }
      const patch = {
        first_name: String(f.get("first_name")).trim(),
        last_name: String(f.get("last_name")).trim(),
        post_nom: String(f.get("post_nom")).trim(),
        birth_date: String(f.get("birth_date")) || null,
        physical_address: String(f.get("physical_address")).trim(),
        marital_status: String(f.get("marital_status")),
        research_domain: String(f.get("research_domain")).trim(),
        bio: String(f.get("bio")).trim(),
        avatar_url: path,
        updated_at: new Date().toISOString(),
      };
      const result = await supabase.from("profiles").update(patch).eq("id", user.id);
      if (result.error) throw result.error;
      setProfile({ ...profile, ...patch });
      if (path) setAvatar(await resolveAvatar(path));
      setPhotoPreview("");
      if (photoRef.current) photoRef.current.value = "";
      toast.success("Profil sauvegardé. La photo est synchronisée avec Découvrir.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sauvegarde impossible.");
    } finally {
      setBusy(false);
    }
  }

  if (!profile) return <p className="text-sm text-muted-foreground">Chargement du profil…</p>;
  const fullName = [profile.first_name, profile.last_name].filter(Boolean).join(" ") || user?.email?.split("@")[0] || "Membre BERSA";
  const shownAvatar = photoPreview || avatar;

  return (
    <section className="space-y-5">
      <div className="flex items-center gap-3 rounded-2xl bg-card p-3">
        <button type="button" onClick={() => photoRef.current?.click()} aria-label="Modifier la photo de profil" className="group relative h-20 w-20 shrink-0 overflow-hidden rounded-full bg-muted ring-2 ring-primary/15">
          {shownAvatar ? <img src={shownAvatar} alt={`Photo de profil de ${fullName}`} className="h-full w-full object-cover" /> : <span className="flex h-full w-full items-center justify-center text-2xl font-bold text-primary">{(profile.first_name?.[0] ?? "M").toUpperCase()}{(profile.last_name?.[0] ?? "").toUpperCase()}</span>}
          <span className="absolute inset-x-0 bottom-0 bg-black/60 py-1 text-[9px] font-semibold text-white">Modifier</span>
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-bold">{fullName}</h2>
          <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
          <p className="mt-1 text-xs font-medium">{counts.role} · Formule {counts.plan}</p>
          <p className="text-[11px] text-muted-foreground">Membre depuis {user?.created_at ? new Date(user.created_at).toLocaleDateString("fr-FR") : "—"}</p>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[[counts.documents, "Documents"], [counts.words.toLocaleString("fr-FR"), "Mots rédigés"], [counts.courses, "Formations suivies"], [counts.messages, "Messages reçus"]].map(([n, label]) => (
          <div key={label} className="rounded-xl bg-muted/60 px-3 py-3 text-center">
            <dd className="text-xl font-bold tabular-nums">{n}</dd>
            <dt className="mt-0.5 text-[10px] text-muted-foreground">{label}</dt>
          </div>
        ))}
      </dl>

      <form onSubmit={save} className="grid gap-3 rounded-2xl bg-card p-3 sm:grid-cols-2">
        <input ref={photoRef} id="profile-photo" name="photo" type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) setPhotoPreview(URL.createObjectURL(file)); }} />
        <div className="sm:col-span-2 flex items-center justify-between">
          <h3 className="text-sm font-bold">Informations personnelles</h3>
          <span className="text-[10px] text-muted-foreground">Photo PNG, JPEG ou WebP · 5 Mo max.</span>
        </div>
        {([["first_name", "Prénom"], ["last_name", "Nom"], ["post_nom", "Post-nom"], ["birth_date", "Date de naissance"], ["email", "Adresse électronique"], ["physical_address", "Adresse physique"], ["research_domain", "Domaine / profession"]] as const).map(([name, label]) => (
          <label key={name} className="grid gap-1 text-xs font-medium">{label}
            <Input name={name} aria-label={label} type={name === "email" ? "email" : name === "birth_date" ? "date" : "text"} defaultValue={name === "email" ? user?.email ?? "" : String(profile[name as keyof Profile] ?? "")} required={name === "first_name" || name === "last_name"} maxLength={250} />
          </label>
        ))}
        <label className="grid gap-1 text-xs font-medium">Situation familiale
          <select name="marital_status" className="h-10 rounded-md border bg-background px-3 text-sm" defaultValue={profile.marital_status ?? ""}>
            {["", "Célibataire", "Marié(e)", "Divorcé(e)", "Veuf/veuve", "Préfère ne pas préciser"].map(s => <option key={s} value={s}>{s || "Non renseignée"}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-medium sm:col-span-2">Présentation / biographie
          <Textarea name="bio" defaultValue={profile.bio ?? ""} maxLength={5000} rows={4} placeholder="Présentez votre parcours, vos compétences et vos centres d’intérêt professionnels." />
        </label>
        <Button type="submit" disabled={busy} className="w-full sm:col-span-2">{busy ? "Enregistrement…" : "Enregistrer les modifications"}</Button>
        <Button asChild type="button" variant="outline" className="w-full sm:col-span-2"><Link to="/parametres">Paramètres du compte</Link></Button>
      </form>

      <section className="rounded-2xl bg-card p-3">
        <h3 className="text-sm font-bold">Compte et abonnement</h3>
        <div className="mt-2 flex items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">Adresse du compte</span><span className="truncate font-medium">{user?.email ?? "—"}</span></div>
        <div className="mt-2 flex items-center justify-between text-sm"><span className="text-muted-foreground">Formule actuelle</span><span className="font-medium capitalize">{counts.plan}</span></div>
        <Button asChild variant="outline" size="sm" className="mt-3 w-full"><Link to="/abonnements">Voir les formules et abonnements</Link></Button>
      </section>
    </section>
  );
}
