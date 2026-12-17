import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Fil Découvrir : renvoie seulement les champs publics, jamais les identifiants des membres. */
export const getCommunityFeed = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [posts, comments, likes] = await Promise.all([
      (supabaseAdmin.from("community_posts") as any)
        .select("id, user_id, author_name, author_avatar, author_subtitle, content, category, media_url, video_url, media_type, created_at")
        .order("created_at", { ascending: false })
        .limit(20),
      (supabaseAdmin.from("community_post_comments") as any)
        .select("id, post_id, author_name, comment_text, created_at")
        .order("created_at", { ascending: true })
        .limit(500),
      supabaseAdmin
        .from("community_post_likes")
        .select("post_id"),
    ]);
    if (posts.error) throw new Error("Impossible de charger les publications");
    if (comments.error) throw new Error("Impossible de charger les commentaires");
    if (likes.error) throw new Error("Impossible de charger les réactions");

    const likeCounts = new Map<string, number>();
    for (const like of likes.data ?? []) {
      likeCounts.set(like.post_id, (likeCounts.get(like.post_id) ?? 0) + 1);
    }
    const signMedia = async (path: string | null) => {
      if (!path) return null;
      if (/^https?:\/\//i.test(path)) return path;
      const { data, error } = await supabaseAdmin.storage.from("community").createSignedUrl(path, 300);
      return error ? null : data?.signedUrl ?? null;
    };
    const publicPosts = await Promise.all((posts.data ?? []).map(async (post: any) => {
      const { user_id, ...publicPost } = post;
      return {
        ...publicPost,
        is_owner: user_id === context.userId,
        media_url: await signMedia(post.media_url),
        video_url: await signMedia(post.video_url),
        likes_count: likeCounts.get(post.id) ?? 0,
      };
    }));
    return { posts: publicPosts, comments: comments.data ?? [] };
  });
