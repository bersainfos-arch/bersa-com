import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/hooks/use-auth";
import { BersaAIWritingPage } from "@/components/BersaAIWritingPage";
import { BersaAILibraryPanel } from "@/components/BersaAILibraryPanel";
import { BersaAITechnicalLab } from "@/components/BersaAITechnicalLab";
import { searchPublicWeb } from "../../bersa-ai/src/public-web-research";
import { buildLocalDataAnalysisContext } from "../../bersa-ai/src/data-analysis";
import { calculateExplicitRequest } from "../../bersa-ai/src/calculator";
import { convertExplicitCurrency, convertExplicitUnits } from "../../bersa-ai/src/conversion";
import { buildLocalKnowledgeContext, deleteKnowledge, extractExplicitMemoryInstruction, saveOrUpdateMemory, importLocalDocument, listKnowledge, saveKnowledge, type KnowledgeItem } from "../../bersa-ai/src/local-knowledge";
import { deleteCloudMemory, syncUserMemories } from "../../bersa-ai/src/cloud-memory-sync";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { loadLocalBersaEngine, streamHostedBersaResponse, streamLocalBersaResponse, checkLocalEngineCapability, LOCAL_BERSA_MODELS, DEFAULT_LOCAL_BERSA_MODEL, type LocalBersaModelId } from "../../bersa-ai/src/browser-engine";
import {
  BrainCircuit, Plus, Send, Square, Copy, Check, RefreshCw, Trash2,
  MessageSquare, Sparkles, PanelLeft, Lightbulb,
  BookOpen, Languages, Code2, FileText, PencilLine, Library, Search, Wrench, Menu, Paperclip, Mic, ImagePlus, Shapes
} from "lucide-react";

export const Route = createFileRoute("/bersa-ai")({
  head: () => ({ meta: [
    { title: "BERSA AI — Assistant intelligent | BERSA" },
    { name: "description", content: "Posez vos questions et échangez avec BERSA AI." },
  ] }),
  component: BersaAIPage,
});

import { buildConversationRecallContext, loadChatHistory, saveChatHistory, type Chat, type ChatMessage } from "../../bersa-ai/src/chat-history";
import { requiresDeepReasoning } from "../../bersa-ai/src/reasoning/complexity";
import { runReasoningCycle } from "../../bersa-ai/src/reasoning/reasoning-engine";
 
const suggestions = [
  { label: "Expliquer un sujet", icon: Lightbulb, prompt: "Explique-moi clairement le sujet suivant, avec des exemples :" },
  { label: "Faire un résumé", icon: FileText, prompt: "Fais un résumé fidèle, clair et structuré du texte suivant :" },
  { label: "Aide aux études", icon: BookOpen, prompt: "Aide-moi à comprendre et approfondir ce sujet :" },
  { label: "Traduire un texte", icon: Languages, prompt: "Traduis le texte suivant en français naturel :" },
  { label: "Écrire un texte", icon: PencilLine, prompt: "Aide-moi à rédiger un texte bien structuré sur :" },
  { label: "Aide en programmation", icon: Code2, prompt: "Aide-moi à comprendre ou écrire du code pour :" },
];




function cleanAssistantText(value: string): string {
  return value
    .replace(/\x60{3}[a-zA-Z0-9_-]*\s*/g, "")
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\[(?:\s*\d+\s*(?:[,;–-]\s*\d+\s*)*)\]/g, "")
    .replace(/\*\*|__|\*|_|~~|\x60|[#\[\]<>]/g, "")
    .replace(/^\s*[-+•]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const makeId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const newChat = (): Chat => ({ id: makeId(), title: "Nouvelle conversation", updatedAt: Date.now(), messages: [] });

function BersaAIPage() {
  const { user } = useAuth();
  const [writingMode, setWritingMode] = useState(false);
  const [researchEnabled, setResearchEnabled] = useState(true);
  const [imageMode, setImageMode] = useState(false);
  const [imageKind, setImageKind] = useState<"illustration" | "icon">("illustration");
  const knowledgeOwner = user?.id ?? "guest";
  const [knowledgeItems, setKnowledgeItems] = useState<KnowledgeItem[]>([]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [technicalLabOpen, setTechnicalLabOpen] = useState(false);
  const [libraryBusy, setLibraryBusy] = useState(false);
  const [libraryError, setLibraryError] = useState("");
  const [memoryTitle, setMemoryTitle] = useState("");
  const [memoryText, setMemoryText] = useState("");
  const storageKey = `bersa-ai-chats-${user?.id ?? "guest"}`;
  const [chats, setChats] = useState<Chat[]>([]);
  const [loadedKey, setLoadedKey] = useState("");
  const [activeId, setActiveId] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [engineReady, setEngineReady] = useState(false);
  const [selectedModel, setSelectedModel] = useState<LocalBersaModelId>(() => {
    if (typeof window === "undefined") return DEFAULT_LOCAL_BERSA_MODEL;
    const saved = localStorage.getItem("bersa-ai-local-model");
    return LOCAL_BERSA_MODELS.some((model) => model.id === saved) ? saved as LocalBersaModelId : DEFAULT_LOCAL_BERSA_MODEL;
  });
  const [engineLoading, setEngineLoading] = useState(false);
  const [engineProgress, setEngineProgress] = useState(0);
  const [engineStatus, setEngineStatus] = useState("Le moteur local doit être chargé une première fois.");
  const [engineError, setEngineError] = useState("");
  const engineErrorRef = useRef("");
  const engineActivationRef = useRef<Promise<boolean> | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const [composerNotice, setComposerNotice] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const speechRecognitionRef = useRef<any>(null);
  const [copiedId, setCopiedId] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const responseStartRef = useRef<HTMLElement>(null);
  const showResponseStartRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const activeChat = chats.find((chat) => chat.id === activeId);

  useEffect(() => {
    const saved = loadChatHistory(localStorage, storageKey);
    if (saved.length > 0) {
      setChats(saved);
      setActiveId(saved[0]?.id ?? "");
    } else {
      const first = newChat();
      setChats([first]);
      setActiveId(first.id);
    }
    setLoadedKey(storageKey);
  }, [storageKey]);

  useEffect(() => {
    if (loadedKey === storageKey && chats.length) {
      saveChatHistory(localStorage, storageKey, chats, activeId);
    }
  }, [chats, loadedKey, storageKey, activeId]);
  useEffect(() => {
    let active = true;
    async function loadAndSyncKnowledge() {
      try {
        const localItems = await listKnowledge(knowledgeOwner);
        if (active) setKnowledgeItems(localItems);
        if (!user?.id) return;
        try {
          await syncUserMemories(user.id);
          const mergedItems = await listKnowledge(knowledgeOwner);
          if (active) setKnowledgeItems(mergedItems);
        } catch {
          // La mémoire locale reste utilisable ; une panne de synchronisation ne doit
          // pas afficher d'avertissement permanent au-dessus de la zone de commande.
        }
      } catch (error) {
        if (active) setLibraryError(error instanceof Error ? error.message : "Lecture de la bibliothèque impossible.");
      }
    }
    void loadAndSyncKnowledge();
    return () => { active = false; };
  }, [knowledgeOwner, user?.id]);

  async function refreshKnowledge() { setKnowledgeItems(await listKnowledge(knowledgeOwner)); }

  async function handleDocumentImport(file?: File): Promise<boolean> {
    if (!file) return false;
    setLibraryBusy(true); setLibraryError("");
    try {
      await importLocalDocument(knowledgeOwner, file);
      await refreshKnowledge();
      setComposerNotice("Document ajouté au dossier local : " + file.name);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Import du document impossible.";
      setLibraryError(message);
      setComposerNotice("Impossible d'ajouter le document : " + message);
      return false;
    } finally { setLibraryBusy(false); }
  }

  async function handleMemorySave() {
    if (!memoryTitle.trim() || !memoryText.trim() || libraryBusy) return;
    setLibraryBusy(true); setLibraryError("");
    try {
      await saveKnowledge(knowledgeOwner, { kind: "memory", title: memoryTitle, content: memoryText, mimeType: "text/plain" });
      let cloudSynced = false;
      if (user?.id) {
        try {
          await syncUserMemories(user.id);
          cloudSynced = true;
        } catch {
          setComposerNotice("Souvenir enregistré sur cet appareil. Synchronisation entre appareils en attente.");
        }
      }
      setMemoryTitle(""); setMemoryText(""); await refreshKnowledge();
      if (cloudSynced) setComposerNotice("Souvenir synchronisé pour votre compte.");
      else if (!user?.id) setComposerNotice("Souvenir enregistré sur cet appareil. Connectez-vous pour le retrouver sur vos autres appareils.");
    } catch (error) { setLibraryError(error instanceof Error ? error.message : "Enregistrement de la note impossible."); }
    finally { setLibraryBusy(false); }
  }

  async function handleKnowledgeDelete(id: string) {
    const item = knowledgeItems.find((entry) => entry.id === id);
    if (item?.kind === "memory" && user?.id) {
      await deleteCloudMemory(user.id, id);
    }
    await deleteKnowledge(knowledgeOwner, id);
    await refreshKnowledge();
  }

  useEffect(() => {
    if (busy) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
      return;
    }
    if (showResponseStartRef.current) {
      responseStartRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      showResponseStartRef.current = false;
    }
  }, [activeChat?.messages, busy]);

  function updateMessages(chatId: string, messages: ChatMessage[]) {
    setChats((previous) => previous.map((chat) => chat.id === chatId
      ? { ...chat, messages, updatedAt: Date.now(), title: chat.messages.length === 0
        ? (messages.find((message) => message.role === "user")?.content.slice(0, 48) || "Nouvelle conversation")
        : chat.title }
      : chat));
  }

  function startVoiceInput() {
    const speechWindow = window as any;
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Recognition) { setLibraryError("La saisie vocale n'est pas prise en charge par ce navigateur. Essayez Chrome récent."); setLibraryOpen(true); return; }
    if (voiceListening) { speechRecognitionRef.current?.stop(); setVoiceListening(false); return; }
    const recognition = new Recognition(); speechRecognitionRef.current = recognition;
    const initialText = input.trim();
    recognition.lang = "fr-FR"; recognition.interimResults = true; recognition.continuous = false;
    recognition.onresult = (event: any) => {
      const transcript = Array.from(event.results as ArrayLike<any>).map((result: any) => result[0]?.transcript || "").join(" ").trim();
      setInput([initialText, transcript].filter(Boolean).join(" "));
    };
    recognition.onerror = (event: any) => {
      setVoiceListening(false);
      const reason = event?.error === "not-allowed" ? "Autorisez le microphone dans le navigateur." : "La reconnaissance vocale a été interrompue. Réessayez.";
      setComposerNotice(reason);
    };
    recognition.onend = () => setVoiceListening(false);
    try { recognition.start(); setVoiceListening(true); } catch { setVoiceListening(false); }
  }

  function startNewChat() {
    if (busy) return;
    const chat = newChat();
    setChats((previous) => [chat, ...previous]);
    setActiveId(chat.id);
    setInput("");
    setSidebarOpen(false);
  }

  async function generateImage(value = input) {
    const prompt = value.trim();
    if (!prompt || busy || !activeChat) return;
    const chatId = activeChat.id;
    const userMessage: ChatMessage = { id: makeId(), role: "user", content: (imageKind === "icon" ? "Créer une icône : " : "Créer une image : ") + prompt };
    const assistantMessage: ChatMessage = { id: makeId(), role: "assistant", content: "Création du visuel en cours…" };
    updateMessages(chatId, [...activeChat.messages, userMessage, assistantMessage]);
    setInput("");
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await fetch("/api/bersa-ai/image", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ prompt, kind: imageKind }),
        signal: controller.signal,
      });
      const payload = await response.json() as { dataURI?: string; error?: string };
      const imageData = payload.dataURI;
      if (!response.ok || typeof imageData !== "string" || !imageData.startsWith("data:image/")) {
        throw new Error(payload.error || "La création du visuel a échoué.");
      }
      setChats((previous) => previous.map((chat) => chat.id === chatId
        ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id
            ? { ...message, content: "Voici le visuel créé à partir de votre description.", imageUrl: imageData }
            : message), updatedAt: Date.now() }
        : chat));
      showResponseStartRef.current = true;
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        const message = error instanceof Error ? error.message : "La création du visuel est momentanément indisponible.";
        setChats((previous) => previous.map((chat) => chat.id === chatId
          ? { ...chat, messages: chat.messages.map((item) => item.id === assistantMessage.id ? { ...item, content: message } : item) }
          : chat));
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
      textareaRef.current?.focus();
    }
  }

  async function sendMessage(value = input, historyOverride?: ChatMessage[]) {
    const text = value.trim();
    if (!text || busy || !activeChat) return;
    const chatId = activeChat.id;
    const userMessage: ChatMessage = { id: makeId(), role: "user", content: text };
    const assistantMessage: ChatMessage = { id: makeId(), role: "assistant", content: "" };
    const history = [...(historyOverride ?? activeChat.messages), userMessage];
    updateMessages(chatId, [...history, assistantMessage]);
    setInput("");
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    // Garder la réponse partielle accessible au bloc catch si le flux est interrompu.
    let answer = "";

    try {
      const unitConversion = convertExplicitUnits(text);
      if (unitConversion !== null) {
        showResponseStartRef.current = true;
        setChats((previous) => previous.map((chat) => chat.id === chatId
          ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id ? { ...message, content: unitConversion } : message), updatedAt: Date.now() }
          : chat));
        return;
      }
      let currencyConversion: string | null = null;
      try {
        currencyConversion = await convertExplicitCurrency(text, controller.signal);
      } catch (conversionError) {
        // Une panne du fournisseur de taux ne doit jamais bloquer la conversation IA.
        console.warn("[BERSA AI] Conversion monétaire indisponible ; reprise par le moteur conversationnel.", conversionError);
      }
      if (currencyConversion !== null) {
        showResponseStartRef.current = true;
        setChats((previous) => previous.map((chat) => chat.id === chatId
          ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id ? { ...message, content: currencyConversion } : message), updatedAt: Date.now() }
          : chat));
        return;
      }
      const calculation = calculateExplicitRequest(text);
      if (calculation !== null) {
        showResponseStartRef.current = true;
        setChats((previous) => previous.map((chat) => chat.id === chatId
          ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id ? { ...message, content: calculation } : message), updatedAt: Date.now() }
          : chat));
        return;
      }

      const memoryInstruction = extractExplicitMemoryInstruction(text);
      if (memoryInstruction) {
        try {
          await saveOrUpdateMemory(knowledgeOwner, {
            title: memoryInstruction.title,
            content: memoryInstruction.content,
            mimeType: "text/plain",
          });
          await refreshKnowledge();
          if (user?.id) {
            try {
              await syncUserMemories(user.id);
              await refreshKnowledge();
              setComposerNotice("Instruction mémorisée et synchronisée pour votre compte.");
            } catch {
              setComposerNotice("Instruction mémorisée sur cet appareil. Synchronisation entre appareils en attente.");
            }
          } else {
            setComposerNotice("Instruction mémorisée sur cet appareil. Connectez-vous pour la retrouver sur vos autres appareils.");
          }
        } catch {
          setComposerNotice("La mémoire locale n'est pas disponible. La conversation continue sans enregistrer cette instruction.");
        }
      }
      const [knowledgeResult, dataAnalysisResult] = await Promise.allSettled([
        buildLocalKnowledgeContext(knowledgeOwner, text),
        Promise.resolve().then(() => buildLocalDataAnalysisContext(knowledgeItems, text)),
      ]);
      const knowledge = knowledgeResult.status === "fulfilled" ? knowledgeResult.value : { context: "" };
      const dataAnalysis = dataAnalysisResult.status === "fulfilled" ? dataAnalysisResult.value : "";

      let researchContext = "";
      if (researchEnabled) {
        setChats((previous) => previous.map((chat) => chat.id === chatId
          ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id ? { ...message, researching: true, researchProviders: [] } : message), updatedAt: Date.now() }
          : chat));
        const researchTask = searchPublicWeb(text, controller.signal, (providers) => {
          setChats((previous) => previous.map((chat) => chat.id === chatId
            ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id && message.researching
                ? { ...message, researchProviders: [...new Set([...(message.researchProviders ?? []), ...providers])] }
                : message), updatedAt: Date.now() }
            : chat));
        }).catch(() => null);
        let researchTimeout: number | undefined;
        const earlyResearch = await Promise.race([
          researchTask,
          new Promise<null>((resolve) => {
            researchTimeout = window.setTimeout(() => resolve(null), 7500);
          }),
        ]);
        if (researchTimeout !== undefined) window.clearTimeout(researchTimeout);
        setChats((previous) => previous.map((chat) => chat.id === chatId
          ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id ? { ...message, researching: false, researchProviders: [] } : message), updatedAt: Date.now() }
          : chat));
        if (earlyResearch?.context) {
          researchContext = earlyResearch.context;
        } else {
          researchContext = "\\n\\nÉTAT DE LA RECHERCHE : aucune source Web exploitable n'a été reçue dans le délai prévu. Ne prétends pas avoir consulté des sources ni inventer de références ; réponds avec prudence et signale brièvement que la vérification documentaire n'a pas abouti.";
        }
      }

      // Garder une taille de contexte prévisible : le Worker accepte 32 Ko
      // et le modèle doit conserver une marge pour son instruction système.
      const recentHistory = history.slice(-8);
      const modelHistory = recentHistory.map(({ role, content }) => ({ role, content }));
      const conversationRecall = buildConversationRecallContext(
        chats,
        chatId,
        recentHistory.map((message) => message.id),
        text,
        3200,
      );
      const additionalContext = (knowledge.context + conversationRecall + dataAnalysis + researchContext).slice(0, 6000);
      if (additionalContext) {
        const lastUserIndex = modelHistory.map((item) => item.role).lastIndexOf("user");
        if (lastUserIndex >= 0) {
          modelHistory[lastUserIndex] = {
            ...modelHistory[lastUserIndex]!,
            content: modelHistory[lastUserIndex]!.content + additionalContext,
          };
        }
      }

      if (requiresDeepReasoning(text)) {
        const priorConversation = modelHistory.slice(0, -1)
          .map((message) => (message.role === "assistant" ? "BERSA AI" : "Utilisateur") + " : " + message.content)
          .join("\n\n");
        const reasoningContext = [priorConversation, additionalContext].filter(Boolean).join("\n\n").slice(0, 18_000);
        const reasoningResult = await runReasoningCycle({
          question: text,
          context: reasoningContext,
          depth: "deep",
          signal: controller.signal,
          generate: async ({ stage, messages, signal, maxTokens }) => {
            const prompt = messages.map((message) => message.role === "system"
              ? "Consigne pour cette étape : " + message.content
              : message.content).join("\n\n");
            let generated = "";
            const generation = engineReady
              ? streamLocalBersaResponse([{ role: "user", content: prompt }], signal)
              : streamHostedBersaResponse(
                  [{ role: "user", content: prompt }],
                  signal,
                  0,
                  {
                    maxTokens,
                    temperature: stage === "review" ? 0.1 : stage === "plan" ? 0.2 : 0.45,
                  },
                );
            for await (const chunk of generation) {
              generated += chunk;
              if (stage === "draft") {
                answer = generated;
                setChats((previous) => previous.map((chat) => chat.id === chatId
                  ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id ? { ...message, content: answer } : message), updatedAt: Date.now() }
                  : chat));
              }
            }
            return generated;
          },
        });
        answer = reasoningResult.answer;
        setChats((previous) => previous.map((chat) => chat.id === chatId
          ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id ? { ...message, content: answer } : message), updatedAt: Date.now() }
          : chat));
      } else {
        const generation = engineReady
          ? streamLocalBersaResponse(modelHistory, controller.signal)
          : streamHostedBersaResponse(
              modelHistory,
              controller.signal,
              0,
              { maxTokens: 3072, temperature: 0.5 },
            );
        for await (const chunk of generation) {
          answer += chunk;
          setChats((previous) => previous.map((chat) => chat.id === chatId
            ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id ? { ...message, content: answer } : message), updatedAt: Date.now() }
            : chat));
        }
      }
      if (!answer.trim()) throw new Error("Aucune réponse n'a été générée. Réessayez.");
      showResponseStartRef.current = true;
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        console.error("[BERSA AI] Échec de préparation ou de réception de la réponse.", error);
        const visibleContent = answer.trim()
          ? `${answer.trim()}\n\nLa réponse a été interrompue. Vous pouvez demander la suite.`
          : !engineReady
            ? "Le moteur de réponse hébergé n’est pas disponible et le moteur local BERSA n’est pas encore activé. Ouvrez le menu, choisissez « Tester le moteur local », puis lancez son activation. Le modèle sera téléchargé une fois sur cet appareil ; s’il ne prend pas en charge WebGPU ou manque de mémoire, BERSA ne pourra pas encore générer de réponse localement."
            : "Le moteur local BERSA n’a pas pu produire de réponse. Vérifiez le message technique du moteur dans le menu, puis réessayez.";
        setChats((previous) => previous.map((chat) => chat.id === chatId
          ? { ...chat, messages: chat.messages.map((item) => item.id === assistantMessage.id
              ? { ...item, content: visibleContent }
              : item) }
          : chat));
        if (answer.trim()) showResponseStartRef.current = true;
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
      textareaRef.current?.focus();
    }
  }

  function activateEngine(): Promise<boolean> {
    if (engineReady) return Promise.resolve(true);
    if (engineActivationRef.current) return engineActivationRef.current;

    setEngineLoading(true);
    setEngineError("");
    engineErrorRef.current = "";

    const activation = (async (): Promise<boolean> => {
      const capability = checkLocalEngineCapability();
      if (!capability.supported) {
        const reason = capability.reason || "WebGPU n'est pas disponible dans ce navigateur.";
        engineErrorRef.current = reason;
        setEngineError(reason);
        setEngineStatus("Appareil ou navigateur non compatible.");
        return false;
      }
      try {
        await loadLocalBersaEngine(({ progress, text }) => {
          setEngineProgress(progress);
          setEngineStatus(text);
        }, selectedModel);
        setEngineReady(true);
        setEngineProgress(100);
        setEngineStatus("Modèle chargé sur cet appareil. Les réponses sont générées localement.");
        return true;
      } catch (error) {
        const reason = error instanceof Error
          ? error.message
          : typeof error === "string" ? error : "Erreur inconnue pendant le chargement du modèle local.";
        engineErrorRef.current = reason;
        setEngineError(reason);
        setEngineStatus("Échec du chargement : " + reason);
        return false;
      }
    })();

    engineActivationRef.current = activation;
    void activation.finally(() => {
      if (engineActivationRef.current === activation) engineActivationRef.current = null;
      setEngineLoading(false);
    });
    return activation;
  }

  function stopGeneration() {
    // Keep the composer locked until the aborted stream reaches finally.
    // Releasing busy here could allow overlapping requests and let an older
    // request clear the controller/state of a newer conversation.
    abortRef.current?.abort();
  }

  async function copyMessage(message: ChatMessage) {
    try {
      await navigator.clipboard.writeText(message.role === "assistant" ? cleanAssistantText(message.content) : message.content);
      setCopiedId(message.id);
      window.setTimeout(() => setCopiedId(""), 1600);
    } catch { /* Clipboard permission may be unavailable on some browsers. */ }
  }

  function regenerate() {
    if (busy || !activeChat) return;
    const previousUser = [...activeChat.messages].reverse().find((message) => message.role === "user");
    if (!previousUser) return;
    const historyBeforeLastQuestion = activeChat.messages.slice(0, activeChat.messages.findIndex((message) => message.id === previousUser.id));
    updateMessages(activeChat.id, historyBeforeLastQuestion);
    void sendMessage(previousUser.content, historyBeforeLastQuestion);
  }

  function deleteChat(chatId: string) {
    if (busy) return;
    const remaining = chats.filter((chat) => chat.id !== chatId);
    if (remaining.length) {
      setChats(remaining);
      const nextChat = remaining[0];
      if (activeId === chatId && nextChat) setActiveId(nextChat.id);
    } else {
      const first = newChat();
      setChats([first]);
      setActiveId(first.id);
    }
  }

  if (writingMode) return <BersaAIWritingPage onBack={() => setWritingMode(false)} />;

  return (
    <AppShell minimal>
      <div className="mx-auto flex h-[calc(100dvh-3rem)] min-h-0 max-w-7xl overflow-hidden overscroll-none border-x bg-background">
        {sidebarOpen && <button aria-label="Fermer le panneau" className="fixed inset-0 z-30 bg-black/30 md:hidden" onClick={() => setSidebarOpen(false)} />}
        <aside className={`${sidebarOpen ? "translate-x-0" : "-translate-x-full"} fixed bottom-0 left-0 top-12 z-40 flex w-[min(18rem,85vw)] flex-col border-r bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 transition-transform md:static md:z-auto md:w-64 md:translate-x-0 `}>
          <Button onClick={startNewChat} className="w-full justify-start gap-2 rounded-xl"><Plus className="size-4" /> Nouvelle conversation</Button>
          <p className="mb-2 mt-6 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Conversations récentes</p>
          <ScrollArea className="min-h-0 flex-1 overscroll-contain">
            <div className="space-y-1 pr-2">
              {chats.slice().sort((a, b) => b.updatedAt - a.updatedAt).map((chat) => (
                <div key={chat.id} className={`group flex items-center gap-1 rounded-lg ${activeId === chat.id ? "bg-accent" : "hover:bg-muted"}`}>
                  <button onClick={() => { if (!busy) { setActiveId(chat.id); setSidebarOpen(false); } }} className="flex min-w-0 flex-1 items-center gap-2 px-2 py-2.5 text-left text-sm">
                    <MessageSquare className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{chat.title}</span>
                  </button>
                  <button aria-label="Supprimer la conversation" onClick={() => deleteChat(chat.id)} className="mr-1 rounded p-1.5 text-muted-foreground opacity-70 hover:bg-destructive/10 hover:text-destructive"><Trash2 className="size-3.5" /></button>
                </div>
              ))}
            </div>
          </ScrollArea>
          <div className="mt-3 rounded-xl border bg-muted/40 p-3 text-xs text-muted-foreground">
            <div className="mb-1 flex items-center gap-2 font-semibold text-foreground"><ShieldCheckIcon /> Vos échanges</div>
            Les conversations sont conservées dans ce navigateur et séparées par compte.
          </div>
        </aside>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="relative flex h-14 shrink-0 items-center justify-between border-b bg-background/95 px-3 text-foreground sm:px-4">
            <Button variant="ghost" size="icon" className="text-foreground hover:bg-muted" onClick={() => setMenuOpen((open) => !open)} aria-label="Ouvrir le menu"><Menu className="size-6" /></Button>
            <p className="text-sm font-semibold tracking-tight">BERSA AI</p><span className="w-10" aria-hidden="true" />
            {menuOpen && <div className="absolute left-2 top-14 z-50 w-64 rounded-xl border bg-background p-2 text-foreground shadow-xl">
              <Button variant="ghost" className="w-full justify-start" onClick={() => { setSidebarOpen(true); setMenuOpen(false); }}><MessageSquare className="mr-2 size-4" />Historique</Button>
              <Button variant="ghost" className="w-full justify-start" onClick={() => { setLibraryOpen(true); setMenuOpen(false); }}><Library className="mr-2 size-4" />Dossier documentaire</Button>
              <Button variant="ghost" className="w-full justify-start" onClick={() => { setWritingMode(true); setMenuOpen(false); }}><PencilLine className="mr-2 size-4" />Atelier de rédaction</Button>
              <Button variant="ghost" className="w-full justify-start" onClick={() => { setTechnicalLabOpen(true); setMenuOpen(false); }}><Wrench className="mr-2 size-4" />Tests techniques</Button>
              <Button variant="ghost" className="w-full justify-start" onClick={() => { void activateEngine(); setMenuOpen(false); }} disabled={engineLoading || engineReady}><BrainCircuit className="mr-2 size-4" />{engineReady ? "Moteur local de test prêt" : "Tester le moteur local (facultatif)"}</Button>
              <Button variant="ghost" className="w-full justify-start" onClick={() => { setResearchEnabled((enabled) => !enabled); setMenuOpen(false); }}><Search className="mr-2 size-4" />{researchEnabled ? "Recherche Internet activée" : "Activer la recherche Internet"}</Button>
              <Button variant="ghost" className="w-full justify-start" onClick={() => { startNewChat(); setMenuOpen(false); }} disabled={busy}><Plus className="mr-2 size-4" />Nouvelle conversation</Button>
            </div>}
          </div>
          {!engineReady && engineError && <div role="alert" className="mx-2 mt-2 flex shrink-0 flex-col gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 sm:mx-4"><p className="text-xs font-semibold text-destructive">Le moteur local n'a pas démarré</p><p className="break-words text-xs text-muted-foreground">{engineError}</p><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" className="h-8" onClick={() => void activateEngine()} disabled={engineLoading}>{engineLoading ? "Vérification…" : "Réessayer"}</Button><Button size="sm" variant="ghost" className="h-8" onClick={() => setTechnicalLabOpen(true)}>Ouvrir les tests</Button></div></div>}
          {technicalLabOpen && <BersaAITechnicalLab owner={knowledgeOwner} items={knowledgeItems} engineReady={engineReady} onActivateEngine={() => void activateEngine()} />}
          {libraryOpen && <BersaAILibraryPanel
            items={knowledgeItems} busy={libraryBusy} error={libraryError}
            title={memoryTitle} text={memoryText}
            onTitleChange={setMemoryTitle} onTextChange={setMemoryText}
            onSave={() => void handleMemorySave()} onImport={(file) => void handleDocumentImport(file)}
            onDelete={(id) => void handleKnowledgeDelete(id)} onClose={() => setLibraryOpen(false)}
          />}
          <ScrollArea className="min-h-0 flex-1">
            <div className="mx-auto w-full min-w-0 max-w-3xl px-3 py-4 sm:px-6 sm:py-6">
              {!activeChat?.messages.length ? (
                <div className="flex min-h-full flex-col items-center justify-center py-8 text-center sm:py-12">
                  <div className="mb-5 flex size-12 items-center justify-center rounded-2xl border bg-muted/50 text-foreground">
                    <Sparkles className="size-6" />
                  </div>
                  <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">Comment puis-je vous aider ?</h2>
                  <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">Posez une question ou choisissez un point de départ.</p>
                  <div className="mt-7 grid w-full max-w-xl grid-cols-1 gap-2 sm:grid-cols-2">
                    {suggestions.map((suggestion) => {
                      const SuggestionIcon = suggestion.icon;
                      return (
                        <button
                          key={suggestion.label}
                          type="button"
                          onClick={() => { setInput(suggestion.prompt + " "); textareaRef.current?.focus(); }}
                          className="flex min-w-0 items-center gap-3 rounded-xl border bg-card px-3 py-3 text-left text-sm transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><SuggestionIcon className="size-4" /></span>
                          <span className="min-w-0 font-medium">{suggestion.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="space-y-8">
                  {activeChat.messages.map((message, index) => (
                    <article ref={message.role === "assistant" && index === activeChat.messages.length - 1 ? responseStartRef : undefined} key={message.id} className={`group flex min-w-0 w-full ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                      <div className={`min-w-0 max-w-full ${message.role === "user" ? "max-w-[92%] rounded-2xl bg-muted px-4 py-3 sm:max-w-[85%]" : "w-full"}`}>
                        <div className="max-w-full min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[15px] leading-7 text-foreground">{(message.role === "assistant" ? cleanAssistantText(message.content) : message.content) || (busy && index === activeChat.messages.length - 1 ? <span className="inline-flex min-h-5 items-center gap-2 text-muted-foreground">{message.researching && (message.researchProviders?.length ?? 0) > 0 ? <span className="inline-flex items-center gap-1.5">{message.researchProviders!.map((provider) => { const domains: Record<string, string> = { Wikimedia: "wikipedia.org", Crossref: "crossref.org", "Google News": "news.google.com", OpenAlex: "openalex.org", "Open Library": "openlibrary.org", "Europe PMC": "europepmc.org", arXiv: "arxiv.org", GDELT: "gdeltproject.org", "OpenAlex Publishers": "openalex.org", "OpenAlex Sources": "openalex.org", "Crossref Members": "crossref.org", DuckDuckGo: "duckduckgo.com", Bing: "bing.com", Google: "google.com" }; const domain = domains[provider] ?? "wikipedia.org"; return <img key={provider} src={`https://www.google.com/s2/favicons?domain=${domain}&sz=32`} alt={provider} title={provider} className="size-4 rounded-sm" />; })}</span> : <span className="size-2 animate-pulse rounded-full bg-primary" />} Réflexion en cours…</span> : "")}</div>
                        {message.imageUrl && <div className="mt-3 max-w-full overflow-hidden rounded-xl border bg-muted/20"><img src={message.imageUrl} alt={message.content || "Visuel créé par BERSA AI"} className="h-auto max-h-[70vh] w-full object-contain" loading="lazy" /><a href={message.imageUrl} download="bersa-visuel.jpg" className="block px-3 py-2 text-center text-xs font-medium text-primary">Enregistrer le visuel</a></div>}
                        {message.role === "assistant" && message.content && (
                          <div className="mt-2 flex flex-wrap items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                            <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs" onClick={() => void copyMessage(message)}>{copiedId === message.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}{copiedId === message.id ? "Copié" : "Copier"}</Button>
                            {index === activeChat.messages.length - 1 && !busy && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs" onClick={regenerate}><RefreshCw className="size-3.5" /> Réessayer</Button>}
                          </div>
                        )}
                      </div>
                    </article>
                  ))}
                  <div ref={bottomRef} />
                </div>
              )}
            </div>
          </ScrollArea>

          <div className="sticky bottom-0 z-20 shrink-0 border-t bg-background/95 px-2 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-2.5 backdrop-blur sm:px-6 sm:pb-3 sm:pt-3">
            <div className="mx-auto max-w-3xl">
              <div className="rounded-2xl border bg-card px-2 pt-2 shadow-sm focus-within:border-primary/50">
                {composerNotice && <div className="flex items-start justify-between gap-2 px-2 pb-2 text-[11px] text-muted-foreground"><span className="min-w-0 break-words">{composerNotice}</span><button type="button" className="shrink-0 font-semibold" onClick={() => setComposerNotice("")} aria-label="Fermer le message">×</button></div>}
                <Textarea ref={textareaRef} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); imageMode ? void generateImage() : void sendMessage(); } }} placeholder={imageMode ? (imageKind === "icon" ? "Décrivez l’icône à créer…" : "Décrivez l’image à créer…") : "Posez votre question…"} disabled={busy} rows={2} className="max-h-40 min-h-[64px] min-w-0 resize-y border-0 bg-transparent text-sm shadow-none [overflow-wrap:anywhere] focus-visible:ring-0" />
                <input ref={fileInputRef} type="file" className="hidden" accept=".pdf,.docx,.txt,.md,.csv,.json,.xml,.html,.xlsx,.png,.jpg,.jpeg,.webp,.bmp,.tiff" onChange={(event) => { const file = event.target.files?.[0]; if (file) void handleDocumentImport(file); event.currentTarget.value = ""; }} />
                <div className="flex items-center justify-between gap-2 border-t px-1 py-1.5">
                  <div className="flex min-w-0 items-center gap-1">
                    <Button type="button" size="icon" variant="ghost" className="size-10 rounded-full" onClick={() => fileInputRef.current?.click()} disabled={busy || libraryBusy} aria-label="Joindre un fichier"><Paperclip className="size-5" /></Button>
                    <Button type="button" size="icon" variant={voiceListening ? "secondary" : "ghost"} className="size-10 rounded-full" onClick={startVoiceInput} disabled={busy} aria-label={voiceListening ? "Arrêter le microphone" : "Parler au microphone"}><Mic className="size-5" /></Button>
                    <Button type="button" size="icon" variant={imageMode ? "secondary" : "ghost"} className="size-10 rounded-full" onClick={() => { setImageMode((active) => !active); setImageKind("illustration"); }} disabled={busy} aria-label={imageMode ? "Revenir à la conversation" : "Créer une image"} title="Créer une image"><ImagePlus className="size-5" /></Button>
                    {imageMode && <Button type="button" size="sm" variant="ghost" className="h-9 px-2 text-xs" onClick={() => setImageKind((kind) => kind === "icon" ? "illustration" : "icon")} disabled={busy} aria-label="Changer le type de visuel"><Shapes className="mr-1 size-4" />{imageKind === "icon" ? "Icône" : "Image"}</Button>}
                  </div>
                  {busy ? <Button size="icon" variant="destructive" className="size-10 rounded-full" onClick={stopGeneration} aria-label="Arrêter la génération"><Square className="size-4 fill-current" /></Button> : <Button size="icon" className="size-10 rounded-full bg-[#102c68] hover:bg-[#173b82]" onClick={() => imageMode ? void generateImage() : void sendMessage()} disabled={!input.trim()} aria-label={imageMode ? "Créer le visuel" : "Envoyer le message"}>{imageMode ? <ImagePlus className="size-4" /> : <Send className="size-4" />}</Button>}
                </div>
              </div>
              <p className="mt-2 text-center text-[10px] text-muted-foreground">BERSA AI peut faire des erreurs. Vérifiez les informations importantes.</p>
            </div>
          </div>
        </main>
      </div>
    </AppShell>
  );
}

function ShieldCheckIcon() {
  return <span aria-hidden="true">🔒</span>;
}
