import { useState, useEffect, useMemo, useRef } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Search, Menu, Heart, MessageCircle, Share2, Bookmark, Plus,
  CheckCircle2, Home, GraduationCap, BookOpen, Briefcase, FileText,
  Send, Sparkles, Crown, ShieldCheck, User, Settings, Loader2,
  Copy, ShieldAlert, Bell, ImagePlus, Video, FileUp, X, Filter,
  TrendingUp, Users, ExternalLink, ThumbsUp
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { getCommunityFeed } from "@/lib/community-feed.functions";
import { signedCommunity, uploadCommunity } from "@/lib/community";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { HomeFeedPostCard, type FeedPost } from "@/components/HomeFeedPostCard";
import { toast } from "sonner";

export const FEED_CATEGORIES = [
  { id: "all", label: "Toutes les publications" },
  { id: "recherche", label: "Recherches scientifiques" },
  { id: "article", label: "Articles & Écrits" },
  { id: "formation", label: "Formations & Cours" },
  { id: "academique", label: "Publications académiques" },
  { id: "ressource", label: "Documents & PDF" },
  { id: "discussion", label: "Discussions" },
] as const;

export function HomeFeed() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Modal de publication
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [postCategory, setPostCategory] = useState<string>("discussion");
  const [newPostText, setNewPostText] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [fileType, setFileType] = useState<"image" | "video" | "pdf" | null>(null);
  const [isSubmittingPost, setIsSubmittingPost] = useState(false);

  // Suggestions latérales
  const [suggestedCourses, setSuggestedCourses] = useState<Array<{ id: string; title: string; domain: string }>>([]);

  const [profileMeta, setProfileMeta] = useState<{ first_name: string; last_name: string; research_domain: string | null; avatar_url: string | null } | null>(null);
  const [avatarUrl, setAvatarUrl] = useState("");
  const userMeta = (user?.user_metadata ?? {}) as Record<string, string | undefined>;
  const userFirstName = profileMeta?.first_name || userMeta["first_name"] || user?.email?.split("@")[0] || "Auteur";
  const userFullName =
    `${profileMeta?.first_name || userMeta["first_name"] || ""} ${profileMeta?.last_name || userMeta["last_name"] || ""}`.trim() ||
    user?.email?.split("@")[0] ||
    "Membre BERSA";

  // Le profil Supabase est la source unique de la photo et des informations affichées.
  useEffect(() => {
    let active = true;
    setAvatarUrl("");
    setProfileMeta(null);
    if (!user) return () => { active = false; };
    void supabase.from("profiles").select("first_name,last_name,research_domain,avatar_url").eq("id", user.id).maybeSingle()
      .then(async ({ data }) => {
        if (!active || !data) return;
        setProfileMeta(data);
        if (!data.avatar_url) return;
        try {
          const url = /^https?:\/\//i.test(data.avatar_url) ? data.avatar_url : await signedCommunity(data.avatar_url);
          if (active) setAvatarUrl(url);
        } catch { if (active) setAvatarUrl(""); }
      });
    return () => { active = false; };
  }, [user]);

  // Chargement des publications et des contenus BERSA
  const loadFeed = async () => {
    try {
      setLoadingPosts(true);
      const [feedRes, likesRes, favoritesRes, resourceLikesRes, coursesRes, booksRes] = await Promise.all([
        user ? getCommunityFeed().catch(() => ({ posts: [], comments: [], resourceComments: [], resourceLikeCounts: [] })) : Promise.resolve({ posts: [], comments: [], resourceComments: [], resourceLikeCounts: [] }),
        user ? (supabase.from("community_post_likes" as any) as any).select("post_id").eq("user_id", user.id) : Promise.resolve({ data: [] }),
        user ? (supabase.from("user_favorites" as any) as any).select("item_type,item_id").eq("user_id", user.id) : Promise.resolve({ data: [] }),
        user ? (supabase.from("user_resource_likes" as any) as any).select("resource_type,resource_id").eq("user_id", user.id) : Promise.resolve({ data: [] }),
        supabase.from("courses").select("id, title, domain").eq("status", "published").limit(4),
        supabase.from("books").select("id, title, author, domain, cover_path, summary").eq("status", "approved").limit(4),
      ]);

      setSuggestedCourses((coursesRes.data as any) || []);

      const userLikesSet = new Set((likesRes?.data || []).map((l: any) => l.post_id));
      const userFavoritesSet = new Set((favoritesRes?.data || []).map((item: any) => `${item.item_type}:${item.item_id}`));
      const userResourceLikesSet = new Set((resourceLikesRes?.data || []).map((item: any) => `${item.resource_type}:${item.resource_id}`));
      const resourceLikeCounts = new Map<string, number>(((feedRes.resourceLikeCounts as any[]) || []).map((item: any) => [`${item.resource_type}:${item.resource_id}`, Number(item.likes_count)]));
      const commentsByPost: Record<string, Array<{ id: string; authorName: string; text: string; time: string }>> = {};
      const resourceCommentsById: Record<string, Array<{ id: string; authorName: string; text: string; time: string }>> = {};
      
      ((feedRes.comments as any[]) || []).forEach((c: any) => {
        if (!commentsByPost[c.post_id]) commentsByPost[c.post_id] = [];
        commentsByPost[c.post_id]?.push({
          id: c.id,
          authorName: c.author_name || "Membre BERSA",
          text: c.comment_text,
          time: new Date(c.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }),
        });
      });

      ((feedRes.resourceComments as any[]) || []).forEach((comment: any) => {
        const key = `${comment.resource_type}-${comment.resource_id}`;
        if (!resourceCommentsById[key]) resourceCommentsById[key] = [];
        resourceCommentsById[key]?.push({
          id: comment.id,
          authorName: comment.author_name || "Membre BERSA",
          text: comment.comment_text,
          time: new Date(comment.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }),
        });
      });

      const list: FeedPost[] = [];

      // Publications des membres
      ((feedRes.posts as any[]) || []).forEach((p: any) => {
        list.push({
          id: p.id,
          isOwner: Boolean(p.is_owner),
          authorName: p.author_name || "Auteur BERSA",
          authorSubtitle: p.author_subtitle || "Membre chercheur",
          authorAvatar: p.author_avatar || undefined,
          isVerified: Boolean(p.author_subtitle?.includes("Officiel") || p.author_name?.includes("BERSA")),
          content: p.content,
          category: p.category || "discussion",
          mediaUrl: p.media_type === "image" ? p.media_url : undefined,
          videoUrl: p.media_type === "video" ? p.video_url : undefined,
          fileUrl: p.media_type === "pdf" ? p.media_url : undefined,
          likes: p.likes_count || 0,
          isLiked: userLikesSet.has(p.id),
          isSaved: userFavoritesSet.has(`community_post:${p.id}`),
          comments: commentsByPost[p.id] || [],
          date: new Date(p.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }),
        });
      });

      // Livres recommandés de la bibliothèque
      ((booksRes.data as any[]) || []).forEach((b: any) => {
        list.push({
          id: `book-${b.id}`,
          authorName: b.author || "Auteur BERSA",
          authorSubtitle: `Bibliothèque • ${b.domain || "Ouvrage scientifique"}`,
          isVerified: true,
          content: `${b.title}\n\n${b.summary || "Ouvrage disponible dans la Bibliothèque BERSA."}`,
          mediaUrl: b.cover_path || undefined,
          likes: resourceLikeCounts.get(`book:${b.id}`) ?? 0,
          isLiked: userResourceLikesSet.has(`book:${b.id}`),
          isSaved: userFavoritesSet.has(`book:${b.id}`),
          comments: resourceCommentsById[`book-${b.id}`] || [],
          category: "ressource",
          date: "Recommandé",
        });
      });

      setPosts(list);
    } catch (e) {
      console.error("Erreur de chargement du fil :", e);
    } finally {
      setLoadingPosts(false);
    }
  };

  useEffect(() => {
    void loadFeed();
  }, [user]);

  // Gestion du fichier sélectionné (Photo / Vidéo / PDF)
  const handleSelectFile = (e: React.ChangeEvent<HTMLInputElement>, forceType?: "image" | "video" | "pdf") => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 20 * 1024 * 1024) {
      toast.error("Le fichier dépasse la taille maximale autorisée (20 Mo).");
      return;
    }

    setSelectedFile(file);
    const determinedType = forceType || (file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : "pdf");
    setFileType(determinedType);

    if (determinedType === "image") {
      setFilePreview(URL.createObjectURL(file));
    } else {
      setFilePreview(file.name);
    }
  };

  const handleClearFile = () => {
    setSelectedFile(null);
    setFilePreview(null);
    setFileType(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // Publication d'un post avec téléversement Supabase Storage
  const handleCreatePost = async () => {
    if (!newPostText.trim() && !selectedFile) {
      toast.error("Veuillez saisir un texte ou joindre un fichier.");
      return;
    }
    if (!user) {
      toast.error("Veuillez vous connecter pour publier.");
      return;
    }

    setIsSubmittingPost(true);
    const toastId = toast.loading("Publication en cours...");
    try {
      let uploadedPath: string | null = null;
      if (selectedFile) uploadedPath = await uploadCommunity(user.id, selectedFile);

      const { data, error } = await (supabase.from("community_posts" as any) as any)
        .insert({
          id: crypto.randomUUID(),
          user_id: user.id,
          author_name: userFullName,
          author_subtitle: "Membre BERSA",
          author_avatar: avatarUrl || null,
          category: postCategory,
          content: newPostText.trim(),
          media_url: fileType === "video" ? null : uploadedPath,
          video_url: fileType === "video" ? uploadedPath : null,
          media_type: fileType,
        })
        .select()
        .single();

      if (error) throw error;

      toast.dismiss(toastId);
      toast.success("Votre publication est en ligne !");
      setPublishModalOpen(false);
      setNewPostText("");
      handleClearFile();
      void loadFeed();
    } catch (err: any) {
      toast.dismiss(toastId);
      toast.error("Erreur de publication : " + (err.message || "Réessayez"));
    } finally {
      setIsSubmittingPost(false);
    }
  };

  // Interactions sociales
  const handleLike = async (postId: string) => {
    if (!user) {
      toast.error("Connectez-vous pour aimer cette publication");
      return;
    }
    const currentPost = posts.find((post) => post.id === postId);
    if (!currentPost) return;
    const nextLiked = !currentPost.isLiked;
    try {
      let result: any;
      if (postId.startsWith("book-") || postId.startsWith("course-")) {
        const resourceType = postId.startsWith("book-") ? "book" : "course";
        const resourceId = postId.slice(resourceType === "book" ? 5 : 7);
        result = nextLiked
          ? await (supabase.from("user_resource_likes" as any) as any).insert({ user_id: user.id, resource_type: resourceType, resource_id: resourceId })
          : await (supabase.from("user_resource_likes" as any) as any).delete().eq("user_id", user.id).eq("resource_type", resourceType).eq("resource_id", resourceId);
      } else {
        result = nextLiked
          ? await (supabase.from("community_post_likes" as any) as any).insert({ post_id: postId, user_id: user.id })
          : await (supabase.from("community_post_likes" as any) as any).delete().eq("post_id", postId).eq("user_id", user.id);
      }
      if (result.error) throw result.error;
    } catch {
      toast.error("Votre réaction n'a pas été enregistrée. Réessayez.");
      return;
    }
    setPosts((prev) => prev.map((post) => post.id === postId
      ? { ...post, isLiked: nextLiked, likes: nextLiked ? post.likes + 1 : Math.max(0, post.likes - 1) }
      : post));
  };

  const handleSave = async (postId: string) => {
    if (!user) {
      toast.error("Connectez-vous pour enregistrer vos favoris.");
      return;
    }
    const currentPost = posts.find((post) => post.id === postId);
    if (!currentPost) return;
    const itemType = postId.startsWith("book-") ? "book" : postId.startsWith("course-") ? "course" : "community_post";
    const itemId = itemType === "book" ? postId.slice(5) : itemType === "course" ? postId.slice(7) : postId;
    const nextSaved = !currentPost.isSaved;
    try {
      const result = nextSaved
        ? await (supabase.from("user_favorites" as any) as any).insert({ user_id: user.id, item_type: itemType, item_id: itemId })
        : await (supabase.from("user_favorites" as any) as any).delete().eq("user_id", user.id).eq("item_type", itemType).eq("item_id", itemId);
      if (result.error) throw result.error;
      setPosts((prev) => prev.map((post) => post.id === postId ? { ...post, isSaved: nextSaved } : post));
      toast.success(nextSaved ? "Enregistré dans vos favoris" : "Retiré de vos favoris");
    } catch {
      toast.error("La modification de vos favoris n'a pas été enregistrée. Réessayez.");
    }
  };

  const handleDelete = async (postId: string) => {
    if (!confirm("Voulez-vous vraiment supprimer cette publication ?")) return;
    try {
      const { error } = await (supabase.from("community_posts" as any) as any).delete().eq("id", postId);
      if (error) throw error;
      setPosts((prev) => prev.filter((post) => post.id !== postId));
      toast.success("Publication supprimée.");
    } catch {
      toast.error("Impossible de supprimer la publication.");
    }
  };

  const handleAddComment = async (postId: string, text: string) => {
    if (!user) {
      toast.error("Connectez-vous pour commenter.");
      return;
    }
    const newComment = { id: `c-${Date.now()}`, authorName: userFullName, text, time: "À l'instant" };
    try {
      let result: any;
      if (postId.startsWith("book-") || postId.startsWith("course-")) {
        const resourceType = postId.startsWith("book-") ? "book" : "course";
        const resourceId = postId.slice(resourceType === "book" ? 5 : 7);
        result = await (supabase.from("user_resource_comments" as any) as any).insert({
          user_id: user.id,
          resource_type: resourceType,
          resource_id: resourceId,
          author_name: userFullName,
          comment_text: text,
        });
      } else {
        result = await (supabase.from("community_post_comments" as any) as any).insert({
          post_id: postId,
          user_id: user.id,
          author_name: userFullName,
          comment_text: text,
        });
      }
      if (result.error) throw result.error;
    } catch {
      toast.error("Votre commentaire n'a pas été enregistré. Réessayez.");
      return;
    }
    setPosts((prev) => prev.map((post) => (post.id === postId ? { ...post, comments: [newComment, ...post.comments] } : post)));
    toast.success("Commentaire publié !");
  };

  const filteredPosts = useMemo(() => {
    return posts.filter((p) => {
      if (activeCategory !== "all" && p.category !== activeCategory) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return p.content.toLowerCase().includes(q) || p.authorName.toLowerCase().includes(q);
      }
      return true;
    });
  }, [posts, searchQuery, activeCategory]);
  return (
    <AuthGate>
      <div className="min-h-screen bg-white">
        {/* En-tête BERSA Découvrir */}
        <header className="sticky top-0 z-40 border-b border-slate-100 bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-7xl items-center justify-between px-3 sm:px-6 h-14 gap-3">
            <Link to="/" className="flex items-center gap-2 shrink-0">
              <img src="/logo.png" alt="Logo BERSA" className="h-9 w-9 rounded-xl object-contain shadow-xs bg-white p-0.5" />
              <div className="hidden sm:block">
                <span className="font-display font-bold text-base text-[#0a192f]">BERSA</span>
                <span className="text-[10px] block text-primary font-medium tracking-wide">DÉCOUVRIR</span>
              </div>
            </Link>

            {/* Barre de recherche centrale */}
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher..."
                className="h-9 pl-9 text-xs bg-slate-50 border-0 rounded-full focus:bg-white"
              />
              {searchQuery && (
                <button onClick={() => setSearchQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Actions rapides utilisateur */}
            <div className="flex items-center gap-2 shrink-0">
              <Link to="/redaction" className="hidden md:inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20 transition">
                <FileText className="h-3.5 w-3.5" /> Atelier Rédaction
              </Link>
              <Link to="/profil" className="flex items-center justify-center h-8 w-8 rounded-full border border-slate-200 bg-blue-50 text-blue-900 font-bold text-xs overflow-hidden">
                {avatarUrl ? <img src={avatarUrl} alt={userFullName} className="h-full w-full object-cover" /> : (userFirstName ?? "A").charAt(0).toUpperCase()}
              </Link>
            </div>
          </div>
        </header>

        {/* Structure 3 Colonnes Responsive */}
        <div className="mx-auto max-w-7xl px-3 sm:px-6 py-3">
          <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr_300px] gap-3 items-start">
            
            {/* COLONNE GAUCHE : Profil & Raccourcis professionnels */}
            <aside className="hidden lg:block space-y-3 sticky top-20">
              <div className="rounded-2xl bg-white p-4 text-center">
                <Link to="/profil" aria-label="Voir et modifier mon profil" className="mx-auto mb-2.5 block h-16 w-16 overflow-hidden rounded-full border-2 border-primary/20 bg-blue-100 text-lg font-bold text-blue-900">
                  {avatarUrl ? <img src={avatarUrl} alt={userFullName} className="h-full w-full object-cover" /> : <span className="flex h-full w-full items-center justify-center">{(userFirstName ?? "A").charAt(0).toUpperCase()}</span>}
                </Link>
                <h3 className="font-bold text-sm text-slate-900 truncate">{userFullName}</h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">{profileMeta?.research_domain || userMeta["research_domain"] || "Membre BERSA"}</p>
                <div className="mt-3 pt-3  flex justify-around text-xs">
                  <div className="text-center">
                    <span className="block font-bold text-slate-900">{posts.filter((p) => p.userId === user?.id).length}</span>
                    <span className="text-[10px] text-slate-500">Publications</span>
                  </div>
                  <div className="text-center">
                    <span className="block font-bold text-slate-900">{posts.filter((p) => p.isSaved).length}</span>
                    <span className="text-[10px] text-slate-500">Favoris</span>
                  </div>
                </div>
                <Link to="/profil" className="mt-3 block w-full rounded-lg bg-slate-100 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 transition">
                  Voir mon profil
                </Link>
              </div>

              <div className="rounded-2xl bg-white p-3 space-y-1 text-xs">
                <div className="font-semibold text-slate-500 text-[11px] px-2 py-1 uppercase tracking-wider">Raccourcis BERSA</div>
                <Link to="/redaction" className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-slate-100 font-medium">
                  <FileText className="h-4 w-4 text-blue-600" /> Atelier de Rédaction A4
                </Link>
                <Link to="/bibliotheque" className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-slate-100 font-medium">
                  <BookOpen className="h-4 w-4 text-teal-600" /> Bibliothèque d'ouvrages
                </Link>
                <Link to="/formations" className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-slate-100 font-medium">
                  <GraduationCap className="h-4 w-4 text-emerald-600" /> Formations certifiantes
                </Link>
                <Link to="/anti-plagiat" className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-slate-100 font-medium">
                  <ShieldAlert className="h-4 w-4 text-amber-600" /> Détecteur Anti-plagiat
                </Link>
              </div>
            </aside>

            {/* COLONNE CENTRALE : Fil d'actualité & Publications */}
            <main className="min-w-0 space-y-3">
              {/* Boîte de publication unique Facebook/LinkedIn */}
              <div className="rounded-2xl bg-white p-3.5">
                <div className="flex items-center gap-3">
                  <Link to="/profil" aria-label="Voir et modifier mon profil" className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-blue-100 text-xs font-bold text-blue-900">
                    {avatarUrl ? <img src={avatarUrl} alt={userFullName} className="h-full w-full object-cover" /> : <span className="flex h-full w-full items-center justify-center">{(userFirstName ?? "A").charAt(0).toUpperCase()}</span>}
                  </Link>
                  <button
                    type="button"
                    onClick={() => setPublishModalOpen(true)}
                    className="flex-1 rounded-full bg-slate-100 px-4 py-2.5 text-left text-xs text-slate-500 hover:bg-slate-200/80 transition truncate font-medium"
                  >
                    Partager une publication, {userFirstName} ?
                  </button>
                </div>
                <div className="mt-3 flex items-center justify-around  pt-2 text-xs text-slate-600">
                  <button onClick={() => { setPostCategory("article"); setPublishModalOpen(true); }} className="flex items-center gap-1.5 hover:text-blue-600 font-medium transition">
                    ✍️ Texte
                  </button>
                  <button onClick={() => { setPostCategory("ressource"); setPublishModalOpen(true); }} className="flex items-center gap-1.5 hover:text-emerald-600 font-medium transition">
                    📷 Photo
                  </button>
                  <button onClick={() => { setPostCategory("recherche"); setPublishModalOpen(true); }} className="flex items-center gap-1.5 hover:text-red-600 font-medium transition">
                    🎥 Vidéo
                  </button>
                  <button onClick={() => { setPostCategory("academique"); setPublishModalOpen(true); }} className="flex items-center gap-1.5 hover:text-amber-600 font-medium transition">
                    📄 Document PDF
                  </button>
                </div>
              </div>

              {/* Barre de filtres par catégories */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs no-scrollbar">
                {FEED_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() => setActiveCategory(cat.id)}
                    className={`shrink-0 rounded-full px-3 py-1 font-medium transition ${
                      activeCategory === cat.id ? "bg-primary text-primary-foreground shadow-xs" : "bg-white text-slate-600 hover:bg-slate-200/70 border border-slate-200"
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {/* Flux des publications */}
              {loadingPosts ? (
                <div className="py-16 text-center text-slate-400 text-xs flex flex-col items-center gap-2">
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                  Chargement…
                </div>
              ) : filteredPosts.length === 0 ? (
                <div className="rounded-2xl bg-white p-8 text-center text-slate-500 text-xs">
                  Aucune publication trouvée dans cette catégorie.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredPosts.map((post) => (
                    <HomeFeedPostCard
                      key={post.id}
                      post={post}
                      currentUserId={user?.id || ""}
                      onLike={handleLike}
                      onSave={handleSave}
                      onDelete={handleDelete}
                      onEdit={() => toast.info("Modification ouverte")}
                      onAddComment={handleAddComment}
                    />
                  ))}
                </div>
              )}
            </main>

            {/* COLONNE DROITE : Suggestions de membres & Formations */}
            <aside className="hidden lg:block space-y-3.5 sticky top-20">
              <div className="rounded-2xl bg-white p-4">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
                    <Users className="h-4 w-4 text-primary" /> Membres de BERSA
                  </h4>
                  <Link to="/profil" className="text-[11px] text-primary hover:underline font-medium">Voir mon profil</Link>
                </div>
                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="h-8 w-8 rounded-full bg-slate-100 text-primary font-bold flex items-center justify-center shrink-0">D</div>
                      <div className="min-w-0">
                        <div className="font-semibold truncate text-slate-900">Dr. Dieudonné Djoma</div>
                        <div className="text-[10px] text-slate-500 truncate">Fondateur & Directeur</div>
                      </div>
                    </div>
                    <Button size="sm" variant="outline" className="h-7 text-[11px] px-2" onClick={() => toast.success("Vous suivez ce membre")}>Suivre</Button>
                  </div>
                </div>
              </div>

              {suggestedCourses.length > 0 && (
                <div className="rounded-2xl bg-white p-4">
                  <h4 className="font-bold text-xs text-slate-900 mb-2.5 flex items-center gap-1.5">
                    <GraduationCap className="h-4 w-4 text-emerald-600" /> Formations à la une
                  </h4>
                  <div className="space-y-2 text-xs">
                    {suggestedCourses.map((c) => (
                      <Link key={c.id} to="/formations" className="block px-2 py-2 rounded-lg hover:bg-slate-50">
                        <div className="font-semibold text-slate-900 truncate">{c.title}</div>
                        <div className="text-[10px] text-slate-500 truncate">{c.domain}</div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </aside>

          </div>
        </div>

        {/* Modal de création de publication */}
        <Dialog open={publishModalOpen} onOpenChange={setPublishModalOpen}>
          <DialogContent className="sm:max-w-lg p-5">
            <DialogHeader>
              <DialogTitle className="text-sm font-bold">Créer une publication</DialogTitle>
            </DialogHeader>

            <div className="space-y-3 pt-2">
              <div className="flex items-center gap-2">
                <select
                  value={postCategory}
                  onChange={(e) => setPostCategory(e.target.value)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 font-medium"
                >
                  <option value="discussion">💬 Discussion</option>
                  <option value="recherche">🔬 Recherche scientifique</option>
                  <option value="article">✍️ Article & Écrit</option>
                  <option value="academique">🎓 Publication académique</option>
                  <option value="ressource">📄 Document & PDF</option>
                </select>
              </div>

              <Textarea
                value={newPostText}
                onChange={(e) => setNewPostText(e.target.value)}
                placeholder="De quoi souhaitez-vous parler avec la communauté ?"
                rows={4}
                className="text-xs resize-none"
              />

              {filePreview && (
                <div className="relative rounded-lg border border-slate-200 p-2 bg-slate-50">
                  <button onClick={handleClearFile} className="absolute right-2 top-2 rounded-full bg-slate-800 text-white p-1 hover:bg-black">
                    <X className="h-3 w-3" />
                  </button>
                  {fileType === "image" ? (
                    <img src={filePreview} alt="Aperçu" className="max-h-48 rounded object-contain mx-auto" />
                  ) : (
                    <div className="text-xs font-semibold text-slate-700 p-2">📄 Fichier joint : {filePreview}</div>
                  )}
                </div>
              )}

              <input ref={fileInputRef} type="file" accept="image/*,video/*,.pdf" className="hidden" onChange={(e) => handleSelectFile(e)} />

              <div className="flex items-center justify-between  pt-3">
                <div className="flex gap-1.5">
                  <Button size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => fileInputRef.current?.click()}>
                    <ImagePlus className="h-4 w-4 mr-1 text-emerald-600" /> Photo
                  </Button>
                  <Button size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => fileInputRef.current?.click()}>
                    <FileUp className="h-4 w-4 mr-1 text-amber-600" /> PDF
                  </Button>
                </div>
                <Button size="sm" disabled={isSubmittingPost || (!newPostText.trim() && !selectedFile)} onClick={handleCreatePost} className="h-8 px-4 text-xs font-bold">
                  {isSubmittingPost ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Send className="h-3.5 w-3.5 mr-1" />} Publier
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

      </div>
    </AuthGate>
  );
      }
            
                                                          
