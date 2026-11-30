import React, { useEffect, useState } from "react";
import { X, Sparkles, Upload, FileText, Check, ChevronRight, ChevronLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { importGenerationFile } from "@/lib/redaction-center/generation-client";
import type { ModelItem, GenerationFormData, AcademicLevel, DocumentLength, JurisdictionCode } from "@/lib/redaction-center/redaction-types";

interface Props {
  model: ModelItem;
  isOpen: boolean;
  onClose: () => void;
  onGenerate: (data: GenerationFormData) => void;
}

export const DocumentGenerationModal: React.FC<Props> = ({ model, isOpen, onClose, onGenerate }) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [subject, setSubject] = useState("");
  const [academicLevel, setAcademicLevel] = useState<AcademicLevel>("graduat_licence");
  const [language, setLanguage] = useState("Français");
  const [length, setLength] = useState<DocumentLength>("court");
  const [instructions, setInstructions] = useState("");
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
      if (raw) { const d = JSON.parse(raw); setSubject(d.subject ?? ""); setInstructions(d.instructions ?? ""); setLanguage(d.language ?? "Français"); setLength(d.length ?? "court"); setExistingPlan(d.existingPlan ?? ""); }
    } catch {}
    setRestored(true);
  }, [model.id]);
  useEffect(() => {
    if (!restored) return;
    try { localStorage.setItem(`bersa_document_form_${model.id}`, JSON.stringify({ subject, instructions, language, length, existingPlan })); } catch {}
  }, [restored, model.id, subject, instructions, language, length, existingPlan]);
  if (!isOpen) return null;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, asPlan = false) => {
    const file = e.target.files?.item(0); if (!file) return;
    setUploading(true);
    try {
      const attachment = await importGenerationFile(file);
      if (asPlan && attachment.type === "text") setExistingPlan(attachment.content);
      else setAttachedFiles(prev => [...prev.filter(f => f.name !== attachment.name), attachment].slice(-3));
    } catch (error) { toast.error(error instanceof Error ? error.message : "Import impossible."); }
    finally { setUploading(false); e.target.value = ""; }
  };

  const handleLaunch = () => {
    if (!subject.trim()) return;
    onGenerate({
      modelId: model.id,
      category: model.category,
      title: model.title,
      subject,
      ...(model.category === "personnalises" ? { academicLevel } : {}),
      language,
      length,
      instructions,
      attachments: attachedFiles,
      scope,
      selectedSections: scope === "complet" ? [] : selectedSections,
      ...(model.jurisdictionAware ? { jurisdiction } : {}),
      ...(existingPlan.trim() ? { existingPlan: existingPlan.trim() } : {}),
    });
  };

  const toggleSection = (id: string) => {
    setSelectedSections((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]
    );
  };

  return (
    <div className="generation-form fixed inset-0 z-50 bg-background flex flex-col" role="dialog" aria-modal="true" aria-label={model.title}>
      <div className="bg-background w-full h-full flex flex-col">
        {/* En-tête */}
        <div className="px-6 py-5 bg-primary text-primary-foreground flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-base font-bold bg-background uppercase tracking-wider">
                {model.badge || "Modèle BERSA"}
              </span>
              <span className="text-base text-foreground">Étape {step} sur 2</span>
            </div>
            <h2 className="text-xl font-bold mt-1 font-serif">{model.title}</h2>
            
          </div>
          <Button onClick={onClose} className="p-2 rounded-full hover:bg-background transition-colors text-primary-foreground">
            <X className="w-5 h-5" />
          </Button>
        </div>

        {/* Corps du formulaire */}
        <div className="generation-form-body overflow-y-auto flex-1 space-y-6">
          {step === 1 && (
            <>
              <div>
                <label className="block text-lg font-bold text-foreground dark:text-foreground mb-1.5">
                  Quel est le sujet ou l'objet de votre document ? <span className="text-foreground">*</span>
                </label>
                <textarea
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Ex : L'impact de la numérisation sur les procédures d'enregistrement des entreprises en RDC."
                  rows={3}
                  className="w-full rounded-md border border-input dark:border-border p-3 text-lg focus:ring-2 ring-ring focus:outline-none dark:bg-background"
                />
              </div>

              {model.category === "personnalises" && (
                <div>
                  <label className="block text-lg font-semibold text-foreground dark:text-foreground mb-1.5">
                    Niveau académique
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {[
                      { id: "secondaire", label: "Secondaire" },
                      { id: "graduat_licence", label: "Graduat / Licence" },
                      { id: "master", label: "Master" },
                      { id: "doctorat", label: "Doctorat" },
                      { id: "professionnel", label: "Professionnel" },
                    ].map((lvl) => (
                      <Button
                        key={lvl.id}
                        type="button"
                        onClick={() => setAcademicLevel(lvl.id as AcademicLevel)}
                        className={`py-2 px-3 text-base rounded-md border font-medium transition-all ${
                          academicLevel === lvl.id
                            ? "bg-background text-primary-foreground border-input shadow-sm"
                            : "bg-background dark:bg-muted text-foreground dark:text-foreground border-input dark:border-border hover:bg-background"
                        }`}
                      >
                        {lvl.label}
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              {model.jurisdictionAware && (
                <div>
                  <label className="block text-lg font-semibold text-foreground dark:text-foreground mb-1.5">
                    Pays / Juridiction applicable
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: "RDC", label: "Rép. Dém. du Congo (RDC)" },
                      { id: "FR", label: "France" },
                      { id: "BE", label: "Belgique" },
                    ].map((jur) => (
                      <Button
                        key={jur.id}
                        type="button"
                        onClick={() => setJurisdiction(jur.id as JurisdictionCode)}
                        className={`py-2 px-3 text-base rounded-md border font-medium transition-all ${
                          jurisdiction === jur.id
                            ? "bg-background text-primary-foreground border-input shadow-sm"
                            : "bg-background dark:bg-muted text-foreground dark:text-foreground border-input dark:border-border hover:bg-background"
                        }`}
                      >
                        {jur.label}
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-lg font-semibold text-foreground dark:text-foreground mb-1.5">
                    Langue de rédaction
                  </label>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="w-full rounded-md border border-input dark:border-border p-2.5 text-lg dark:bg-background"
                  >
                    <option value="Français">Français</option>
                    <option value="Anglais">Anglais</option>
                    <option value="Espagnol">Espagnol</option>
                    <option value="Portugais">Portugais</option>
                  </select>
                </div>
                <div>
                  <label className="block text-lg font-semibold text-foreground dark:text-foreground mb-1.5">
                    Longueur souhaitée
                  </label>
                  <select
                    value={length}
                    onChange={(e) => setLength(e.target.value as DocumentLength)}
                    className="w-full rounded-md border border-input dark:border-border p-2.5 text-lg dark:bg-background"
                  >
                    <option value="court">Court (~3 000 mots)</option>
                    <option value="moyen">Moyen (~7 000 mots)</option>
                    <option value="long">Long (~15 000 mots)</option>
                    <option value="tres_long">Très long (~30 000 mots)</option>
                  </select>
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div>
                <label className="block text-lg font-semibold text-foreground dark:text-foreground mb-1.5">
                  Consignes spécifiques & exigences de l'encadreur
                </label>
                <textarea
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Ajoutez vos consignes spécifiques, l'angle d'analyse, auteurs à inclure ou éléments particuliers à respecter."
                  rows={4}
                  className="w-full rounded-md border border-input dark:border-border p-3 text-lg focus:ring-2 ring-ring focus:outline-none dark:bg-background"
                />
              </div>

              <div><label className="block text-lg font-semibold mb-2">Plan existant</label>
                <textarea aria-label="Plan existant" value={existingPlan} onChange={e => setExistingPlan(e.target.value)} rows={4} className="w-full border border-input bg-background rounded-md p-3 text-lg" />
                <label className="flex gap-2 items-center py-3 text-primary cursor-pointer"><Upload />Importer mon plan<input aria-label="Importer mon plan" type="file" accept=".pdf,.doc,.docx,.txt" className="hidden" disabled={uploading} onChange={e => void handleFileUpload(e, true)} /></label>
              </div>
              {model.sections && model.sections.length > 0 && (
                <div>
                  <label className="block text-lg font-semibold text-foreground dark:text-foreground mb-1.5">
                    Périmètre de rédaction
                  </label>
                  <div className="flex gap-4 mb-3 text-lg">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        checked={scope === "complet"}
                        onChange={() => setScope("complet")}
                        className="text-foreground"
                      />
                      <span>Document complet</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        checked={scope === "sections"}
                        onChange={() => setScope("sections")}
                        className="text-foreground"
                      />
                      <span>Sections choisies</span>
                    </label>
                  </div>

                  {scope === "sections" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-background dark:bg-muted p-3 rounded-md border border-input dark:border-border">
                      {model.sections.map((sec) => (
                        <Button
                          key={sec.id}
                          type="button"
                          onClick={() => toggleSection(sec.id)}
                          className={`flex items-center gap-2 p-2 rounded-lg text-base font-medium text-left transition-colors ${
                            selectedSections.includes(sec.id)
                              ? "bg-background text-primary-foreground"
                              : "bg-background dark:bg-background text-foreground dark:text-foreground border border-input dark:border-border"
                          }`}
                        >
                          <div
                            className={`w-4 h-4 rounded flex items-center justify-center border ${
                              selectedSections.includes(sec.id) ? "border-input bg-background" : "border-input"
                            }`}
                          >
                            {selectedSections.includes(sec.id) && <Check className="w-3 h-3 text-primary-foreground" />}
                          </div>
                          <span>{sec.title}</span>
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-lg font-semibold text-foreground dark:text-foreground mb-1.5">
                  Fichiers de référence (plan, guide, instructions DOCX/PDF/TXT)
                </label>
                <div className="flex items-center gap-3">
                  <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-md border border-dashed border-input bg-background dark:bg-background text-foreground dark:text-foreground text-base font-bold hover:bg-background transition-colors">
                    <Upload className="w-4 h-4" />
                    <span>Ajouter un fichier</span>
                    <input type="file" accept=".docx,.pdf,.txt" onChange={e => void handleFileUpload(e)} className="hidden" />
                  </label>
                  {attachedFiles.length > 0 && (
                    <span className="text-base text-foreground dark:text-muted-foreground flex items-center gap-1">
                      <FileText className="w-4 h-4 text-foreground" />
                      {attachedFiles.length} fichier(s) joint(s)
                    </span>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Pied d'action */}
        <div className="px-6 py-4 bg-background dark:bg-muted/50 border-t border-input dark:border-border flex items-center justify-between">
          {step === 2 ? (
            <Button variant="outline" onClick={() => setStep(1)} className="rounded-md flex items-center gap-1.5">
              <ChevronLeft className="w-4 h-4" />
              <span>Précédent</span>
            </Button>
          ) : (
            <Button variant="ghost" onClick={onClose} className="rounded-md text-foreground">
              Annuler
            </Button>
          )}

          {step === 1 ? (
            <Button
              onClick={() => setStep(2)}
              disabled={!subject.trim()}
              className="rounded-md bg-background hover:bg-background text-primary-foreground font-bold px-5 flex items-center gap-1.5 shadow-md shadow-blue-500/20"
            >
              <span>Suivant</span>
              <ChevronRight className="w-4 h-4" />
            </Button>
          ) : (
            <Button
              disabled={uploading || !subject.trim()} onClick={handleLaunch}
              className="rounded-md bg-primary hover:bg-primary/90 text-primary-foreground font-extrabold px-6 py-2.5 flex items-center gap-2 shadow-lg shadow-blue-600/30"
            >
              <Sparkles className="w-4 h-4 text-foreground" />
              <span>Générer mon document</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};
