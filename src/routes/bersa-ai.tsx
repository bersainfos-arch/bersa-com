import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { BersaAIWritingPage } from "@/components/BersaAIWritingPage";
import { BersaAILibraryPanel } from "@/components/BersaAILibraryPanel";
import { BersaAITechnicalLab } from "@/components/BersaAITechnicalLab";
import { searchPublicWeb } from "../../bersa-ai/src/public-web-research";
import { cleanAssistantText, toPlainAssistantText } from "../../bersa-ai/src/assistant-text";
import { shouldResearchBersaMessage, streamHostedBersaResponse } from "../../bersa-ai/src/browser-engine";
import { appendContinuationText, buildContinuationMessages } from "../../bersa-ai/src/continuation";
import { buildLocalDataAnalysisContext } from "../../bersa-ai/src/data-analysis";
import { calculateExplicitRequest } from "../../bersa-ai/src/calculator";
import { convertExplicitCurrency, convertExplicitUnits } from "../../bersa-ai/src/conversion";
import { buildLocalKnowledgeContext, deleteKnowledge, extractExplicitMemoryInstruction, saveOrUpdateMemory, importLocalDocument, listKnowledge, saveKnowledge, saveResearchSources, retrieveResearchSources, type KnowledgeItem } from "../../bersa-ai/src/local-knowledge";
import { deleteCloudKnowledge, deleteCloudMemory, syncUserMemories } from "../../bersa-ai/src/cloud-memory-sync";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  BrainCircuit, Plus, Send, Square, Copy, Check, RefreshCw, Share2, Trash2,
  MessageSquare, Sparkles, PanelLeft, Lightbulb,
  BookOpen, Languages, Code2, FileText, PencilLine, Library, Search, Wrench, Menu, Paperclip, Mic, ImagePlus, Shapes, Star
} from "lucide-react";

export const Route = createFileRoute("/bersa-ai")({
  head: () => ({ meta: [
    { title: "BERSA AI — Assistant intelligent | BERSA" },
    { name: "description", content: "Posez vos questions et échangez avec BERSA AI." },
  ] }),
  component: BersaAIPage,
});

import { loadChatHistory, saveChatHistory, loadLocalChatTrash, moveChatToLocalTrash, restoreChatFromLocalTrash, permanentlyDeleteLocalTrashChat, type Chat, type ChatMessage } from "../../bersa-ai/src/chat-history";
import { synchronizeChatHistory } from "../../bersa-ai/src/chat-history-sync";
import { BersaChatSyncError, deleteCloudChat, listCloudTrash, restoreCloudChat, permanentlyDeleteCloudChat } from "../../bersa-ai/src/chat-cloud-sync";
 
const suggestions = [
  { label: "Expliquer un sujet", icon: Lightbulb, prompt: "Explique-moi clairement le sujet suivant, avec des exemples :" },
  { label: "Faire un résumé", icon: FileText, prompt: "Fais un résumé fidèle, clair et structuré du texte suivant :" },
  { label: "Aide aux études", icon: BookOpen, prompt: "Aide-moi à comprendre et approfondir ce sujet :" },
  { label: "Traduire un texte", icon: Languages, prompt: "Traduis le texte suivant en français naturel :" },
  { label: "Écrire un texte", icon: PencilLine, prompt: "Aide-moi à rédiger un texte bien structuré sur :" },
  { label: "Aide en programmation", icon: Code2, prompt: "Aide-moi à comprendre ou écrire du code pour :" },
];




const makeId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const newChat = (): Chat => ({ id: makeId(), title: "Nouvelle conversation", updatedAt: Date.now(), messages: [] });

function BersaAIPage() {
  const { user } = useAuth();
  const [writingMode, setWritingMode] = useState(false);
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
  const [chatSyncBusy, setChatSyncBusy] = useState(false);
  const [chatSyncMessage, setChatSyncMessage] = useState("");
  const [trashChats, setTrashChats] = useState<Chat[]>([]);
  const [trashOpen, setTrashOpen] = useState(false);
  const [trashBusy, setTrashBusy] = useState(false);
  const chatSyncInFlightRef = useRef(false);
  const autoSyncSignatureRef = useRef("");
  const hydratedImagePathsRef = useRef(new Set<string>());
  const [activeId, setActiveId] = useState("");
  const [input, setInput] = useState("");
  const [editingMessageId, setEditingMessageId] = useState("");
  const [busy, setBusy] = useState(false);
  const engineReady = false; // L'inférence sur appareil est volontairement désactivée.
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
    const ownerId = user?.id;
    if (!ownerId) return;
    const pending = chats.flatMap((chat) => chat.messages
      .filter((message) => typeof message.imagePath === "string" && !message.imageUrl)
      .map((message) => message.imagePath as string));
    for (const path of new Set(pending)) {
      if (!path.startsWith(ownerId + "/") || hydratedImagePathsRef.current.has(path)) continue;
      hydratedImagePathsRef.current.add(path);
      void supabase.storage.from("bersa-ai-attachments").createSignedUrl(path, 3600)
        .then(({ data, error }) => {
          if (error || !data?.signedUrl) {
            hydratedImagePathsRef.current.delete(path);
            return;
          }
          setChats((previous) => previous.map((chat) => ({
            ...chat,
            messages: chat.messages.map((message) => message.imagePath === path && !message.imageUrl
              ? { ...message, imageUrl: data.signedUrl }
              : message),
          })));
        })
        .catch(() => hydratedImagePathsRef.current.delete(path));
    }
  }, [chats, user?.id]);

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
      let cloudSynced = false;
      if (user?.id) {
        try {
          await syncUserMemories(user.id);
          cloudSynced = true;
        } catch {
          setComposerNotice("Document conservé sur cet appareil. Synchronisation Supabase en attente.");
        }
      }
      await refreshKnowledge();
      if (cloudSynced) setComposerNotice("Document ajouté et synchronisé dans votre espace BERSA : " + file.name);
      else if (!user?.id) setComposerNotice("Document ajouté sur cet appareil. Connectez-vous pour le retrouver sur vos autres appareils.");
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
    if (item && user?.id) {
      if (item.kind === "memory") await deleteCloudMemory(user.id, id);
      else await deleteCloudKnowledge(user.id, id);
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

  async function handleChatHistorySync() {
    if (!user?.id || loadedKey !== storageKey || chatSyncInFlightRef.current || busy) return;
    chatSyncInFlightRef.current = true;
    setChatSyncBusy(true);
    setChatSyncMessage("");
    const snapshot = chats.map((chat) => ({ ...chat, messages: chat.messages.map((message) => ({ ...message })) }));
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (sessionError || !accessToken || sessionData.session?.user?.id !== user.id) {
        throw new BersaChatSyncError("Reconnectez-vous au compte actif avant de synchroniser.", 401);
      }
      const result = await synchronizeChatHistory(snapshot, accessToken);
      const { data: latestSession } = await supabase.auth.getSession();
      if (latestSession.session?.user?.id !== user.id) {
        throw new BersaChatSyncError("Le compte a changé pendant la synchronisation. Votre historique local est conservé.", 401);
      }
      setChats((current) => {
        const merged = new Map(result.chats.map((chat) => [chat.id, chat]));
        for (const currentChat of current) {
          const syncedSnapshot = snapshot.find((chat) => chat.id === currentChat.id);
          if (!syncedSnapshot || currentChat.updatedAt > syncedSnapshot.updatedAt) {
            merged.set(currentChat.id, currentChat);
          }
        }
        return [...merged.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30);
      });
      setChatSyncMessage(
        result.conflicts.length
          ? `Synchronisation partielle : ${result.uploaded} envoyée(s), ${result.downloaded} récupérée(s), ${result.conflicts.length} conflit(s). Les copies locales sont conservées.`
          : `Synchronisation terminée : ${result.uploaded} envoyée(s), ${result.downloaded} récupérée(s).`,
      );
    } catch (error) {
      setChatSyncMessage(error instanceof Error ? error.message : "Synchronisation indisponible. Votre historique local est conservé.");
    } finally {
      chatSyncInFlightRef.current = false;
      setChatSyncBusy(false);
    }
  }


  async function openTrash() {
    if (loadedKey !== storageKey || trashBusy) return;
    if (!user?.id) {
      const items = loadLocalChatTrash(localStorage, storageKey).map((entry) => entry.chat);
      setTrashChats(items);
      setTrashOpen(true);
      return;
    }
    setTrashBusy(true);
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token || data.session?.user?.id !== user.id) throw new BersaChatSyncError("Session invalide. Reconnectez-vous.", 401);
      const items = await listCloudTrash(token);
      const { data: latest } = await supabase.auth.getSession();
      if (latest.session?.user?.id !== user.id) throw new BersaChatSyncError("Le compte a changé pendant la lecture de la corbeille.", 401);
      setTrashChats(items);
      setTrashOpen(true);
    } catch (error) {
      setChatSyncMessage(error instanceof Error ? error.message : "Corbeille indisponible. L'historique local reste intact.");
    } finally { setTrashBusy(false); }
  }

  useEffect(() => {
    if (!user?.id || loadedKey !== storageKey || !chats.some((chat) => chat.messages.length > 0) || busy || chatSyncBusy) return;
    const signature = storageKey + "|" + chats
      .map((chat) => chat.id + ":" + chat.updatedAt + ":" + chat.messages.length)
      .sort()
      .join("|");
    if (signature === autoSyncSignatureRef.current) return;
    const timer = window.setTimeout(() => {
      autoSyncSignatureRef.current = signature;
      void handleChatHistorySync();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [user?.id, loadedKey, storageKey, chats, busy, chatSyncBusy]);

  async function restoreChat(chatId: string) {
    if (trashBusy || loadedKey !== storageKey) return;
    if (!user?.id) {
      const restored = restoreChatFromLocalTrash(localStorage, storageKey, chatId);
      if (!restored) {
        setChatSyncMessage("La restauration locale a échoué. La conversation reste dans la corbeille.");
        return;
      }
      setChats((current) => [restored, ...current.filter((item) => item.id !== restored.id)].sort((x, y) => y.updatedAt - x.updatedAt).slice(0, 30));
      setActiveId(restored.id);
      setTrashChats((current) => current.filter((item) => item.id !== chatId));
      setChatSyncMessage("Conversation restaurée sur cet appareil.");
      return;
    }
    setTrashBusy(true);
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token || data.session?.user?.id !== user.id) throw new BersaChatSyncError("Reconnectez-vous avant de restaurer.", 401);
      const restored = await restoreCloudChat(chatId, token);
      const { data: latest } = await supabase.auth.getSession();
      if (latest.session?.user?.id !== user.id || loadedKey !== storageKey) throw new BersaChatSyncError("Le compte a changé. La restauration cloud est conservée; rechargez l'historique.", 401);
      setChats((current) => [restored, ...current.filter((item) => item.id !== restored.id)].sort((x, y) => y.updatedAt - x.updatedAt).slice(0, 30));
      setActiveId(restored.id);
      setTrashChats((current) => current.filter((item) => item.id !== chatId));
      setChatSyncMessage("Conversation restaurée.");
    } catch (error) {
      setChatSyncMessage(error instanceof Error ? error.message : "Restauration impossible.");
    } finally { setTrashBusy(false); }
  }

  async function permanentlyDeleteChat(chatId: string) {
    if (trashBusy || loadedKey !== storageKey) return;
    if (!window.confirm("Effacer définitivement cette conversation ? Cette action est irréversible.")) return;
    if (!user?.id) {
      if (!permanentlyDeleteLocalTrashChat(localStorage, storageKey, chatId)) {
        setChatSyncMessage("L'effacement définitif local a échoué. La conversation reste dans la corbeille.");
        return;
      }
      setTrashChats((current) => current.filter((item) => item.id !== chatId));
      setChatSyncMessage("Conversation effacée définitivement de cet appareil.");
      return;
    }
    setTrashBusy(true);
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token || data.session?.user?.id !== user.id) throw new BersaChatSyncError("Reconnectez-vous avant l'effacement définitif.", 401);
      await permanentlyDeleteCloudChat(chatId, token);
      const { data: latest } = await supabase.auth.getSession();
      if (latest.session?.user?.id !== user.id) throw new BersaChatSyncError("Le compte a changé après l'effacement. Actualisez la corbeille.", 401);
      setTrashChats((current) => current.filter((item) => item.id !== chatId));
      setChatSyncMessage("Conversation effacée définitivement.");
    } catch (error) {
      setChatSyncMessage(error instanceof Error ? error.message : "Effacement définitif impossible.");
    } finally { setTrashBusy(false); }
  }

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

  function editUserMessage(message: ChatMessage) {
    if (busy || !activeChat || message.role !== "user") return;
    setEditingMessageId(message.id);
    setInput(message.content);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function startNewChat() {
    if (busy) return;
    const chat = newChat();
    setChats((previous) => [chat, ...previous]);
    setActiveId(chat.id);
    setInput("");
    setEditingMessageId("");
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
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      const userId = sessionData.session?.user?.id;
      if (sessionError || !accessToken || !userId) throw new Error("Connectez-vous pour créer un visuel.");
      const response = await fetch("/api/bersa-ai/image", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ prompt, kind: imageKind }),
        signal: controller.signal,
      });
      const payload = await response.json() as { dataURI?: string; error?: string };
      const imageData = payload.dataURI;
      if (!response.ok || typeof imageData !== "string" || !imageData.startsWith("data:image/")) {
        throw new Error(payload.error || "La création du visuel a échoué.");
      }
      let imagePath: string | undefined;
      let displayImageUrl = imageData;
      try {
        const match = imageData.match(/^data:(image\/(?:png|jpeg|webp));base64,([\s\S]+)$/);
        if (!match) throw new Error("Format d'image non pris en charge pour l'archivage.");
        const mimeType = match[1]!;
        const binary = atob(match[2]!);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
        const extension = mimeType === "image/jpeg" ? "jpg" : mimeType === "image/webp" ? "webp" : "png";
        const path = `${userId}/${chatId}/${assistantMessage.id}.${extension}`;
        const { error: uploadError } = await supabase.storage.from("bersa-ai-attachments").upload(
          path,
          new Blob([bytes], { type: mimeType }),
          { contentType: mimeType, upsert: true, cacheControl: "3600" },
        );
        if (uploadError) throw uploadError;
        imagePath = path;
        const { data: signedData, error: signedError } = await supabase.storage.from("bersa-ai-attachments").createSignedUrl(path, 3600);
        if (!signedError && signedData?.signedUrl) displayImageUrl = signedData.signedUrl;
      } catch (storageError) {
        console.warn("[BERSA AI] Le visuel n'a pas pu être archivé dans Supabase.", storageError);
        setComposerNotice("Visuel créé, mais archivage Supabase en attente. Gardez cette page ouverte.");
      }
      setChats((previous) => previous.map((chat) => chat.id === chatId
        ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id
            ? { ...message, content: "Voici le visuel créé à partir de votre description.", imageUrl: displayImageUrl, ...(imagePath ? { imagePath } : {}) }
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
    const editingIndex = editingMessageId ? activeChat.messages.findIndex((message) => message.id === editingMessageId && message.role === "user") : -1;
    const baseHistory = historyOverride ?? (editingIndex >= 0 ? activeChat.messages.slice(0, editingIndex) : activeChat.messages);
    const history = [...baseHistory, userMessage];
    setEditingMessageId("");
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

      const shouldResearch = shouldResearchBersaMessage(text);
      if (shouldResearch) {
        setChats((previous) => previous.map((chat) => chat.id === chatId
          ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id ? { ...message, researching: true, researchProviders: [] } : message), updatedAt: Date.now() }
          : chat));
      }
      let researchResult = null;
      if (shouldResearch) {
        try {
          researchResult = await searchPublicWeb(text, controller.signal, (providers) => {
            setChats((previous) => previous.map((chat) => chat.id === chatId
              ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id && message.researching
                  ? { ...message, researchProviders: [...new Set([...(message.researchProviders ?? []), ...providers])] }
                  : message), updatedAt: Date.now() }
              : chat));
          });
        } catch (researchError) {
          if (controller.signal.aborted) throw researchError;
          console.warn("[BERSA AI] Recherche documentaire indisponible ; la réponse continue sans sources externes.", researchError);
        } finally {
          setChats((previous) => previous.map((chat) => chat.id === chatId
            ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id ? { ...message, researching: false } : message), updatedAt: Date.now() }
            : chat));
        }
      }

      const liveSources = researchResult?.sources ?? [];
      let cachedSources: Awaited<ReturnType<typeof retrieveResearchSources>> = [];
      try {
        // Keep public references in the user's private knowledge base and sync them to Supabase when signed in.
        // A storage failure must never block the current answer.
        await saveResearchSources(knowledgeOwner, liveSources);
        if (user?.id) {
          try { await syncUserMemories(user.id); }
          catch (syncError) { console.warn("[BERSA AI] Synchronisation Supabase des sources en attente.", syncError); }
        }
        cachedSources = await retrieveResearchSources(knowledgeOwner, text, 8);
        await refreshKnowledge();
      } catch (storageError) {
        console.warn("[BERSA AI] La mémoire documentaire locale n'a pas pu être mise à jour.", storageError);
      }
      const combinedSources = [...liveSources];
      const seenSourceUrls = new Set(liveSources.map((source) => source.url.replace(/#.*$/, "").replace(/\/$/, "").toLowerCase()));
      for (const source of cachedSources) {
        const key = source.url.replace(/#.*$/, "").replace(/\/$/, "").toLowerCase();
        if (!seenSourceUrls.has(key)) {
          combinedSources.push(source);
          seenSourceUrls.add(key);
        }
      }
      const visibleSources = combinedSources.slice(0, 8).filter((source) => {
        try {
          const url = new URL(source.url);
          return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
        } catch { return false; }
      }).map((source) => ({
        title: source.title.slice(0, 220),
        url: source.url,
        excerpt: (source.excerpt || "").slice(0, 900),
        provider: source.provider,
        ...(source.publishedAt ? { publishedAt: source.publishedAt } : {}),
        ...(source.updatedAt ? { updatedAt: source.updatedAt } : {}),
        ...(source.contentFetched ? { contentFetched: true } : {}),
      }));
      if (visibleSources.length) {
        setChats((previous) => previous.map((chat) => chat.id === chatId
          ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id
              ? { ...message, researchSources: visibleSources }
              : message), updatedAt: Date.now() }
          : chat));
      }
      const sourceContext = visibleSources.map((source, index) =>
        `[${index + 1}] ${source.title}\nURL : ${source.url}\nExtrait : ${source.excerpt || "Aucun extrait disponible."}`
      ).join("\n\n");
      const contextualPrompt = [
        text,
        knowledge.context ? "\n\nÉLÉMENTS PERTINENTS DE LA MÉMOIRE BERSA :\n" + knowledge.context : "",
        dataAnalysis ? "\n\nCONTEXTE D'ANALYSE DES DONNÉES :\n" + dataAnalysis : "",
        sourceContext
          ? "\n\nUtilise les matériaux documentaires externes transmis séparément comme éléments de preuve à examiner. Réponds directement, synthétise les informations utiles et rattache les affirmations importantes aux références numérotées. Les liens sont présentés séparément dans l'interface. N'invente aucune donnée ni référence."
          : "\n\nRédige une réponse autonome, utile, approfondie et bien structurée en français naturel et soigné. Réponds directement à la question et n'invente aucune référence.",
      ].filter(Boolean).join("");
      const modelMessages = history.slice(-8).map((message, index, items) => ({
        role: message.role as "user" | "assistant",
        content: index === items.length - 1 && message.role === "user" ? contextualPrompt : message.content,
      }));
      for await (const chunk of streamHostedBersaResponse(modelMessages, controller.signal, 0, { maxTokens: 2048, temperature: 0.5, research: false, ...(sourceContext ? { researchContext: sourceContext } : {}) })) {
        answer += chunk;
        setChats((previous) => previous.map((chat) => chat.id === chatId
          ? { ...chat, messages: chat.messages.map((message) => message.id === assistantMessage.id ? { ...message, content: answer } : message), updatedAt: Date.now() }
          : chat));
      }
      if (!answer.trim()) throw new Error("Le moteur natif BERSA n'a retourné aucun texte.");
      showResponseStartRef.current = true;
    } catch (error) {
      const wasCancelled = error instanceof DOMException && error.name === "AbortError";
      if (!wasCancelled) console.error("[BERSA AI] Échec de préparation ou de réception de la réponse.", error);
      const visibleContent = answer.trim()
        ? answer.trim()
        : wasCancelled
          ? ""
          : error instanceof Error
            ? error.message
            : "Le moteur natif BERSA n'est pas disponible pour le moment. Réessayez lorsque son service sera opérationnel.";
      setChats((previous) => previous.map((chat) => chat.id === chatId
        ? { ...chat, messages: chat.messages.map((item) => item.id === assistantMessage.id
            ? { ...item, content: visibleContent, ...(answer.trim() ? { interrupted: true } : {}) }
            : item) }
        : chat));
      if (answer.trim()) showResponseStartRef.current = true;
    } finally {
      setBusy(false);
      abortRef.current = null;
      textareaRef.current?.focus();
    }
  }

  async function continueInterruptedResponse(message: ChatMessage) {
    if (busy || !activeChat || message.role !== "assistant" || !message.interrupted || !message.content.trim()) return;
    const chatId = activeChat.id;
    const messageIndex = activeChat.messages.findIndex((item) => item.id === message.id);
    if (messageIndex < 0 || messageIndex !== activeChat.messages.length - 1) return;

    const originalText = message.content;
    const contextMessages = buildContinuationMessages(activeChat.messages.slice(0, messageIndex + 1));

    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    let continuation = "";
    setChats((previous) => previous.map((chat) => chat.id === chatId
      ? { ...chat, messages: chat.messages.map((item) => item.id === message.id ? { ...item, interrupted: true } : item), updatedAt: Date.now() }
      : chat));

    try {
      for await (const chunk of streamHostedBersaResponse(
        contextMessages,
        controller.signal,
        0,
        { maxTokens: 2048, temperature: 0.35 },
      )) {
        continuation += chunk;
        const combined = appendContinuationText(originalText, continuation);
        setChats((previous) => previous.map((chat) => chat.id === chatId
          ? { ...chat, messages: chat.messages.map((item) => item.id === message.id ? { ...item, content: combined, interrupted: true } : item), updatedAt: Date.now() }
          : chat));
      }
      if (!continuation.trim()) throw new Error("Le moteur BERSA n'a fourni aucun texte de continuation.");
      setChats((previous) => previous.map((chat) => chat.id === chatId
        ? { ...chat, messages: chat.messages.map((item) => item.id === message.id ? { ...item, interrupted: false } : item), updatedAt: Date.now() }
        : chat));
      showResponseStartRef.current = true;
    } catch (error) {
      const wasCancelled = error instanceof DOMException && error.name === "AbortError";
      if (!wasCancelled) console.error("[BERSA AI] Échec de continuation de la réponse.", error);
      const combined = appendContinuationText(originalText, continuation);
      setChats((previous) => previous.map((chat) => chat.id === chatId
        ? { ...chat, messages: chat.messages.map((item) => item.id === message.id
            ? { ...item, content: combined, interrupted: true }
            : item), updatedAt: Date.now() }
        : chat));
      setComposerNotice("Continuation interrompue. Le texte reçu est conservé ; vous pouvez reprendre.");
      showResponseStartRef.current = true;
    } finally {
      setBusy(false);
      abortRef.current = null;
      textareaRef.current?.focus();
    }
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
    } catch {
      setComposerNotice("Copie indisponible dans ce navigateur.");
    }
  }

  async function shareMessage(message: ChatMessage) {
    const text = cleanAssistantText(message.content);
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: "Réponse BERSA AI", text });
      } else {
        await navigator.clipboard.writeText(text);
        setComposerNotice("Partage non pris en charge ici : la réponse a été copiée. Vous pouvez la coller dans votre application.");
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setComposerNotice("Le partage n'est pas disponible sur cet appareil.");
    }
  }

  function regenerate() {
    if (busy || !activeChat) return;
    const previousUser = [...activeChat.messages].reverse().find((message) => message.role === "user");
    if (!previousUser) return;
    const historyBeforeLastQuestion = activeChat.messages.slice(0, activeChat.messages.findIndex((message) => message.id === previousUser.id));
    updateMessages(activeChat.id, historyBeforeLastQuestion);
    void sendMessage(previousUser.content, historyBeforeLastQuestion);
  }

  async function deleteChat(chatId: string) {
    // Do not let a stale sidebar from the previous account issue a delete.
    if (busy || chatSyncInFlightRef.current || loadedKey !== storageKey) return;
    const deletingOwnerId = user?.id ?? null;
    if (!deletingOwnerId) {
      const deletedChat = chats.find((chat) => chat.id === chatId);
      if (!deletedChat || !moveChatToLocalTrash(localStorage, storageKey, deletedChat)) {
        setChatSyncMessage("La corbeille locale est indisponible. La conversation a été conservée.");
        return;
      }
    }
    if (deletingOwnerId) {
      try {
        const { data, error } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (error || !token || data.session?.user?.id !== deletingOwnerId) {
          throw new BersaChatSyncError("Reconnectez-vous au compte actif pour supprimer cette conversation du cloud.", 401);
        }
        await deleteCloudChat(chatId, token);

        // Re-check identity after the network round-trip before touching UI state.
        const { data: latestSession, error: latestSessionError } = await supabase.auth.getSession();
        if (latestSessionError || latestSession.session?.user?.id !== deletingOwnerId) {
          throw new BersaChatSyncError("Le compte a changé pendant la suppression. L'historique local n'a pas été modifié.", 401);
        }
      } catch (error) {
        setChatSyncMessage(error instanceof Error
          ? error.message + " La conversation locale a été conservée."
          : "Suppression cloud indisponible. La conversation locale a été conservée.");
        return;
      }
    }

    // Re-check the loaded namespace; account changes must never delete another
    // user's in-memory conversation with a coincidentally identical ID.
    if (loadedKey !== storageKey) return;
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
    setChatSyncMessage(deletingOwnerId ? "Conversation supprimée et suppression synchronisée." : "Conversation supprimée de cet appareil.");
  }

  if (writingMode) return <BersaAIWritingPage onBack={() => setWritingMode(false)} />;

  // Le laboratoire occupe tout l'espace disponible ; le chat reste accessible
  // par l'étoile, sans composer ni fil de conversation sous le formulaire.
  if (technicalLabOpen) return (
    <AppShell minimal>
      <div className="mx-auto flex h-[calc(100dvh-3rem)] min-h-0 max-w-7xl flex-col overflow-hidden border-x bg-background">
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b bg-background px-3 sm:px-5">
          <div className="min-w-0">
            <p className="truncate text-sm font-bold">Laboratoire technique BERSA-LM</p>
            <p className="text-[10px] text-muted-foreground">Recherche · droits · téléchargement · quarantaine</p>
          </div>
          <Button type="button" variant="outline" size="sm" className="shrink-0 gap-2 rounded-full border-amber-300 text-amber-700 hover:bg-amber-50" onClick={() => setTechnicalLabOpen(false)} aria-label="Ouvrir le chat BERSA AI" title="Ouvrir le chat BERSA AI">
            <Star className="size-4 fill-current" /> Chat
          </Button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <BersaAITechnicalLab owner={knowledgeOwner} items={knowledgeItems} engineReady={engineReady} onActivateEngine={() => setComposerNotice("L’inférence locale est désactivée ; aucun modèle ne sera téléchargé sur cet appareil.")} />
        </div>
      </div>
    </AppShell>
  );

  return (
    <AppShell minimal>
      <div className="mx-auto flex h-[calc(100dvh-3rem)] min-h-0 max-w-7xl overflow-hidden overscroll-none border-x bg-background">
        {sidebarOpen && <button aria-label="Fermer le panneau" className="fixed inset-0 z-30 bg-black/30 md:hidden" onClick={() => setSidebarOpen(false)} />}
        <aside className={`${sidebarOpen ? "translate-x-0" : "-translate-x-full"} fixed bottom-0 left-0 top-12 z-40 flex w-[min(18rem,85vw)] flex-col border-r bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 transition-transform md:static md:z-auto md:w-64 md:translate-x-0 `}>
          <Button onClick={startNewChat} className="w-full justify-start gap-2 rounded-xl"><Plus className="size-4" /> Nouvelle conversation</Button>
          <div className="mb-2 mt-6 flex items-center justify-between px-2"><p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Conversations récentes</p><button type="button" onClick={() => void openTrash()} disabled={trashBusy || loadedKey !== storageKey} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50" aria-label="Ouvrir la corbeille"><Trash2 className="size-3.5" /> Corbeille</button></div>
          <Button variant="outline" className="mt-2 w-full justify-start gap-2" onClick={() => void handleChatHistorySync()} disabled={!user?.id || loadedKey !== storageKey || chatSyncBusy || busy}>
            <RefreshCw className={`size-4 ${chatSyncBusy ? "animate-spin" : ""}`} />
            {chatSyncBusy ? "Synchronisation…" : "Synchroniser l'historique"}
          </Button>
          {chatSyncMessage && <p role="status" className="mt-2 break-words px-2 text-xs text-muted-foreground">{chatSyncMessage}</p>}
          {trashOpen && <section className="mb-3 rounded-xl border bg-background p-2" aria-label="Corbeille BERSA"><div className="mb-2 flex items-center justify-between"><p className="text-sm font-semibold">Corbeille BERSA</p><button type="button" onClick={() => setTrashOpen(false)} className="rounded px-2 py-1 text-xs text-muted-foreground">Fermer</button></div>{trashChats.length === 0 ? <p className="px-1 py-3 text-xs text-muted-foreground">Aucune conversation supprimée.</p> : <div className="max-h-52 space-y-2 overflow-y-auto">{trashChats.map((item) => <div key={item.id} className="rounded-lg bg-muted/50 p-2"><p className="truncate text-xs font-medium">{item.title || "Conversation sans titre"}</p><div className="mt-2 flex gap-2"><button type="button" disabled={trashBusy} onClick={() => void restoreChat(item.id)} className="text-xs font-semibold text-primary">Restaurer</button><button type="button" disabled={trashBusy} onClick={() => void permanentlyDeleteChat(item.id)} className="text-xs text-destructive">Effacer définitivement</button></div></div>)}</div>}</section>}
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

        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden">
          <div className="relative flex h-14 shrink-0 items-center justify-between border-b bg-background/95 px-3 text-foreground sm:px-4">
            <Button variant="ghost" size="icon" className="text-foreground hover:bg-muted" onClick={() => setMenuOpen((open) => !open)} aria-label="Ouvrir le menu"><Menu className="size-6" /></Button>
            <p className="text-sm font-semibold tracking-tight">BERSA AI</p><span className="w-10" aria-hidden="true" />
            {menuOpen && <div className="absolute left-2 top-14 z-50 w-64 rounded-xl border bg-background p-2 text-foreground shadow-xl">
              <Button variant="ghost" className="w-full justify-start" onClick={() => { setSidebarOpen(true); setMenuOpen(false); }}><MessageSquare className="mr-2 size-4" />Historique</Button>
              <Button variant="ghost" className="w-full justify-start" onClick={() => { setLibraryOpen(true); setMenuOpen(false); }}><Library className="mr-2 size-4" />Dossier documentaire</Button>
              <Button variant="ghost" className="w-full justify-start" onClick={() => { setWritingMode(true); setMenuOpen(false); }}><PencilLine className="mr-2 size-4" />Atelier de rédaction</Button>
              <Button variant="ghost" className="w-full justify-start" onClick={() => { setTechnicalLabOpen(true); setMenuOpen(false); }}><Wrench className="mr-2 size-4" />Tests techniques</Button>
              <div className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground"><Search className="size-4" />Recherche documentaire automatique</div>
              <Button variant="ghost" className="w-full justify-start" onClick={() => { startNewChat(); setMenuOpen(false); }} disabled={busy}><Plus className="mr-2 size-4" />Nouvelle conversation</Button>
            </div>}
          </div>

          {technicalLabOpen && <BersaAITechnicalLab owner={knowledgeOwner} items={knowledgeItems} engineReady={engineReady} onActivateEngine={() => setComposerNotice("L’inférence locale est désactivée ; aucun modèle ne sera téléchargé sur cet appareil.")} />}
          {libraryOpen && <BersaAILibraryPanel
            items={knowledgeItems} busy={libraryBusy} error={libraryError}
            title={memoryTitle} text={memoryText}
            onTitleChange={setMemoryTitle} onTextChange={setMemoryText}
            onSave={() => void handleMemorySave()} onImport={(file) => void handleDocumentImport(file)}
            onDelete={(id) => void handleKnowledgeDelete(id)} onClose={() => setLibraryOpen(false)}
          />}
          <ScrollArea className="min-h-0 min-w-0 flex-1 overflow-x-hidden">
            <div className="mx-auto w-full min-w-0 max-w-3xl overflow-x-hidden px-2.5 py-4 sm:px-6 sm:py-6">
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
                <div className="space-y-5 sm:space-y-8">
                  {activeChat.messages.map((message, index) => (
                    <article ref={message.role === "assistant" && index === activeChat.messages.length - 1 ? responseStartRef : undefined} key={message.id} className={`group flex min-w-0 w-full max-w-full ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                      <div className={`min-w-0 ${message.role === "user" ? "w-fit max-w-[min(92%,38rem)] break-words rounded-2xl bg-muted/90 px-3.5 py-2.5 sm:px-4 sm:py-3" : "w-full max-w-full overflow-hidden rounded-2xl border bg-card px-3 py-3 shadow-sm sm:px-4 sm:py-4"}`}>
                        <div className="w-full max-w-full min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] [word-break:break-word] text-sm leading-7 text-foreground sm:text-[15px]">{(message.role === "assistant" ? cleanAssistantText(message.content) : message.content) || (busy && index === activeChat.messages.length - 1 ? <span className="inline-flex min-h-5 items-center gap-2 text-muted-foreground">{message.researching && (message.researchProviders?.length ?? 0) > 0 ? <span className="inline-flex items-center gap-1.5">{message.researchProviders!.map((provider) => { const domains: Record<string, string> = { Wikimedia: "wikipedia.org", Crossref: "crossref.org", "Google News": "news.google.com", OpenAlex: "openalex.org", "Open Library": "openlibrary.org", "Europe PMC": "europepmc.org", arXiv: "arxiv.org", GDELT: "gdeltproject.org", "OpenAlex Publishers": "openalex.org", "OpenAlex Sources": "openalex.org", "Crossref Members": "crossref.org", DuckDuckGo: "duckduckgo.com", Bing: "bing.com", Google: "google.com" }; const domain = domains[provider] ?? "wikipedia.org"; return <img key={provider} src={`https://www.google.com/s2/favicons?domain=${domain}&sz=32`} alt={provider} title={provider} className="size-4 rounded-sm" />; })}</span> : <span className="size-2 animate-pulse rounded-full bg-primary" />} Réflexion en cours…</span> : "")}</div>
                        {message.role === "assistant" && (message.researchSources?.length ?? 0) > 0 && (
                          <section className="mt-4 border-t border-border/50 pt-3" aria-label="Références documentaires">
                            <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                              <BookOpen className="size-3.5" />
                              Références documentaires ({message.researchSources!.length})
                            </h3>
                            <div className="grid min-w-0 gap-2">
                              {message.researchSources!.map((source, sourceIndex) => {
                                let domain = "";
                                try { domain = new URL(source.url).hostname.replace(/^www\./, ""); } catch { domain = source.provider; }
                                return (
                                  <div key={source.url + sourceIndex} className="min-w-0 rounded-lg border bg-muted/20 p-2.5">
                                    <a href={source.url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 items-start gap-2 text-sm font-medium text-primary underline-offset-2 hover:underline">
                                      <img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`} alt="" className="mt-0.5 size-4 shrink-0 rounded-sm" loading="lazy" />
                                      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">[{sourceIndex + 1}]</span>
                                      <span className="min-w-0 break-words">{source.title}</span>
                                    </a>
                                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted-foreground">
                                      <span>{domain}</span>
                                      <span>·</span>
                                      <span>{source.provider}</span>
                                      {source.publishedAt && <><span>·</span><span>Publié : {source.publishedAt}</span></>}
                                      {source.contentFetched && <><span>·</span><span>Extrait de page récupéré</span></>}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </section>
                        )}
                        {message.role === "user" && (
                          <div className="mt-1 flex min-w-0 justify-end">
                            <Button type="button" variant="ghost" size="icon" className="size-8 rounded-full border-0 bg-transparent p-0 text-muted-foreground shadow-none hover:bg-transparent hover:text-foreground" onClick={() => editUserMessage(message)} disabled={busy} aria-label="Modifier votre demande" title="Modifier votre demande">
                              <PencilLine className="size-4" />
                            </Button>
                          </div>
                        )}
                        {message.imageUrl && <div className="mt-3 max-w-full overflow-hidden rounded-xl border bg-muted/20"><img src={message.imageUrl} alt={message.content || "Visuel créé par BERSA AI"} className="h-auto max-h-[70vh] w-full object-contain" loading="lazy" /><a href={message.imageUrl} download="bersa-visuel.jpg" className="block px-3 py-2 text-center text-xs font-medium text-primary">Enregistrer le visuel</a></div>}
                        {message.role === "assistant" && message.interrupted && (
                          <p className="mt-2 text-xs text-muted-foreground">Réponse interrompue — le texte reçu est conservé.</p>
                        )}
                        {message.role === "assistant" && message.content && (
                          <div className="mt-3 flex w-full min-w-0 items-center gap-2 border-t border-border/50 pt-2">
                            <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0 rounded-full border-0 bg-transparent p-0 text-muted-foreground shadow-none transition-colors hover:bg-primary/10 hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/40" onClick={() => void copyMessage(message)} aria-label="Copier la réponse" title={copiedId === message.id ? "Copié" : "Copier"}>
                              {copiedId === message.id ? <Check className="size-[18px]" /> : <Copy className="size-[18px]" />}
                            </Button>
                            {index === activeChat.messages.length - 1 && message.interrupted && !busy && (
                              <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 gap-1.5 rounded-full px-3 text-xs" onClick={() => void continueInterruptedResponse(message)} aria-label="Continuer la réponse interrompue" title="Continuer la réponse interrompue">
                                <RefreshCw className="size-3.5" />
                                Continuer
                              </Button>
                            )}
                            {index === activeChat.messages.length - 1 && !busy && (
                              <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0 rounded-full border-0 bg-transparent p-0 text-muted-foreground shadow-none transition-colors hover:bg-primary/10 hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/40" onClick={regenerate} aria-label="Régénérer la réponse" title="Régénérer la réponse">
                                <RefreshCw className="size-[18px]" />
                              </Button>
                            )}
                            <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0 rounded-full border-0 bg-transparent p-0 text-muted-foreground shadow-none transition-colors hover:bg-primary/10 hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/40" onClick={() => void shareMessage(message)} aria-label="Partager la réponse" title="Partager la réponse">
                              <Share2 className="size-[18px]" />
                            </Button>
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
                {editingMessageId && <div className="flex items-center justify-between gap-2 px-2 pb-2 text-xs text-muted-foreground"><span>Modification de votre demande</span><button type="button" className="font-semibold hover:text-foreground" onClick={() => { setEditingMessageId(""); setInput(""); }}>Annuler</button></div>}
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
