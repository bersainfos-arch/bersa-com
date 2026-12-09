import React, { useEffect, useState } from "react";
import { X, Sparkles, Upload, FileText, Check, ChevronRight, ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { importGenerationFile } from "@/lib/redaction-center/generation-client";
import type { ModelItem, GenerationFormData, AcademicLevel, DocumentLength, JurisdictionCode } from "@/lib/redaction-center/redaction-types";

interface Props {
  model: ModelItem;
  isOpen: boolean;
  onClose: () => void;
  onGenerate?: (data: GenerationFormData) => void;
  onStartGeneration?: (data: GenerationFormData) => void;
}

export const DocumentGenerationModal: React.FC<Props> = ({ model, isOpen, onClose, onGenerate, onStartGeneration }) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [subject, setSubject] = useState("");
  const [academicLevel, setAcademicLevel] = useState<AcademicLevel>("graduat_licence");
  const [language, setLanguage] = useState("Français");
  const [length, setLength] = useState<DocumentLength>("moyen");
  const [wordCount, setWordCount] = useState<number>(20000);
  const [instructions, setInstructions] = useState("");
  const [citationStyle, setCitationStyle] = useState("APA (7e édition)");
  const [methodology, setMethodology] = useState("Mixte (quantitative & qualitative)");
  const [targetAudience, setTargetAudience] = useState("");
  const [institution, setInstitution] = useState("");
  const [literaryGenre, setLiteraryGenre] = useState("Essai / Réflexion");
  const [scope, setScope] = useState<"complet" | "sections">("complet");
  const [selectedSections, setSelectedSections] = useState<string[]>(
    model.sections ? model.sections.map((s) => s.id) : []
  );
  const [jurisdiction, setJurisdiction] = useState<JurisdictionCode>("RDC");
  const [attachedFiles, setAttachedFiles] = useState<{ name: string; type: string; content: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [existingPlan, setExistingPlan] = useState("");
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`bersa_document_form_${model.id}`);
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
  }, [model.id]);

  useEffect(() => {
    if (!restored) return;
    try {
      localStorage.setItem(`bersa_document_form_${model.id}`, JSON.stringify({
        subject, instructions, language, length, wordCount,
        citationStyle, methodology, targetAudience, institution, literaryGenre, existingPlan
      }));
    } catch {}
  }, [restored, model.id, subject, instructions, language, length, wordCount, citationStyle, methodology, targetAudience, institution, literaryGenre, existingPlan]);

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

  const handleLengthChange = (val: string) => {
    const count = parseInt(val, 10);
    setWordCount(count);
    if (count <= 6000) setLength("court");
    else if (count <= 10000) setLength("moyen");
    else if (count <= 20000) setLength("long");
    else setLength("tres_long");
  };

  const handleGenerate = () => {
    if (!subject.trim()) {
      toast.error("Veuillez renseigner le titre ou sujet principal");
      return;
    }
    const extraInstructions = [
      instructions.trim(),
      `Norme de citation requise : ${citationStyle}`,
      methodology ? `Démarche méthodologique : ${methodology}` : "",
      targetAudience ? `Public cible / auditoire : ${targetAudience}` : "",
      institution ? `Institution / Faculté : ${institution}` : "",
      literaryGenre ? `Genre littéraire : ${literaryGenre}` : "",
      `Volume minimum garanti : au moins ${wordCount} mots développés (peut être dépassé sans limite supérieure)`
    ].filter(Boolean).join("\n");

    const callback = onStartGeneration || onGenerate;
    if (callback) {
      callback({
        modelId: model.id,
        category: model.category,
        title: `${model.title} : ${subject.trim()}`,
        subject: subject.trim(),
        academicLevel,
        language,
        length,
        wordCount,
        instructions: extraInstructions,
        citationStyle,
        institution,
        attachments: attachedFiles,
        scope,
        selectedSections: scope === "complet" ? (model.sections?.map(s => s.id) ?? []) : selectedSections,
        jurisdiction,
        ...(existingPlan.trim() ? { existingPlan: existingPlan.trim() } : {}),
      });
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-2xl bg-card border border-border rounded-xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
        <header className="bg-royal text-royal-foreground px-4 py-3 flex items-center justify-between shrink-0">
          <div>
            <div className="text-xs uppercase tracking-wider text-gold font-semibold">{model.category}</div>
            <h2 className="text-base font-bold truncate">{model.title}</h2>
          </div>
          <button onClick={onClose} aria-label="Fermer" className="p-1 hover:bg-white/10 rounded-md transition-colors">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {step === 1 ? (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1 text-foreground">Sujet ou titre du document *</label>
                <input
                  type="text"
                  value={subject}
                  onChange={e => setSubject(e.target.value)}
                  placeholder="Ex : Analyse de l'impact économique du numérique en Afrique centrale"
                  className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm focus:ring-2 focus:ring-primary outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1 text-foreground">Langue</label>
                  <select value={language} onChange={e => setLanguage(e.target.value)} className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm">
                    <option value="Français">Français</option>
                    <option value="Anglais">Anglais</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-foreground">Volume minimum (peut être dépassé)</label>
                  <select value={wordCount.toString()} onChange={e => handleLengthChange(e.target.value)} className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm">
                    <option value="3000">Synthèse (~3 000 mots · ~10-12 p.)</option>
                    <option value="6000">Court (~6 000 mots · ~20-25 p.)</option>
                    <option value="10000">Moyen (~10 000 mots · ~35-40 p.)</option>
                    <option value="20000">Mémoire classique (~20 000 mots · ~60-80 p.)</option>
                    <option value="30000">Mémoire complet (~30 000 mots · ~100-120 p.)</option>
                    <option value="50000">Thèse / Grand volume (50 000 mots · ~170-200 p.)</option>
                    <option value="80000">Mémoire exhaustif / Ouvrage (80 000 mots · ~270-320 p.)</option>
                    <option value="100000">Traité magistral (100 000 mots · ~350-400 p.)</option>
                    <option value="120000">Ouvrage de référence (120 000 mots · ~420-480 p.)</option>
                    <option value="150000">Somme encyclopédique (150 000 mots · ~500+ p.)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1 text-foreground">Norme de citation</label>
                  <select value={citationStyle} onChange={e => setCitationStyle(e.target.value)} className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm">
                    <option value="APA (7e édition)">APA (7e édition)</option>
                    <option value="Chicago">Chicago</option>
                    <option value="Harvard">Harvard</option>
                    <option value="Vancouver">Vancouver</option>
                    <option value="MLA">MLA</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-foreground">Démarche / Méthodologie</label>
                  <select value={methodology} onChange={e => setMethodology(e.target.value)} className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm">
                    <option value="Mixte (quantitative & qualitative)">Mixte (quantitative & qualitative)</option>
                    <option value="Qualitative approfondie">Qualitative approfondie</option>
                    <option value="Quantitative et statistique">Quantitative et statistique</option>
                    <option value="Analytique et doctrinale">Analytique et doctrinale</option>
                    <option value="Littéraire et descriptive">Littéraire et descriptive</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1 text-foreground">Consignes ou instructions particulières</label>
                <textarea
                  value={instructions}
                  onChange={e => setInstructions(e.target.value)}
                  rows={3}
                  placeholder="Objectifs, auteurs clés à mobiliser, questions de recherche prioritaires..."
                  className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1 text-foreground">Plan existant (optionnel)</label>
                <textarea
                  value={existingPlan}
                  onChange={e => setExistingPlan(e.target.value)}
                  rows={6}
                  placeholder="Collez ici votre plan détaillé ou importez un fichier DOCX/PDF ci-dessous..."
                  className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm font-mono text-xs leading-relaxed"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-input bg-muted/50 hover:bg-muted text-xs font-medium transition-colors">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploading ? "Importation..." : "Importer un plan (DOCX / PDF)"}</span>
                  <input type="file" accept=".docx,.pdf,.txt" className="hidden" disabled={uploading} onChange={e => void handleFileUpload(e, true)} />
                </label>
                <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-input bg-muted/50 hover:bg-muted text-xs font-medium transition-colors">
                  <FileText className="h-3.5 w-3.5" />
                  <span>Joindre un document de contexte</span>
                  <input type="file" accept=".docx,.pdf,.txt" className="hidden" disabled={uploading} onChange={e => void handleFileUpload(e, false)} />
                </label>
              </div>

              {attachedFiles.length > 0 && (
                <div className="space-y-1">
                  <span className="text-[11px] font-semibold text-muted-foreground">Fichiers joints :</span>
                  <div className="flex flex-wrap gap-1.5">
                    {attachedFiles.map(f => (
                      <span key={f.name} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-muted text-[11px]">
                        <Check className="h-3 w-3 text-success" /> {f.name}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <footer className="p-3 bg-muted/30 border-t border-border flex justify-between items-center shrink-0">
          {step === 2 ? (
            <Button variant="outline" size="sm" onClick={() => setStep(1)} className="gap-1">
              <ChevronLeft className="h-4 w-4" /> Précédent
            </Button>
          ) : <div />}

          {step === 1 ? (
            <Button size="sm" onClick={() => setStep(2)} disabled={!subject.trim()} className="bg-royal hover:bg-royal/90 text-royal-foreground gap-1">
              Suivant <ChevronRight className="h-4 w-4" />
            </Button>
          ) : (
            <Button size="sm" onClick={handleGenerate} className="bg-royal hover:bg-royal/90 text-royal-foreground gap-1.5 font-semibold">
              <Sparkles className="h-4 w-4 text-gold" /> Lancer la rédaction
            </Button>
          )}
        </footer>
      </div>
    </div>
  );
};
        
