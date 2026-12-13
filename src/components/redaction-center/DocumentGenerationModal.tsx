import React, { useEffect, useState } from "react";
import { X, Sparkles, Upload, FileText, CheckCircle2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { GenerationFormData, ModelItem } from "@/lib/redaction-center/redaction-types";
import type { Attachment } from "@/lib/attachments";
import { importGenerationFile } from "@/lib/redaction-center/generation-client";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  model: ModelItem;
  onStartGeneration: (data: GenerationFormData & { academicPlanMode?: "generate_plan" | "start_writing" }) => void;
}

export function DocumentGenerationModal({ isOpen, onClose, model, onStartGeneration }: Props) {
  const [subject, setSubject] = useState("");
  const [instructions, setInstructions] = useState("");
  const [language, setLanguage] = useState("Français");
  const [length, setLength] = useState<"court" | "moyen" | "long" | "tres_long" | "personnalise">("moyen");
  const [wordCount, setWordCount] = useState<number>(20000);
  const [citationStyle, setCitationStyle] = useState("APA (7e édition)");
  const [methodology, setMethodology] = useState("Mixte (quantitative & qualitative)");
  const [targetAudience, setTargetAudience] = useState("");
  const [institution, setInstitution] = useState("");
  const [literaryGenre, setLiteraryGenre] = useState("Essai / Réflexion");
  const [attachedFiles, setAttachedFiles] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [existingPlan, setExistingPlan] = useState("");
  const [restored, setRestored] = useState(false);
  const [currentUid, setCurrentUid] = useState<string>("");

  // Restauration exclusive liée au compte utilisateur connecté
  useEffect(() => {
    void supabase.auth.getUser().then(({ data: u }) => {
      const uid = u.user?.id ?? "";
      setCurrentUid(uid);
      if (!uid) { setRestored(true); return; }
      try {
        const raw = localStorage.getItem(`bersa_document_form_${uid}_${model.id}`);
        if (raw) {
          const d = JSON.parse(raw);
          setSubject(d.subject ?? "");
          setInstructions(d.instructions ?? "");
          setLanguage(d.language ?? "Français");
          setLength(d.length ?? "moyen");
          setWordCount(d.wordCount ?? 20000);
          setCitationStyle(d.citationStyle ?? "APA (7e édition)");
          setMethodology(d.methodology ?? "Mixte (quantitative & qualitative)");
          setTargetAudience(d.targetAudience ?? "");
          setInstitution(d.institution ?? "");
          setLiteraryGenre(d.literaryGenre ?? "Essai / Réflexion");
          setExistingPlan(d.existingPlan ?? "");
        }
      } catch {}
      setRestored(true);
    });
  }, [model.id]);

  // Sauvegarde cloisonnée par utilisateur
  useEffect(() => {
    if (!restored || !currentUid) return;
    try {
      localStorage.setItem(`bersa_document_form_${currentUid}_${model.id}`, JSON.stringify({
        subject, instructions, language, length, wordCount,
        citationStyle, methodology, targetAudience, institution, literaryGenre, existingPlan
      }));
    } catch {}
  }, [restored, currentUid, model.id, subject, instructions, language, length, wordCount, citationStyle, methodology, targetAudience, institution, literaryGenre, existingPlan]);

  if (!isOpen) return null;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, asPlan = false) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const att = await importGenerationFile(file);
      if (asPlan) {
        setExistingPlan(att.content);
        toast.success(`Plan importé depuis ${file.name}`);
      } else {
        setAttachedFiles(prev => [...prev.filter(f => f.name !== att.name), att]);
        toast.success(`Fichier ${file.name} joint au contexte`);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Erreur de lecture du fichier");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleGenerate = (mode: "generate_plan" | "start_writing") => {
    if (!subject.trim()) {
      toast.error("Veuillez renseigner le sujet de votre document");
      return;
    }

    const extra: string[] = [];
    if (instructions.trim()) extra.push(instructions.trim());
    if (/article|revue|protocole/.test(model.id)) extra.push(`Méthodologie : ${methodology}`, `Norme de citation : ${citationStyle}`);
    if (/livre|ebook|roman/.test(model.id)) extra.push(`Genre : ${literaryGenre}`, targetAudience ? `Public visé : ${targetAudience}` : '');
    if (/rapport|stage|pratique|cas/.test(model.id) && institution) extra.push(`Organisme / Entreprise : ${institution}`);
    if (/expose|dissertation/.test(model.id) && targetAudience) extra.push(`Auditoire : ${targetAudience}`);

    const payload: GenerationFormData & { academicPlanMode?: "generate_plan" | "start_writing" } = {
      modelId: model.id,
      category: model.category,
      scope: "complet",
      selectedSections: [],
      title: subject,
      subject,
      instructions: extra.filter(Boolean).join('\n\n'),
      language,
      length: wordCount <= 6000 ? "court" : wordCount <= 10000 ? "moyen" : wordCount <= 20000 ? "long" : "tres_long",
      wordCount,
      tone: "Académique formelle & fluide",
      citationStyle,
      institution,
      attachments: attachedFiles,
      ...(existingPlan.trim() ? { existingPlan: existingPlan.trim() } : {}),
      academicPlanMode: mode,
    };

    onStartGeneration(payload);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative flex max-h-[92vh] w-full max-w-2xl flex-col rounded-xl border border-border bg-card text-card-foreground shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold">{model.title}</h2>
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <ShieldCheck className="h-3 w-3 text-emerald-600" />
                Données chiffrées & isolées sur votre compte
              </p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4 text-sm">
          <div className="space-y-1.5">
            <Label htmlFor="subject" className="font-semibold text-foreground">Sujet ou Titre du document *</Label>
            <Input id="subject" placeholder="Ex: L'impact de l'intelligence artificielle sur l'économie circulaire…" value={subject} onChange={e => setSubject(e.target.value)} />
          </div>

     <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
    <div>
  <label className="text-xs font-semibold text-foreground mb-1.5 block">Volume minimum souhaité :</label>
  <select
    value={wordCount}
    onChange={e => setWordCount(Number(e.target.value))}
    className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs shadow-xs focus:outline-hidden focus:ring-1 focus:ring-ring"
  >
    <option value={3000}>Court · ~3 000 mots (~10-12 p.)</option>
    <option value={6000}>Standard court · ~6 000 mots (~20 p.)</option>
    <option value={10000}>Mémoire intermédiaire · ~10 000 mots (~30-35 p.)</option>
    <option value={20000}>Mémoire complet · ~20 000 mots (~65-70 p.)</option>
    <option value={30000}>Mémoire approfondi · ~30 000 mots (~100 p.)</option>
    <option value={50000}>Thèse standard · ~50 000 mots (~170 p.)</option>
    <option value={80000}>Grande thèse / Ouvrage · ~80 000 mots (~270 p.)</option>
    <option value={100000}>Majeur doctoral · ~100 000 mots (~330 p.)</option>
    <option value={120000}>Grand traité doctoral · ~120 000 mots (~400 p.)</option>
    <option value={150000}>Encyclopédique universitaire · ~150 000 mots (~500+ p.)</option>
  </select>
</div> 
            <div className="space-y-1.5">
              <Label className="font-semibold text-foreground">Langue de rédaction</Label>
              <select value={language} onChange={e => setLanguage(e.target.value)} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring">
                <option value="Français">Français</option>
                <option value="Anglais">Anglais</option>
              </select>
            </div>
          </div>

          {/article|revue|protocole/.test(model.id) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-muted/40 border border-border">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Norme de citation</Label>
                <select value={citationStyle} onChange={e => setCitationStyle(e.target.value)} className="w-full rounded border bg-background p-1.5 text-xs">
                  <option value="APA (7e édition)">APA (7e édition)</option>
                  <option value="Chicago Notes & Bibliographie">Chicago</option>
                  <option value="Harvard">Harvard</option>
                  <option value="Vancouver">Vancouver</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Méthodologie</Label>
                <Input value={methodology} onChange={e => setMethodology(e.target.value)} className="h-8 text-xs" />
              </div>
            </div>
          )}

          {/livre|ebook|roman/.test(model.id) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-muted/40 border border-border">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Genre littéraire</Label>
                <Input value={literaryGenre} onChange={e => setLiteraryGenre(e.target.value)} placeholder="Essai, Fiction, Manuel…" className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Public visé</Label>
                <Input value={targetAudience} onChange={e => setTargetAudience(e.target.value)} placeholder="Grand public, Professionnels…" className="h-8 text-xs" />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="instructions" className="font-semibold text-foreground">Consignes et contexte spécifiques</Label>
            <Textarea id="instructions" rows={3} placeholder="Problématique, cadre conceptuel, questions de recherche…" value={instructions} onChange={e => setInstructions(e.target.value)} />
          </div>

          <div className="space-y-2 rounded-lg border border-dashed border-border p-3 bg-muted/20">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span>Fichiers de cadrage joints</span>
              <label className="flex items-center gap-1.5 cursor-pointer text-primary hover:underline">
                <Upload className="h-3.5 w-3.5" />
                <span>{uploading ? "Importation…" : "Joindre un document (PDF/Word/Image)"}</span>
                <input type="file" accept=".pdf,.docx,.doc,.txt,.png,.jpg,.jpeg" className="hidden" disabled={uploading} onChange={e => void handleFileUpload(e, false)} />
              </label>
            </div>
            {attachedFiles.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {attachedFiles.map(f => (
                  <span key={f.name} className="flex items-center gap-1 text-xs rounded bg-muted px-2 py-1 text-muted-foreground">
                    <FileText className="h-3 w-3 text-primary" />
                    {f.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-end gap-2 border-t border-border px-6 py-4 bg-muted/10">
          <Button variant="outline" onClick={onClose} className="w-full sm:w-auto">Annuler</Button>
          <Button onClick={() => handleGenerate("generate_plan")} className="w-full sm:w-auto bg-primary text-primary-foreground hover:bg-primary/90 gap-1.5">
            <Sparkles className="h-4 w-4" />
            Élaborer le plan (5 s)
          </Button>
        </div>
      </div>
    </div>
  );
}
