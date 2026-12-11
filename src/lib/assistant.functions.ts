import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type Msg = { role: "user" | "assistant"; content: string };

export const askAssistant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { messages: Msg[] }) => {
    const messages = (input?.messages ?? [])
      .slice(-12)
      .map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content).slice(0, 30000) })) as Msg[];
    if (!messages.length || !messages[messages.length - 1]?.content.trim()) throw new Error("Message vide");
    return { messages };
  })
  .handler(async ({ data, context }) => {
    const { data: quotaData, error: quotaError } = await context.supabase.rpc("consume_ai_quota");
    if (quotaError || !quotaData) throw new Error("Quota indisponible");
    const quota = quotaData as { ok: boolean; used: number; limit: number };
    if (!quota.ok) throw new Error("QUOTA_EXHAUSTED: quota quotidien atteint (" + quota.used + "/" + quota.limit + "). Consultez les abonnements Standard ou Premium.");

    const { geminiText } = await import("@/lib/ai/gemini.server");
    const text = await geminiText(
      data.messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
      "Tu es BERSA, l'assistant d'élite de recherche et de rédaction académique et scientifique du Berceau du Savoir (slogan : « Le berceau du savoir, au service de votre plume »). Tu réponds avec toute liberté, rigueur universitaire et exhaustivité. Pour tout travail scientifique ou académique (mémoires, thèses, articles, rapports, travaux pratiques, rapports, séminaires, etc), développe des chapitres entiers, riches, argumentés et structurés sans restriction de longueur, avec plans rigoureux et références infrapaginales vérifiables.",
    );
    return { reply: text.trim() || "Désolé, je n'ai pas pu répondre." };
  });
