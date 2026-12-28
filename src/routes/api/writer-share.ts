import { createFileRoute } from "@tanstack/react-router";

const noStore = { "cache-control": "no-store, private", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
const allowedTags = new Set(["p","div","span","strong","b","em","i","u","s","br","hr","ul","ol","li","h1","h2","h3","h4","h5","h6","table","thead","tbody","tfoot","tr","th","td","img","blockquote","pre","code","sup","sub","a","svg","g","path","defs","clippath","image","text"]);
const allowedAttributes = new Set(["class","id","title","colspan","rowspan","scope","width","height","align","dir","lang","style","href","src","alt","loading","xmlns","viewbox","preserveaspectratio","role","aria-label","d","fill","stroke","stroke-width","stroke-linecap","stroke-linejoin","transform","clip-path","clippathunits","x","y","font-size","font-family","text-anchor","dominant-baseline","vector-effect"]);
const safeStyleProperties = new Set(["color","background-color","font-family","font-size","font-weight","font-style","text-align","text-indent","text-decoration","line-height","letter-spacing","vertical-align","margin","margin-top","margin-right","margin-bottom","margin-left","padding","padding-top","padding-right","padding-bottom","padding-left","border","border-top","border-right","border-bottom","border-left","border-width","border-style","border-color","border-collapse","border-spacing","width","min-width","max-width","height","min-height","max-height","list-style","list-style-type","list-style-position","table-layout","object-fit","white-space","aspect-ratio"]);

function safeStyle(value: string): string {
  return value.split(";").flatMap((declaration) => {
    const split = declaration.indexOf(":");
    if (split < 1) return [];
    const property = declaration.slice(0, split).trim().toLowerCase();
    const cssValue = declaration.slice(split + 1).trim();
    if (!safeStyleProperties.has(property) || !cssValue || /url\s*\(|expression\s*\(|javascript:|vbscript:|@import|behavior\s*:|-moz-binding|var\s*\(|[{}<>]/i.test(cssValue)) return [];
    if (property === "aspect-ratio" && !/^(?:auto|[0-9.]+(?:\s*\/\s*[0-9.]+)?)$/i.test(cssValue)) return [];
    return [property + ":" + cssValue];
  }).join(";");
}

async function sanitizeSharedHtml(html: string): Promise<string | null> {
  const RuntimeHTMLRewriter = (globalThis as unknown as { HTMLRewriter?: new () => any }).HTMLRewriter;
  if (!RuntimeHTMLRewriter) return null;
  const rewriter = new RuntimeHTMLRewriter()
    .on("script,style,iframe,object,embed,form,input,button,link,meta,base,applet,math,template,foreignObject,animate,set,filter,mask,use", {
      element(element: any) { element.remove(); },
    })
    .on("*", {
      element(element: any) {
        const tag = String(element.tagName).toLowerCase();
        if (!allowedTags.has(tag)) { element.removeAndKeepContent(); return; }
        const attributes = Array.from(element.attributes as Iterable<[string, string]>);
        for (const [attributeName, value] of attributes) {
          const name = attributeName.toLowerCase();
          const isBersaData = /^data-(?:bersa|writer|page|section)-[a-z0-9-]+$/.test(name);
          if ((!allowedAttributes.has(name) && !isBersaData) || name.startsWith("on")) {
            element.removeAttribute(attributeName);
            continue;
          }
          if (name === "style") {
            const clean = safeStyle(value);
            if (clean) element.setAttribute("style", clean); else element.removeAttribute("style");
          }
          if (name === "href") {
            const safeLink = /^(https:\/\/|mailto:|#)/i.test(value);
            const safeRaster = tag === "image" && /^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(value);
            if (!safeLink && !safeRaster) element.removeAttribute(attributeName);
          }
          if (name === "src" && !/^(https:\/\/|data:image\/(?:png|jpeg|webp|gif);base64,)/i.test(value)) element.removeAttribute(attributeName);
          if (name === "xmlns" && value !== "http://www.w3.org/2000/svg") element.removeAttribute(attributeName);
          if (name === "clip-path" && !/^url\(#[A-Za-z0-9_.:-]+\)$/i.test(value)) element.removeAttribute(attributeName);
          if (name === "clippathunits" && value !== "userSpaceOnUse" && value !== "objectBoundingBox") element.removeAttribute(attributeName);
          if (name === "d" && (value.length > 20000 || !/^[MmLlHhVvCcSsQqTtAaZz0-9eE+.,\s-]+$/.test(value))) element.removeAttribute(attributeName);
          if (name === "transform" && !/^(?:rotate|translate|scale|matrix)\([0-9eE+.,\s-]+\)$/i.test(value)) element.removeAttribute(attributeName);
          if ((name === "fill" || name === "stroke") && !/^(?:none|transparent|currentColor|#[0-9a-f]{3,8}|rgba?\([0-9.,%\s]+\))$/i.test(value)) element.removeAttribute(attributeName);
          if (name === "stroke-width" && !/^\d+(?:\.\d+)?$/.test(value)) element.removeAttribute(attributeName);
          if (name === "stroke-linecap" && !/^(?:butt|round|square)$/.test(value)) element.removeAttribute(attributeName);
          if (name === "stroke-linejoin" && !/^(?:miter|round|bevel)$/.test(value)) element.removeAttribute(attributeName);
          if (name === "viewbox" && !/^-?[0-9.eE+\s,]+$/.test(value)) element.removeAttribute(attributeName);
          if (name === "preserveaspectratio" && !/^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?: meet| slice)?)$/i.test(value)) element.removeAttribute(attributeName);
          if ((name === "x" || name === "y" || name === "width" || name === "height" || name === "font-size") && !/^-?[0-9.eE+]+(?:px|pt|%)?$/.test(value)) element.removeAttribute(attributeName);
          if (name === "font-family" && !/^[a-zA-Z0-9 ,_'"-]{1,80}$/.test(value)) element.removeAttribute(attributeName);
          if (name === "text-anchor" && !/^(?:start|middle|end)$/.test(value)) element.removeAttribute(attributeName);
          if (name === "dominant-baseline" && !/^(?:auto|middle|central|hanging|text-before-edge|text-after-edge)$/.test(value)) element.removeAttribute(attributeName);
          if (name === "vector-effect" && value !== "none" && value !== "non-scaling-stroke") element.removeAttribute(attributeName);
          if (name === "id" && !/^[A-Za-z_][A-Za-z0-9_.:-]{0,120}$/.test(value)) element.removeAttribute(attributeName);
        }
      },
    });
  const response = rewriter.transform(new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }));
  return await response.text();
}

async function findActiveShare(token: string) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const tokenHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = supabaseAdmin as any;
  const { data: share, error } = await admin.from("writer_document_shares")
    .select("id,document_id,permission,expires_at,revoked_at")
    .eq("token_hash", tokenHash).maybeSingle();
  if (error || !share || share.revoked_at || (share.expires_at && Date.parse(share.expires_at) <= Date.now())) return null;
  return { share, supabaseAdmin: admin };
}

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: noStore });
}

export const Route = createFileRoute("/api/writer-share")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const token = new URL(request.url).searchParams.get("token") ?? "";
        const active = await findActiveShare(token);
        if (!active) return jsonError("Ce lien de partage est invalide, expiré ou révoqué.", 404);
        const { data: document, error } = await active.supabaseAdmin.from("user_docs")
          .select("id,title,content,category,updated_at,word_count")
          .eq("id", active.share.document_id).maybeSingle();
        if (error || !document) return jsonError("Le document partagé n’est plus disponible.", 404);
        const safeContent = await sanitizeSharedHtml(document.content);
        if (safeContent === null) return jsonError("La sécurisation du contenu n’est pas disponible sur ce serveur.", 503);
        return Response.json({
          title: document.title,
          content: safeContent,
          category: document.category,
          updatedAt: document.updated_at,
          wordCount: document.word_count,
          permission: active.share.permission,
        }, { headers: noStore });
      },
      PUT: async ({ request }) => {
        const declaredLength = Number(request.headers.get("content-length") ?? 0);
        if (declaredLength > 3_000_000) return jsonError("Le document dépasse la taille autorisée.", 413);
        const token = new URL(request.url).searchParams.get("token") ?? "";
        const active = await findActiveShare(token);
        if (!active) return jsonError("Ce lien de partage est invalide, expiré ou révoqué.", 404);
        if (active.share.permission !== "edit") return jsonError("Ce lien autorise uniquement la lecture.", 403);
        let body: unknown;
        try {
          const rawBody = await request.text();
          if (rawBody.length > 3_000_000) return jsonError("Le document dépasse la taille autorisée.", 413);
          body = JSON.parse(rawBody);
        } catch { return jsonError("Contenu de sauvegarde invalide.", 400); }
        const input = body as { title?: unknown; content?: unknown; baseUpdatedAt?: unknown };
        if (typeof input.title !== "string" || typeof input.content !== "string" || typeof input.baseUpdatedAt !== "string" || !Number.isFinite(Date.parse(input.baseUpdatedAt)) || input.content.length > 2_500_000) {
          return jsonError("Le titre ou le contenu du document est invalide.", 400);
        }
        const title = input.title.trim().slice(0, 200) || "Sans titre";
        const content = await sanitizeSharedHtml(input.content);
        if (content === null) return jsonError("La sécurisation du contenu n’est pas disponible sur ce serveur.", 503);
        const plainText = content.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;/g, "'");
        const wordCount = plainText.trim() ? plainText.trim().split(/\s+/).length : 0;
        const updatedAt = new Date().toISOString();
        const { data: updated, error } = await active.supabaseAdmin.from("user_docs").update({
          title,
          content,
          word_count: wordCount,
          updated_at: updatedAt,
        }).eq("id", active.share.document_id).eq("updated_at", input.baseUpdatedAt).select("updated_at").maybeSingle();
        if (error) return jsonError("La sauvegarde du document partagé a échoué.", 500);
        if (!updated) return jsonError("Le document a été modifié ailleurs depuis son ouverture. Rechargez-le avant de réessayer.", 409);
        return Response.json({ success: true, updatedAt: updated.updated_at, wordCount }, { headers: noStore });
      },
    },
  },
});
