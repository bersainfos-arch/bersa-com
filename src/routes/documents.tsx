import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { FileText, Plus, Star, Search } from "lucide-react";
import { AppShell, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { CATEGORIES } from "@/lib/docs";
import { HomeDocActions } from "@/components/HomeDocActions";
import { getStoredDocumentFormat, getDocumentType, DocumentFormatIcon, DocumentTypeIcon } from "@/lib/document-format";

export const Route = createFileRoute("/documents")({
  head: () => ({
    meta: [
      { title: "Mes documents — BERSA" },
      { name: "description", content: "Vos documents personnels rédigés dans l'éditeur A4 BERSA." },
      { property: "og:title", content: "Mes documents — BERSA" },
      { property: "og:description", content: "Créez, retrouvez et exportez vos documents." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Page,
});

type Doc = { id: string; title: string; category: string; word_count: number; favorite: boolean; tags: string[]; updated_at: string };

function Page() {
  const nav = useNavigate();
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [sort, setSort] = useState<"recent" | "title" | "words">("recent");
  const [favOnly, setFavOnly] = useState(false);

  async function load() {
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user.id;
    const cacheKey = userId ? `bersa-documents-list-v1:${userId}` : null;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      if (cacheKey) {
        try {
          const cached = localStorage.getItem(cacheKey);
          if (cached) {
            const parsed = JSON.parse(cached) as Doc[];
            if (Array.isArray(parsed)) setDocs(parsed);
            else setDocs([]);
          } else setDocs([]);
        } catch { setDocs([]); }
      } else setDocs([]);
      return;
    }
    const { data, error } = await supabase.from("user_docs").select("id,title,category,word_count,favorite,tags,updated_at").order("updated_at", { ascending: false });
    if (error) {
      if (cacheKey) {
        try {
          const cached = localStorage.getItem(cacheKey);
          if (cached) {
            const parsed = JSON.parse(cached) as Doc[];
            if (Array.isArray(parsed)) { setDocs(parsed); return; }
          }
        } catch {}
      }
      toast.error(error.message);
    }
    const next = (data as Doc[]) ?? [];
    setDocs(next);
    if (cacheKey && !error) {
      try { localStorage.setItem(cacheKey, JSON.stringify(next)); } catch {}
    }
  }
  useEffect(() => { void load(); }, []);

  async function create() {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      toast.info("La création d’un document dans votre espace synchronisé nécessite Internet. Vous pouvez toutefois rédiger un brouillon local dans l’Atelier.");
      return;
    }
    const { data, error } = await supabase.from("user_docs").insert({}).select("id").single();
    if (error || !data) { toast.error(error?.message ?? "Erreur"); return; }
    try { sessionStorage.setItem("bersa-document-id", data.id); } catch {}
    nav({ to: "/redaction" });
  }

  const list = useMemo(() => {
    let l = (docs ?? []).filter((d) =>
      (cat === "all" || d.category === cat) && (!favOnly || d.favorite) &&
      (d.title + " " + d.tags.join(" ")).toLowerCase().includes(q.toLowerCase()));
    if (sort === "title") l = [...l].sort((a, b) => a.title.localeCompare(b.title));
    if (sort === "words") l = [...l].sort((a, b) => b.word_count - a.word_count);
    return l;
  }, [docs, q, cat, sort, favOnly]);

  return (
    <AppShell>
      <PageHeader title="Mes documents" />
      <div className="mx-auto max-w-6xl space-y-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input className="pl-9" placeholder="Rechercher un titre ou un tag…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="h-9 rounded-md border bg-card px-2 text-sm" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="all">Toutes catégories</option>
            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <select className="h-9 rounded-md border bg-card px-2 text-sm" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="recent">Plus récents</option><option value="title">Titre</option><option value="words">Nombre de mots</option>
          </select>
          <Button variant={favOnly ? "default" : "outline"} size="sm" onClick={() => setFavOnly(!favOnly)}><Star className="h-4 w-4" /> Favoris</Button>
          <Button onClick={create}><Plus className="h-4 w-4" /> Nouveau document</Button>
        </div>
        {docs === null ? <p className="text-muted-foreground">Chargement…</p> : list.length === 0 ? (
          <div className="rounded-xl bg-slate-50 p-6 text-center">
            <FileText className="mx-auto h-6 w-6 text-muted-foreground" />
            <p className="mt-3 font-semibold">Aucun document pour le moment.</p>
            <Button className="mt-4" onClick={create}><Plus className="h-4 w-4" /> Créer mon premier document</Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((d) => (
              <article key={d.id} role="button" tabIndex={0} onClick={() => nav({ to: "/lecteur/$id", params: { id: d.id } })} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); nav({ to: "/lecteur/$id", params: { id: d.id } }); } }} className="flex min-h-[76px] cursor-pointer items-center gap-2.5 rounded-xl bg-white px-3 py-2 shadow-sm transition-colors hover:bg-slate-50">
                <Link to="/lecteur/$id" params={{ id: d.id }} aria-label={`Ouvrir ${d.title}`} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
                  <DocumentFormatIcon format={getStoredDocumentFormat(d.title)} className="h-10 w-10 rounded-lg" />
                </Link>
                <Link to="/lecteur/$id" params={{ id: d.id }} className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-slate-900">{d.title}</p>
                  <p className="truncate text-[11px] text-slate-500">
                    {CATEGORIES.find((c) => c.id === d.category)?.label ?? d.category ?? "Général"} · {d.word_count} mots · {new Date(d.updated_at).toLocaleDateString("fr-FR")}
                  </p>
                  {d.tags.length > 0 && <p className="truncate text-[10px] text-slate-400">{d.tags.map((t) => "#" + t).join(" ")}</p>}
                </Link>
                <HomeDocActions doc={{ id: d.id, title: d.title }} onOpen={() => nav({ to: "/lecteur/$id", params: { id: d.id } })} onChanged={() => void load()} />
              </article>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
