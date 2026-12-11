-- Defense-in-depth: community content is private to its owner unless the
-- authenticated reader is an administrator. Published learning resources
-- remain governed by their dedicated publication policies.

DROP POLICY IF EXISTS "Lecture des commentaires par membres" ON public.community_post_comments;
DROP POLICY IF EXISTS "Lecture commentaires auteur ou admin" ON public.community_post_comments;
CREATE POLICY "Lecture commentaires auteur ou admin" ON public.community_post_comments
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Lecture des publications par membres" ON public.community_posts;
DROP POLICY IF EXISTS "Lecture publications auteur ou admin" ON public.community_posts;
CREATE POLICY "Lecture publications auteur ou admin" ON public.community_posts
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));
