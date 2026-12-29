import { useState, useRef, useEffect, type ComponentType } from "react";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import {
  Search,
  Menu,
  BrainCircuit,
  User,
  FileBadge,
  Briefcase,
  Scale,
  BarChart3,
  Home as HomeIcon,
  FileText,
  GraduationCap,
  Compass,
  Star,
  Plus,
  PenLine,
  BookOpen,
  Award,
  Files,
  ShieldAlert,
  CreditCard,
  Settings,
  ShieldCheck,
  LogOut,
  ChevronRight,
  Upload,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { HomeDocActions } from "@/components/HomeDocActions";
import { getDocumentFormat, getStoredDocumentFormat, getDocumentType, type DocumentFormat, DocumentFormatIcon, DocumentTypeIcon } from "@/lib/document-format";
import { signedCommunity } from "@/lib/community";
import { homeCards, TEMPLATE_DOMAINS, templateDomain } from "@/lib/home-catalog";

interface TemplateItem {
  id: string;
  label: string;
  icon: typeof FileBadge;
  badge?: "Nouveau" | "Premium" | undefined;
  badgeColor?: string;
  prompt: string;
  content?: string | null;
}

const PANEL_BANDS: Record<string, string> = { lettre: "Lettres administratives", business: "Business Plan Pro", juridique: "Documents juridiques" };

const TEMPLATES: TemplateItem[] = [
  {
    id: "lettre",
    label: "Lettre Administrative",
    icon: FileBadge,
    prompt: "Rédige une lettre administrative officielle respectant les normes professionnelles.",
  },
    {
    id: "cv",
    label: "Modèles de CV Pro",
    icon: Briefcase,
    prompt: "Conçois un CV moderne et percutant dans le Studio CV BERSA.",
  },
  {
    id: "juridique",
    label: "Documents juridiques",
    icon: Scale,
    badge: "Nouveau",
    badgeColor: "bg-muted",
    prompt: "Rédige un document juridique formel conforme au droit applicable.",
  },
  {
    id: "business",
    label: "Business Plan",
    icon: BarChart3,
    badge: "Premium",
    badgeColor: "bg-muted text-foreground",
    prompt: "Élabore un plan d'affaires structuré : résumé opérationnel, analyse marché et prévisions.",
  },
];

interface RecentDoc {
  id: string;
  title: string;
  date: string;
  size: string;
  content?: string | null;
  type: DocumentFormat;
  category?: string;
}

export function Home({ catalog = false }: { catalog?: boolean }) {
  const navigate = useNavigate();
  const router = useRouter();
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState("");
  const [domain, setDomain] = useState("Tous");
  const [avatar, setAvatar] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setAvatar("");
    if (user) void supabase.from("profiles").select("avatar_url").eq("id", user.id).single().then(async ({ data }) => {
      if (!data?.avatar_url) return;
      try { const url = /^https:\/\//.test(data.avatar_url) ? data.avatar_url : await signedCommunity(data.avatar_url); if (active) setAvatar(url); } catch {}
    });
    return () => { active = false; };
  }, [user]);
  const [activeTab, setActiveTab] = useState<"recents" | "appareil">("recents");
  const [filesList, setFilesList] = useState<RecentDoc[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [templates, setTemplates] = useState<TemplateItem[]>(TEMPLATES);
  const [letterTemplates, setLetterTemplates] = useState<TemplateItem[]>([]);
  const [letterTemplateIds, setLetterTemplateIds] = useState<Set<string>>(() => new Set());
  const [cvSlides, setCvSlides] = useState<string[]>([]);
  const [letterSlides, setLetterSlides] = useState<string[]>([]);
  const [docSlides, setDocSlides] = useState<{ business: string[]; juridique: string[] }>({ business: [], juridique: [] });
  const [PreviewComponent, setPreviewComponent] = useState<ComponentType<{ compact?: boolean; html: string }> | null>(null);
  const [cvSlideIndex, setCvSlideIndex] = useState(0);
  const [cvSlideInterval, setCvSlideInterval] = useState(6000);
  const [docSlide, setDocSlide] = useState(0);

  // Charger les catalogues et aperçus riches après le premier affichage.
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void Promise.all([
        import("@/lib/cv-templates"),
        import("@/lib/cv-catalog"),
        import("@/components/CvPreview"),
        import("@/lib/letter-templates"),
        import("@/lib/doc-templates"),
      ]).then(([cv, cvCatalog, preview, letters, docs]) => {
        if (cancelled) return;
        setPreviewComponent(() => preview.CvPreview);
        setCvSlideInterval(cvCatalog.CV_SLIDE_INTERVAL);
        setCvSlides(cvCatalog.HOME_CV_TEMPLATES.map(t => cv.renderCvHtml(t, cv.sampleCvFor(t))));
        setLetterSlides(letters.LETTER_TEMPLATES.slice(0, 8).map(t => letters.letterSheet(t.html)));
        setDocSlides({
          business: docs.DOC_TEMPLATES.filter(t => t.cat === "business").map(t => letters.letterSheet(t.html)),
          juridique: docs.DOC_TEMPLATES.filter(t => t.cat === "juridique").map(t => letters.letterSheet(t.html)),
        });
        setLetterTemplates(letters.LETTER_TEMPLATES.map(l => ({
          id: l.id, label: l.label, icon: FileBadge, prompt: letters.letterPrompt(l), content: l.html,
        })));
        setLetterTemplateIds(new Set(letters.LETTER_TEMPLATES.map(l => l.id)));
      }).catch(() => {
        // Les cartes de base restent disponibles si les aperçus ne chargent pas.
      });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (cvSlides.length < 2) return;
    const timer = window.setInterval(() => setCvSlideIndex(prev => (prev + 1) % cvSlides.length), cvSlideInterval);
    return () => window.clearInterval(timer);
  }, [cvSlides.length, cvSlideInterval]);
  useEffect(() => {
    const timer = window.setInterval(() => setDocSlide(i => i + 1), 6000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    void supabase.from("document_templates").select("id, title, badge, prompt, content_html").eq("published", true).order("created_at").then(({ data }) => {
      if (!data?.length) return;
      setTemplates(data.map((t): TemplateItem => ({
        id: t.id, label: t.title, icon: FileBadge, prompt: t.prompt, content: t.content_html,
        badge: t.badge === "Nouveau" || t.badge === "Premium" ? (t.badge as "Nouveau" | "Premium") : undefined,
        badgeColor: t.badge === "Premium" ? "bg-muted text-foreground" : "bg-muted",
      })));
    });
  }, []);

  const isAdmin = user?.email?.toLowerCase() === "dieudonnedjoma@gmail.com";

  // Chargement des documents réels de l'utilisateur (mémoires, documents Word, CV)
  useEffect(() => {
    async function loadUserDocs() {
      if (!user) { setFilesList([]); return; }
      const key = `bersa_recent_v3_${user.id}`;
      try { const cached = JSON.parse(sessionStorage.getItem(key) || "[]") as RecentDoc[]; setFilesList(cached.map((item) => ({ id: item.id, title: item.title, date: item.date, size: item.size, ...(item.category ? { category: item.category } : {}), type: getStoredDocumentFormat(item.title || "") }))); } catch {}

      try {
        const { data } = await supabase
          .from("user_docs")
          .select("id, title, category, updated_at")
          .eq("user_id", user.id)
          .order("updated_at", { ascending: false });

        if (data) {
          const mapped: RecentDoc[] = data.map((doc) => ({
            id: doc.id,
            title: doc.title || "Document sans titre",
            date: new Date(doc.updated_at).toLocaleDateString("fr-FR", {
              day: "numeric",
              month: "short",
            }),
            size: doc.category === "cv" ? "Curriculum Vitae" : doc.category === "academic" ? "Document académique" : "Document texte",
            ...(doc.category ? { category: doc.category } : {}),
            type: getStoredDocumentFormat(doc.title || ""),
          }));
          setFilesList(mapped);
          sessionStorage.setItem(key, JSON.stringify(mapped));
        }
      } catch {
        // En cas d'erreur de réseau, conserve l'affichage local
      }
    }
    void loadUserDocs();
  }, [user, refresh]);
  
  // Ouverture d'un modèle : transmet l'instruction à l'Atelier
  const handleOpenTemplate = (tmpl: TemplateItem) => {
    if (tmpl.id === "cv") { navigate({ to: "/cv-studio" }); return; }
    if (tmpl.id === "business" || tmpl.id === "juridique") { navigate({ to: "/modeles-pro", search: { cat: tmpl.id } }); return; }
    if (tmpl.id === "lettre" || letterTemplateIds.has(tmpl.id)) { navigate({ to: "/lettres" }); return; }
    if (tmpl.content && tmpl.prompt) sessionStorage.setItem("bersa-assistant-prompt", tmpl.prompt);
    if (tmpl.content) {
      sessionStorage.setItem("bersa-document-html", tmpl.content);
      sessionStorage.setItem("bersa-document-title", tmpl.label);
    } else { sessionStorage.setItem("bersa-assistant-prompt", tmpl.prompt); }
    navigate({ to: "/redaction" });
  };

  // Ouverture d'un document existant dans l'Atelier
  const handleOpenDoc = (file: RecentDoc) => {
    navigate({ to: "/lecteur/$id", params: { id: file.id } });
  };

  // Import de fichier depuis l'appareil
  const handleDeviceImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    // Le parseur DOCX/PDF est chargé uniquement après le choix d'un fichier.
    const { queueDocumentFile } = await import("@/lib/document-import");
    queueDocumentFile(file);
    void navigate({ to: "/redaction" });
  };

  const orderedTemplates = [...templates, ...letterTemplates].sort((a,b) => TEMPLATE_DOMAINS.indexOf(templateDomain(a.label)) - TEMPLATE_DOMAINS.indexOf(templateDomain(b.label)));
  const matchingTemplates = orderedTemplates.filter(t => t.label.toLowerCase().includes(searchQuery.toLowerCase()) && (domain === "Tous" || templateDomain(t.label) === domain));
  const displayedTemplates = catalog ? matchingTemplates : homeCards(matchingTemplates.filter(t => !letterTemplateIds.has(t.id)));
  const filteredFiles = filesList.filter((f) =>
    f.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="min-h-screen w-full min-w-0 bg-card text-foreground font-sans pb-32 max-w-md md:max-w-4xl mx-auto relative select-none">
      {/* 1. EN-TÊTE AVEC LOGO OFFICIEL BERSA */}
      <header className="px-3 pt-3 pb-2 flex items-center gap-2">
        <Link to="/" className="flex items-center gap-2 shrink-0">
          <img
            src="/logo.png"
            alt="Logo officiel BERSA"
            className="w-9 h-9 object-contain rounded-lg shadow-xs"
          />
          <div className="flex w-[64px] flex-col leading-tight">
            <span className="text-foreground font-extrabold text-[18px] tracking-normal">
              BERSA
            </span>
            <span className="text-muted-foreground text-[7px] font-medium -mt-0.5 whitespace-nowrap">
              Berceau du savoir
            </span>
          </div>
        </Link>

        {/* Barre de recherche pilule */}
        <div className="flex-1 min-w-0 relative">
          <div className="flex items-center bg-muted rounded-full px-3 py-2 text-xs text-muted-foreground gap-1.5 border border-transparent focus-within:border-[#0A84FF] focus-within:bg-card transition-all">
            <Search className="w-4 h-4 text-muted-foreground shrink-0" />
            <input
              type="search"
              aria-label="Rechercher documents et modèles"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher…"
              className="bg-transparent border-none outline-none w-full text-xs text-foreground placeholder:text-muted-foreground"
            />
            {searchQuery && <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" aria-label="Effacer la recherche" onClick={() => setSearchQuery("")}><X className="h-4 w-4" /></Button>}
          </div>
        </div>

        {/* Avatar + Menu Hamburger */}
        <div className="flex items-center gap-1.5 shrink-0">
          <Link
            to="/profil"
            className="w-9 h-9 shrink-0 rounded-full bg-muted border border-border flex items-center justify-center text-muted-foreground hover:bg-muted transition-colors"
            title="Mon profil"
          >
            {avatar ? <img src={avatar} alt="Votre photo de profil" className="h-full w-full rounded-full object-cover" onError={() => setAvatar("")} /> : <User className="w-5 h-5 text-muted-foreground" />}
          </Link>

          {/* Menu principal à 3 traits */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9 bg-transparent p-1.5 text-foreground hover:bg-muted rounded-lg transition-colors"
                aria-label="Menu principal"
              >
                <Menu className="w-6 h-6 stroke-[2.2]" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60 p-1.5 font-sans z-50">
              <DropdownMenuLabel className="text-xs text-muted-foreground uppercase px-2 py-1">
                Navigation BERSA
              </DropdownMenuLabel>
              <DropdownMenuItem asChild>
                <Link to="/redaction" className="flex items-center gap-2.5 py-2 cursor-pointer font-medium">
                  <PenLine className="h-4 w-4 text-foreground" />
                  <span>Atelier de rédaction</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/formations" className="flex items-center gap-2.5 py-2 cursor-pointer font-medium">
                  <GraduationCap className="h-4 w-4 text-muted-foreground" />
                  <span>Formations</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/bibliotheque" className="flex items-center gap-2.5 py-2 cursor-pointer font-medium">
                  <BookOpen className="h-4 w-4 text-muted-foreground" />
                  <span>Bibliothèque</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/opportunites" className="flex items-center gap-2.5 py-2 cursor-pointer font-medium">
                  <Award className="h-4 w-4 text-muted-foreground" />
                  <span>Opportunités</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/documents" className="flex items-center gap-2.5 py-2 cursor-pointer font-medium">
                  <Files className="h-4 w-4 text-muted-foreground" />
                  <span>Mes documents</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/anti-plagiat" className="flex items-center gap-2.5 py-2 cursor-pointer font-medium">
                  <ShieldAlert className="h-4 w-4 text-muted-foreground" />
                  <span>Anti-plagiat</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/bersa-ai" className="flex items-center gap-2.5 py-2 cursor-pointer font-bold text-blue-950 bg-blue-50 rounded-md">
                  <BrainCircuit className="h-4 w-4 text-blue-900" />
                  <span>BERSA AI</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/abonnements" className="flex items-center gap-2.5 py-2 cursor-pointer font-medium">
                  <CreditCard className="h-4 w-4 text-muted-foreground" />
                  <span>Abonnements</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/parametres" className="flex items-center gap-2.5 py-2 cursor-pointer font-medium">
                  <Settings className="h-4 w-4 text-muted-foreground" />
                  <span>Paramètres</span>
                </Link>
              </DropdownMenuItem>

              {isAdmin && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link
                      to="/gestion"
                      className="flex items-center gap-2.5 py-2 cursor-pointer font-bold text-muted-foreground bg-muted rounded"
                    >
                      <ShieldCheck className="h-4 w-4 text-muted-foreground" />
                      <span>Espace de gestion</span>
                    </Link>
                  </DropdownMenuItem>
                </>
              )}

              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={async () => {
                  await supabase.auth.signOut();
                  navigate({ to: "/" });
                }}
                className="flex items-center gap-2.5 py-2 cursor-pointer text-muted-foreground"
              >
                <LogOut className="h-4 w-4" />
                <span>Se déconnecter</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <section className="px-4 mt-3">
        <div className="flex items-start justify-between gap-2 mb-2">
          <h2 className="min-w-0 text-foreground font-bold text-base leading-tight">Modèles de documents et affiches</h2>
          <Link to={catalog ? "/" : "/modeles"} className="shrink-0 text-primary font-semibold text-sm flex items-center">{catalog ? "Accueil" : "Voir tout"}<ChevronRight className="w-4 h-4" /></Link>
        </div>
        {catalog && <div className="mb-4 flex gap-2 overflow-x-auto pb-2">{["Tous", ...TEMPLATE_DOMAINS].map(d => <Button key={d} size="sm" variant={domain === d ? "default" : "outline"} className="shrink-0" onClick={() => setDomain(d)}>{d}</Button>)}</div>}
          <div className={catalog ? "grid grid-cols-2 gap-3 sm:grid-cols-4" : "flex gap-2 overflow-x-auto overscroll-x-contain snap-x snap-mandatory pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"}>
          {displayedTemplates.map(tmpl => {
            const Icon = tmpl.icon;
            return (
              <Button
                key={tmpl.id}
                variant="ghost"
                onClick={() => handleOpenTemplate(tmpl)}
                className={
                  (tmpl.id in PANEL_BANDS || tmpl.id === "cv")
                    ? (catalog ? "group relative h-[156px] min-w-0 overflow-hidden rounded-xl p-0 whitespace-normal bg-white shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col text-left" : "group relative h-[136px] w-[40%] min-w-[40%] max-w-[40%] shrink-0 snap-start overflow-hidden rounded-xl p-0 whitespace-normal bg-white shadow-sm hover:shadow-md transition-all flex flex-col text-left")
                    : (catalog ? "relative h-[132px] min-w-0 overflow-hidden flex flex-col justify-between items-start gap-1 rounded-xl p-2 whitespace-normal bg-gradient-to-br from-[#0A2342] via-[#0F325E] to-[#0A1D36] text-white shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all" : "relative h-[136px] w-[40%] min-w-[40%] max-w-[40%] shrink-0 snap-start overflow-hidden flex flex-col justify-between items-start gap-1 rounded-xl p-2 whitespace-normal bg-gradient-to-br from-[#0A2342] via-[#0F325E] to-[#0A1D36] text-white shadow-sm hover:shadow-md transition-all")
                }
              >
                {(tmpl.id === "cv" || tmpl.id in PANEL_BANDS) && <span className="absolute right-2 top-2 z-20 rounded-xl bg-white/95 p-0.5 shadow-md"><DocumentTypeIcon type={getDocumentType(tmpl.id + " " + tmpl.label)} className="h-8 w-8 rounded-lg" /></span>}
                {tmpl.id === "cv" ? (
                  <div className="relative size-full overflow-hidden bg-white pointer-events-none select-none">
                    {PreviewComponent && cvSlides.map((html, idx) => (
                      <div key={idx} className={`absolute inset-0 transition-opacity duration-1000 ${cvSlideIndex === idx ? "opacity-100" : "opacity-0"}`}>
                        <PreviewComponent compact html={html} />
                      </div>
                    ))}
                    <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-gradient-to-r from-primary to-primary/90 px-1 py-1">
                      <span className="whitespace-nowrap text-[9px] font-extrabold leading-tight tracking-tight text-primary-foreground">CV Folio Pro</span>
                      <span className="grid size-5 shrink-0 -rotate-12 place-items-center rounded-full bg-gold/20 text-[6px] font-black uppercase tracking-tight text-gold ring-1 ring-gold/60">Pro</span>
                    </div>
                  </div>
                ) : tmpl.id in PANEL_BANDS ? (
                  <div className="relative size-full overflow-hidden bg-white pointer-events-none select-none">
                    {PreviewComponent && (tmpl.id === "lettre" ? letterSlides : docSlides[tmpl.id as "business" | "juridique"]).map((html, idx, arr) => (
                      <div key={idx} className={`absolute inset-0 transition-opacity duration-1000 ${docSlide % arr.length === idx ? "opacity-100" : "opacity-0"}`}>
                        <PreviewComponent compact html={html} />
                      </div>
                    ))}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-r from-primary to-primary/90 px-1.5 py-1">
                      <span className="block text-center text-[9px] font-extrabold leading-tight tracking-tight text-primary-foreground">{PANEL_BANDS[tmpl.id]}</span>
                    </div>
                  </div>
                ) : (
                  <>
                    
                    <span className="absolute -right-3 -top-3 size-12 rounded-full bg-gradient-to-br from-gold/30 to-transparent pointer-events-none" />
                    <span className="grid size-9 place-items-center rounded-xl bg-white/10 ring-1 ring-gold/40 shadow-xs">
                      <Icon className="size-5 text-gold" />
                    </span>
                    <span className="w-full text-left text-[11px] font-bold leading-tight line-clamp-2 text-white">
                      {tmpl.label}
                    </span>
                    <span className="text-[8px] uppercase tracking-wider font-semibold text-gold/90">
                      {templateDomain(tmpl.label)}
                    </span>
                  </>
                 )}
              </Button>
            );
          })}
        </div>
    
        {!displayedTemplates.length && <p className="py-4 text-sm text-muted-foreground">Aucun modèle publié dans cette catégorie.</p>}
        {catalog && <Link to="/cv-studio" className="mt-4 inline-flex items-center gap-2 text-primary text-sm font-semibold"><Briefcase className="size-4" />Tous les modèles CV</Link>}
      </section>

      {/* 3. ONGLETS RÉCENTS / APPAREIL */}
      <section className="px-4 mt-4">
        <div className="flex items-center gap-2 mb-3">
          <Button
            type="button"
            onClick={() => setActiveTab("recents")}
            className={`px-6 py-2 rounded-full text-sm font-bold transition-all ${
              activeTab === "recents"
                ? "bg-[#0A84FF] text-white shadow-sm"
                : "bg-muted text-foreground hover:bg-muted/80"
            }`}
          >
            Récents
          </Button>
          <Button
            type="button"
            onClick={() => {
              setActiveTab("appareil");
              fileInputRef.current?.click();
            }}
            className={`px-6 py-2 rounded-full text-sm font-bold transition-all flex items-center gap-1.5 ${
              activeTab === "appareil"
                ? "bg-[#0A84FF] text-white shadow-sm"
                : "bg-muted text-foreground hover:bg-muted/80"
            }`}
                     >
            <Upload className="w-3.5 h-3.5" />
            Appareil
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".doc,.docx,.pdf,.txt,.md,.csv,.html,.htm,.png,.jpg,.jpeg,.webp"
            onChange={handleDeviceImport}
            className="hidden"
          />
        </div>

        {/* Liste des cartes fichiers */}
        <div className="space-y-2">
          {filteredFiles.length === 0 && <p className="py-4 text-sm text-muted-foreground">Aucun document récent.</p>}
          {filteredFiles.map((file) => (
            <div key={file.id} className="bg-card rounded-lg p-2 flex min-w-0 items-center gap-2 bg-muted/30 hover:bg-muted/50 transition-all">
              <Link to="/lecteur/$id" params={{ id: file.id }} aria-label={`Ouvrir ${file.title}`} className="shrink-0">
                <DocumentFormatIcon format={file.type} className="shrink-0" />
              </Link>
              <Link to="/lecteur/$id" params={{ id: file.id }} className="flex-1 min-w-0 text-left">
                <h3 className="font-bold text-foreground text-sm truncate w-full">{file.title}</h3>
                <p className="text-muted-foreground text-xs font-medium mt-0.5 truncate">{file.date} {file.size ? `• ${file.size}` : ""} • {file.type.toUpperCase()}</p>
              </Link>
              <HomeDocActions doc={file} onOpen={() => handleOpenDoc(file)} onChanged={() => setRefresh(n => n + 1)} />
            </div>
          ))}
        </div>
      </section>

      {/* 4. GROS BOUTON 3D FLOTTANT : + RÉDIGER */}
      <div className="fixed bottom-[86px] left-0 right-0 max-w-md md:max-w-4xl mx-auto flex justify-center px-0 z-40 pointer-events-none">
        <Button asChild
          className="pointer-events-auto w-fit min-w-0 h-[60px] px-6 rounded-full bg-gradient-to-b from-[#2B9BFF] via-[#0A84FF] to-[#0060C0] text-white font-extrabold text-lg flex items-center justify-center gap-1.5 shadow-[0_8px_18px_rgba(10,132,255,0.32)] active:scale-[0.98] transition-transform"
        >
          <Link to="/redaction" preload="intent" onPointerEnter={() => void router.preloadRoute({ to: "/redaction" })}>
            <Plus className="w-7 h-7 stroke-[3]" />
            <span>Rédiger</span>
          </Link>
        </Button>
      </div>    

      {/* 5. NAVIGATION INFÉRIEURE FIXE */}
      <nav className="fixed bottom-0 left-0 right-0 max-w-md md:max-w-4xl mx-auto bg-card border-t border-border h-[68px] px-2 flex items-center justify-around z-30 shadow-sm">
        <Link to="/" className="flex flex-col items-center justify-center gap-1 text-foreground w-12">
          <HomeIcon className="w-6 h-6 fill-primary" />
          <span className="text-[10px] font-bold">Accueil</span>
        </Link>
        <Link to="/documents" className="flex flex-col items-center justify-center gap-1 text-muted-foreground hover:text-foreground transition-colors w-12">
          <FileText className="w-6 h-6 stroke-[1.8]" />
          <span className="text-[10px] font-medium">Fichier</span>
        </Link>
        <Link to="/bibliotheque" className="flex flex-col items-center justify-center gap-1 text-muted-foreground hover:text-foreground transition-colors w-14">
          <BookOpen className="w-6 h-6 stroke-[1.8]" />
          <span className="text-[10px] font-medium">Bibliothèque</span>
        </Link>
        <Link to="/formations" className="flex flex-col items-center justify-center gap-1 text-muted-foreground hover:text-foreground transition-colors w-14">
          <GraduationCap className="w-6 h-6 stroke-[1.8]" />
          <span className="text-[10px] font-medium">Formation</span>
        </Link>
        <Link to="/opportunites" className="flex flex-col items-center justify-center gap-1 text-muted-foreground hover:text-foreground transition-colors w-16">
          <Award className="w-6 h-6 stroke-[1.8]" />
          <span className="text-[10px] font-medium truncate">Opportunités</span>
        </Link>
        <Link to="/accueil" className="flex flex-col items-center justify-center gap-1 text-muted-foreground hover:text-foreground transition-colors w-12">
          <Compass className="w-6 h-6 stroke-[1.8]" />
          <span className="text-[10px] font-medium">Découvrir</span>
        </Link>
      </nav>
    </div>
  );
}
