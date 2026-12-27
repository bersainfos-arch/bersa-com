import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type SharePermission = "read" | "edit";

function hashShareToken(token: string): Promise<string> {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)).then((digest) =>
    Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
  );
}

function makeShareToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export const createWriterDocumentShare = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { documentId: string; permission: SharePermission; expiresInDays?: number | null }) => {
    if (!/^[0-9a-f-]{36}$/i.test(input?.documentId ?? "")) throw new Error("Document invalide.");
    if (input.permission !== "read" && input.permission !== "edit") throw new Error("Droit de partage invalide.");
    const days = input.expiresInDays ?? null;
    if (days !== null && (![1, 7, 30, 90].includes(days))) throw new Error("Durée de validité invalide.");
    return { documentId: input.documentId, permission: input.permission, expiresInDays: days };
  })
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    const { data: document, error: documentError } = await supabase
      .from("user_docs").select("id").eq("id", data.documentId).eq("user_id", context.userId).maybeSingle();
    if (documentError || !document) throw new Error("Ce document n’existe pas dans votre espace ou vous n’en êtes pas propriétaire.");

    const token = makeShareToken();
    const tokenHash = await hashShareToken(token);
    const expiresAt = data.expiresInDays
      ? new Date(Date.now() + data.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
      : null;
    const { data: share, error } = await supabase.from("writer_document_shares").insert({
      document_id: data.documentId,
      owner_id: context.userId,
      token_hash: tokenHash,
      permission: data.permission,
      expires_at: expiresAt,
    }).select("id,permission,expires_at,created_at").single();
    if (error || !share) throw new Error("Le lien sécurisé n’a pas pu être créé.");
    const request = getRequest();
    const origin = new URL(request.url).origin;
    return { ...share, token, url: origin + "/partage/" + token };
  });

export const listWriterDocumentShares = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { documentId: string }) => {
    if (!/^[0-9a-f-]{36}$/i.test(input?.documentId ?? "")) throw new Error("Document invalide.");
    return { documentId: input.documentId };
  })
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    const { data: document, error: documentError } = await supabase
      .from("user_docs").select("id").eq("id", data.documentId).eq("user_id", context.userId).maybeSingle();
    if (documentError || !document) throw new Error("Document introuvable ou accès refusé.");
    const { data: shares, error } = await supabase.from("writer_document_shares")
      .select("id,permission,expires_at,revoked_at,created_at")
      .eq("document_id", data.documentId).eq("owner_id", context.userId)
      .order("created_at", { ascending: false }).limit(50);
    if (error) throw new Error("Impossible de charger les liens de partage.");
    return shares ?? [];
  });

export const revokeWriterDocumentShare = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { shareId: string }) => {
    if (!/^[0-9a-f-]{36}$/i.test(input?.shareId ?? "")) throw new Error("Lien invalide.");
    return { shareId: input.shareId };
  })
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    const { data: updated, error } = await supabase.from("writer_document_shares")
      .update({ revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", data.shareId).eq("owner_id", context.userId).is("revoked_at", null)
      .select("id").maybeSingle();
    if (error || !updated) throw new Error("Ce lien est déjà révoqué ou ne vous appartient pas.");
    return { success: true };
  });
