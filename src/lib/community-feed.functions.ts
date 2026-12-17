import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Fil Découvrir : renvoie seulement les champs publics, jamais les identifiants des membres. */
export const getCommunityFeed = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const supabase = context.supabase as any;
    const [posts, comments, likes, resourceComments, resourceLikes] = await Promise.all([
      supabase.rpc("bersa_community_feed_posts"),
      supabase.rpc("bersa_community_feed_comments"),
      supabase.rpc("bersa_community_like_counts"),
      supabase.rpc("bersa_resource_comments"),
      supabase.rpc("bersa_resource_like_counts"),
    ]);
    if (posts.error) throw new Error("Impossible de charger les publications");
    if (comments.error) throw new Error("Impossible de charger les commentaires");
    if (likes.error) throw new Error("Impossible de charger les réactions");
    if (resourceComments.error) throw new Error("Impossible de charger les commentaires des ressources");
    if (resourceLikes.error) throw new Error("Impossible de charger les réactions des ressources");

    const likeCounts = new Map<string, number>(
      (likes.data ?? []).map((like: any) => [like.post_id, Number(like.likes_count)]),
    );
    const signMedia = async (path: string | null) => {
      if (!path) return null;
      if (/^https?:\/\//i.test(path)) return path;
      const { data, error } = await supabase.storage.from("community").createSignedUrl(path, 300);
      return error ? null : data?.signedUrl ?? null;
    };
    const publicPosts = await Promise.all((posts.data ?? []).map(async (post: any) => ({
      ...post,
      media_url: await signMedia(post.media_url),
      video_url: await signMedia(post.video_url),
      likes_count: likeCounts.get(post.id) ?? 0,
    })));
    return {
      posts: publicPosts,
      comments: comments.data ?? [],
      resourceComments: resourceComments.data ?? [],
      resourceLikeCounts: resourceLikes.data ?? [],
    };
  });
