/**
 * BERSA experimental answer engine v0.
 * Extractive and evidence-grounded; not a trained language model.
 */
export interface ExperimentalBersaMessage {
  readonly role: "user" | "assistant";
  readonly content: string;
}
export interface ExperimentalBersaAnswer {
  readonly text: string;
  readonly mode: "conversation" | "evidence-synthesis" | "insufficient-evidence";
  readonly evidenceCount: number;
}
interface EvidenceDocument {
  readonly reference: string;
  readonly title: string;
  readonly content: string;
}
const STOP_WORDS = new Set([
  "alors","avec","avoir","bien","cela","celle","cette","ceux","comme","dans","depuis",
  "donc","elle","elles","encore","entre","etre","fait","faire","faut","leur","leurs",
  "mais","meme","moins","notre","nous","parce","pas","plus","pour","pourquoi","quand",
  "quelle","quelles","quel","quels","que","qui","quoi","sans","sera","sont","sous",
  "tout","toute","toutes","tous","tres","une","vers","votre","vous","the","and","for",
  "from","that","this","with","what","when","where",
]);
function normalize(value: string): string {
  return value.toLocaleLowerCase("fr").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}
function terms(value: string): string[] {
  return [...new Set(normalize(value).split(" ").filter((word) =>
    word.length >= 3 && !STOP_WORDS.has(word)))].slice(0, 24);
}
function parseEvidence(context: string): EvidenceDocument[] {
  const documents: EvidenceDocument[] = [];
  const pattern = /DOCUMENT\s+(\d+)[\s\S]*?Titre\s*:\s*([^\n]+)[\s\S]*?Contenu disponible\s*:\s*([\s\S]*?)(?=\n\s*DOCUMENT\s+\d+|\n\s*CONTRÔLE DES DIVERGENCES|\n\s*RÈGLES STRICTES|$)/giu;
  for (const match of context.matchAll(pattern)) {
    const number = Number(match[1]);
    const title = (match[2] ?? "").trim();
    const content = (match[3] ?? "").replace(/\s+/g, " ").trim();
    if (Number.isSafeInteger(number) && number > 0 && title && content) {
      documents.push({ reference: String(number), title, content: content.slice(0, 2400) });
    }
  }
  // Les données privées de l'utilisateur ne sont pas des sources Web.
  // Elles sont clairement identifiées et citées comme espace BERSA, jamais
  // comme une publication externe.
  const privateKnowledge = context.match(/CONTEXTE DOCUMENTAIRE PERSONNEL BERSA\s*:\s*([\s\S]*?)(?=\n\s*ANALYSE LOCALE DES DONNÉES\s*:|$)/i)?.[1]?.trim();
  if (privateKnowledge) documents.push({
    reference: "Espace BERSA",
    title: "Documents personnels de l'espace BERSA",
    content: privateKnowledge.replace(/\s+/g, " ").slice(0, 1800),
  });
  const localAnalysis = context.match(/ANALYSE LOCALE DES DONNÉES\s*:\s*([\s\S]*?)$/i)?.[1]?.trim();
  if (localAnalysis) documents.push({
    reference: "Analyse locale",
    title: "Résultat d'analyse locale",
    content: localAnalysis.replace(/\s+/g, " ").slice(0, 1200),
  });
  return documents;
}
function splitSentences(value: string): string[] {
  return value.replace(/\s+/g, " ").match(/[^.!?;]+[.!?;]?/gu)
    ?.map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 45 && sentence.length <= 480) ?? [];
}
function greetingAnswer(query: string): string | null {
  const clean = normalize(query);
  if (/^(bonjour|bonsoir|salut|coucou|hello|hi|hey)( bersa)?$/.test(clean)) {
    return "Bonjour ! Je suis BERSA, votre assistant du Berceau du Savoir. Je peux vous aider à rechercher des informations, comprendre un sujet, organiser une rédaction ou analyser des documents. Que souhaitez-vous explorer ?";
  }
  if (/^(merci|merci beaucoup|je te remercie|thanks)$/.test(clean)) {
    return "Avec plaisir ! Je reste disponible pour poursuivre votre recherche ou approfondir le sujet.";
  }
  if (/^(qui es tu|qui etes vous|presente toi|que peux tu faire)$/.test(clean)) {
    return "Je suis BERSA, l’assistant du Berceau du Savoir. Cette première version expérimentale combine le dialogue élémentaire et la synthèse de documents retrouvés par BERSA Recherche. Mes capacités de raisonnement génératif sont encore en développement : je distingue donc les informations disponibles des éléments qui restent à confirmer.";
  }
  return null;
}
export function buildExperimentalBersaAnswer(
  messages: readonly ExperimentalBersaMessage[],
  researchContext = "",
): ExperimentalBersaAnswer {
  const userMessages = messages.filter((message) => message.role === "user");
  const latest = userMessages[userMessages.length - 1];
  const previous = userMessages[userMessages.length - 2];
  const latestText = latest?.content.trim() ?? "";
  const followUp = Boolean(previous?.content.trim())
    && (latestText.length <= 70 || /^(et |pourquoi|comment|qu'en est-il|qu'en est il|précise|precise|développe|developpe|donne un exemple|un exemple|continue)/i.test(latestText));
  const query = followUp
    ? previous!.content.trim() + " " + latestText
    : latestText;
  if (!query) return {
    text: "Je suis prêt à vous aider. Posez-moi une question ou partagez un document à examiner.",
    mode: "conversation", evidenceCount: 0,
  };
  const greeting = greetingAnswer(query);
  if (greeting) return { text: greeting, mode: "conversation", evidenceCount: 0 };
  const documents = parseEvidence(researchContext);
  const queryTerms = terms(query);
  const candidates = documents.flatMap((document) => splitSentences(document.content).map((sentence) => {
    const sentenceTerms = terms(sentence);
    const matches = queryTerms.filter((term) => sentenceTerms.includes(term));
    const titleMatches = queryTerms.filter((term) => terms(document.title).includes(term));
    return { sentence, document, score: matches.length * 3 + titleMatches.length * 2, matches: matches.length };
  })).filter((item) => item.matches > 0)
    .sort((left, right) => right.score - left.score || left.document.reference.localeCompare(right.document.reference));
  if (!candidates.length) return {
    text: "Je peux traiter cette question, mais les éléments actuellement disponibles ne suffisent pas à formuler une réponse factuelle fiable. La recherche BERSA n’a pas fourni de passage suffisamment pertinent dans les documents transmis. Je préfère vous le signaler plutôt que d’inventer des faits ou des références. Vous pouvez préciser le pays, la période ou l’aspect exact à examiner, ou joindre un document.",
    mode: "insufficient-evidence", evidenceCount: documents.length,
  };
  const selected: Array<{ sentence: string; documentReference: string }> = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const key = normalize(candidate.sentence);
    if (seen.has(key)) continue;
    seen.add(key);
    selected.push({ sentence: candidate.sentence, documentReference: candidate.document.reference });
    if (selected.length >= 5) break;
  }
  const sourceReferences = [...new Set(selected.map((item) => item.documentReference))];
  const synthesis = selected.map((item) => {
    const sentence = item.sentence.replace(/\s+/g, " ").trim();
    return sentence.endsWith(".") || sentence.endsWith("!") || sentence.endsWith("?")
      ? sentence + " [" + item.documentReference + "]"
      : sentence + ". [" + item.documentReference + "]";
  });
  return {
    text: [
      "Voici une première synthèse des éléments retrouvés sur votre question :", "",
      ...synthesis.map((sentence) => "- " + sentence), "",
      "À retenir : ces éléments proviennent des extraits disponibles. Ils orientent la réponse, mais ne remplacent pas la vérification des documents complets, de leur date et de leur contexte.",
      "Sources mobilisées : " + sourceReferences.map((reference) => "[" + reference + "]").join(", ") + ".",
    ].join("\n"),
    mode: "evidence-synthesis", evidenceCount: sourceReferences.length,
  };
}
export function createExperimentalBersaStreamResponse(
  messages: readonly ExperimentalBersaMessage[], researchContext = "",
): Response {
  const answer = buildExperimentalBersaAnswer(messages, researchContext);
  const encoder = new TextEncoder();
  const words = answer.text.match(/\S+\s*/gu) ?? [];
  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index >= words.length) {
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
        return;
      }
      const chunk = words.slice(index, index + 8).join("");
      index += 8;
      controller.enqueue(encoder.encode("data: " + JSON.stringify({
        choices: [{ delta: { content: chunk } }],
      }) + "\n\n"));
    },
  });
  return new Response(stream, { status: 200, headers: {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    "x-content-type-options": "nosniff",
    "x-bersa-engine-mode": answer.mode,
  } });
}
