import React, { useState, useEffect } from "react";
import { 
  X, ChevronLeft, ChevronRight, GraduationCap, Award, 
  FileText, Upload, BookOpen, Sparkles, RotateCcw, Check 
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { importGenerationFile } from "@/lib/redaction-center/generation-client";
import { supabase } from "@/integrations/supabase/client";
import type { ModelItem, GenerationFormData } from "@/lib/redaction-center/redaction-types";

interface Props {
  model: ModelItem;
  isOpen: boolean;
  onClose: () => void;
  onStartGeneration: (data: GenerationFormData & { academicPlanMode?: "generate_plan" | "start_writing" }) => void;
}

const STORAGE_KEY = "bersa_academic_thesis_draft";

export const AcademicThesisModal: React.FC<Props> = ({
  model,
  isOpen,
  onClose,
  onStartGeneration,
}) => {
  const isThese = model.id === "these_doctorat";
  const [restored, setRestored] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);

  // Étape 1 : Sujet & Niveau
  const [subject, setSubject] = useState("");
  const [domain, setDomain] = useState("Droit");
  const [level, setLevel] = useState(isThese ? "Doctorat" : "Master 2");

  // Étape 2 : Institution
  const [country, setCountry] = useState("RDC");
  const [university, setUniversity] = useState("");
  const [faculty, setFaculty] = useState("");
  const [docType, setDocType] = useState(isThese ? "Thèse de doctorat" : "Mémoire de fin d'études");

  // Étape 3 : Directives & Plan
  const [instructions, setInstructions] = useState("");
  const [planOption, setPlanOption] = useState<"suggested" | "existing">("suggested");
  const [existingPlanText, setExistingPlanText] = useState("");
  const [attachedFiles, setAttachedFiles] = useState<{ name: string; type: string; content: string }[]>([]);

  // Étape 4 : Paramètres
  const [wordCount, setWordCount] = useState<"3000" | "6000" | "10000" | "15000" | "20000" | "30000" | "50000" | "80000" | "100000" | "120000" | "150000">("20000");
  const [tone, setTone] = useState("Académique formelle & fluide");
  const [citationStyle, setCitationStyle] = useState("APA (7e édition)");
  const [language, setLanguage] = useState("Français");
  const [currentUid, setCurrentUid] = useState<string>("");

  useEffect(() => {
    void supabase.auth.getUser().then(({ data: u }) => {
      const uid = u.user?.id ?? "";
      setCurrentUid(uid);
      if (!uid) { setRestored(true); return; }
      try {
        const saved = localStorage.getItem(`${STORAGE_KEY}_${uid}_${model.id}`);
        if (saved) {
          const d = JSON.parse(saved);
          if (d.subject) setSubject(d.subject);
          if (d.domain) setDomain(d.domain);
          if (d.level) setLevel(d.level);
          if (d.country) setCountry(d.country);
          if (d.university) setUniversity(d.university);
          if (d.faculty) setFaculty(d.faculty);
          if (d.docType) setDocType(d.docType);
          if (d.instructions) setInstructions(d.instructions);
          if (d.planOption) setPlanOption(d.planOption);
          if (d.existingPlanText) setExistingPlanText(d.existingPlanText);
          if (d.wordCount) setWordCount(d.wordCount);
          if (d.tone) setTone(d.tone);
          if (d.language) setLanguage(d.language);
          if (d.citationStyle) setCitationStyle(d.citationStyle);
        }
      } catch {}
      setRestored(true);
    });
  }, [model.id]);

  useEffect(() => {
    if (!restored || !currentUid) return;
    try {
      localStorage.setItem(
        `${STORAGE_KEY}_${currentUid}_${model.id}`,
        JSON.stringify({
          subject, domain, level, country, university, faculty,
          docType, instructions, planOption, existingPlanText,
          wordCount, tone, language, citationStyle,
        })
      );
    } catch {}
  }, [
    restored, currentUid, model.id, subject, domain, level, country, university, faculty,
    docType, instructions, planOption, existingPlanText,
    wordCount, tone, language, citationStyle,
  ]);

  const handleReset = () => {
    if (currentUid) localStorage.removeItem(`${STORAGE_KEY}_${currentUid}_${model.id}`);
    localStorage.removeItem(`${STORAGE_KEY}_${model.id}`);
    setSubject("");
    setDomain("Droit");
    setLevel(isThese ? "Doctorat" : "Master 2");
    setCountry("RDC");
    setUniversity("");
    setFaculty("");
    setDocType(isThese ? "Thèse de doctorat" : "Mémoire de fin d'études");
    setInstructions("");
    setPlanOption("suggested");
    setExistingPlanText("");
    setAttachedFiles([]);
    setWordCount("20000");
    setTone("Académique formelle & fluide");
    setCitationStyle("APA (7e édition)");
    setLanguage("Français");
    setStep(1);
  };
  
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, asPlan = false) => {
    const file = e.target.files?.item(0);
    if (!file) return;
    setUploading(true);
    try {
      const attachment = await importGenerationFile(file);
      if (asPlan && attachment.type === "text") {
        setExistingPlanText(attachment.content);
        setPlanOption("existing");
        toast.success("Plan importé avec succès.");
      } else {
        setAttachedFiles(prev => [...prev.filter(f => f.name !== attachment.name), attachment].slice(-5));
        if (asPlan) {
          setPlanOption("suggested");
          toast.success("Fichier d'appui joint pour l'analyse.");
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Import impossible.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleLaunch = (mode: "generate_plan" | "start_writing") => {
    if (!subject.trim()) {
      setStep(1);
      return;
    }

    const compiledInstructions = `
[CADRE SCIENTIFIQUE]
- Type : ${docType} (${level})
- Domaine : ${domain}
- Institution : ${university || "Non précisée"} (${faculty || "Non précisée"}), ${country}
- Norme de citation : ${citationStyle}
- Tonalité : ${tone}
- Volume cible : environ ${wordCount} mots (tolérance de ± 10 %, sans répétition artificielle)

[CONSIGNES PARTICULIÈRES]
${instructions || "Aucune consigne spécifique"}

${planOption === "existing" && existingPlanText.trim() ? `[PLAN FOURNI PAR L'AUTEUR]\n${existingPlanText}` : "[PLAN] Structuration scientifique complète requise."}
    `.trim();

    onStartGeneration({
      modelId: model.id,
      category: model.category,
      title: subject.trim(),
      subject,
      language,
      length: Number(wordCount) <= 6000 ? "court" : Number(wordCount) <= 10000 ? "moyen" : Number(wordCount) <= 20000 ? "long" : "tres_long",
      wordCount: Number(wordCount),
      instructions: compiledInstructions,
      citationStyle,
      tone,
      academicLevel: /doctorat/i.test(level) ? "doctorat" : /master/i.test(level) ? "master" : "graduat_licence",
      country,
      jurisdiction: country === "RDC" ? "RDC" : country === "France" ? "FR" : country === "Belgique" ? "BE" : "AUTRE",
      institution: [university, faculty].filter(Boolean).join(" — "),
      attachments: attachedFiles,
      scope: "complet",
      selectedSections: [],
      academicPlanMode: "generate_plan", // Toujours générer et valider le plan d'abord
      ...(planOption === "existing" && existingPlanText.trim() ? { existingPlan: existingPlanText.trim() } : {}),
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-3xl max-h-[92vh] bg-white dark:bg-slate-900 rounded-xl shadow-2xl flex flex-col overflow-hidden border border-slate-200 dark:border-slate-800 animate-in fade-in zoom-in-95 duration-200">
        
        {/* En-tête BERSA */}
        <div className="bg-[#1E3A8A] text-white px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
              {isThese ? <Award className="w-5 h-5 text-amber-300" /> : <GraduationCap className="w-5 h-5 text-amber-300" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold font-serif truncate">{model.title}</h2>
              <p className="text-xs text-blue-100">Étape {step} sur 5 — {step === 1 ? "Sujet & Niveau" : step === 2 ? "Cadre universitaire" : step === 3 ? "Plan & Consignes" : step === 4 ? "Volume & Style" : "Validation"}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button onClick={handleReset} title="Réinitialiser" className="p-1.5 rounded-md hover:bg-white/10 text-blue-100 hover:text-white transition-colors">
              <RotateCcw className="w-4 h-4" />
            </button>
            <button onClick={onClose} title="Fermer" className="p-1.5 rounded-md hover:bg-white/10 text-blue-100 hover:text-white transition-colors">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Barre d'étapes visuelle */}
        <div className="grid grid-cols-5 gap-1 px-5 py-2 bg-slate-50 dark:bg-slate-850 border-b border-slate-100 dark:border-slate-800">
          {[1, 2, 3, 4, 5].map((s) => (
            <div key={s} className={`h-1.5 rounded-full transition-all ${s <= step ? "bg-[#1E3A8A] dark:bg-blue-500" : "bg-slate-200 dark:bg-slate-700"}`} />
          ))}
        </div>

        {/* Corps des étapes */}
        <div className="overflow-y-auto flex-1 p-5 space-y-4 text-slate-800 dark:text-slate-100">
          
          {/* ÉTAPE 1 */}
          {step === 1 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">
                  Sujet ou Titre de recherche <span className="text-rose-500">*</span>
                </label>
                <textarea
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Ex : L'efficacité des garanties constitutionnelles du droit de propriété en RDC..."
                  rows={3}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-[#1E3A8A] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">Domaine d'étude</label>
                  <select
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-[#1E3A8A]"
                  >
                    <option value="Droit">Droit & Sciences juridiques</option>
                    <option value="Économie">Économie & Gestion</option>
                    <option value="Sciences politiques & sociales">Sciences politiques & sociales</option>
                    <option value="Santé">Santé & Médecine</option>
                    <option value="Informatique">Informatique & Technologies</option>
                    <option value="Lettres">Lettres & Sciences humaines</option>
                    <option value="Sciences exactes">Sciences exactes & Ingénierie</option>
                    <option value="Autre">Autre domaine</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">Niveau académique</label>
                  <select
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-[#1E3A8A]"
                  >
                    <option value="Licence">Licence / Graduat</option>
                    <option value="Master 1">Master 1</option>
                    <option value="Master 2">Master 2 / D.E.A.</option>
                    <option value="Doctorat">Doctorat / Ph.D</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* ÉTAPE 2 */}
          {step === 2 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">Pays de l'université</label>
                  <select
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-[#1E3A8A]"
                  >
                    <option value="RDC">République Démocratique du Congo (RDC)</option>
                    <option value="Congo-Brazzaville">Congo-Brazzaville</option>
                    <option value="France">France</option>
                    <option value="Belgique">Belgique</option>
                    <option value="Canada">Canada</option>
                    <option value="Sénégal">Sénégal</option>
                    <option value="Côte d'Ivoire">Côte d'Ivoire</option>
                    <option value="Cameroun">Cameroun</option>
                    <option value="Autre">Autre pays</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">Type de document</label>
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-[#1E3A8A]"
                  >
                    <option value="Mémoire de fin d'études">Mémoire de fin d'études</option>
                    <option value="Travail de Fin de Cycle (TFC)">Travail de Fin de Cycle (TFC)</option>
                    <option value="Thèse de doctorat">Thèse de doctorat</option>
                    <option value="Dissertation académique">Dissertation académique</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">Université / Institution</label>
                <input
                  type="text"
                  value={university}
                  onChange={(e) => setUniversity(e.target.value)}
                  placeholder="Ex : Université de Kinshasa (UNIKIN), UPC, UPN..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-[#1E3A8A]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">Faculté / Département</label>
                <input
                  type="text"
                  value={faculty}
                  onChange={(e) => setFaculty(e.target.value)}
                  placeholder="Ex : Faculté de Droit / Droit Privé et Judiciaire"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-[#1E3A8A]"
                />
              </div>
            </div>
          )}
              {/* ÉTAPE 3 : Consignes & Choix du Plan */}
          {step === 3 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">
                  Consignes de l'encadreur ou exigences de forme (facultatif)
                </label>
                <textarea
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Ex : Développer particulièrement l'aspect jurisprudentiel, inclure des données quantitatives..."
                  rows={3}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-[#1E3A8A]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">
                  Structure et élaboration du plan
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPlanOption("suggested")}
                    className={`p-3 rounded-lg border text-left transition-all flex flex-col gap-1 ${
                      planOption === "suggested"
                        ? "border-[#1E3A8A] bg-blue-50/60 dark:bg-blue-950/40 text-[#1E3A8A] dark:text-blue-200 ring-2 ring-[#1E3A8A]"
                        : "border-slate-200 dark:border-slate-700 hover:border-slate-300 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${planOption === "suggested" ? "border-[#1E3A8A] bg-[#1E3A8A]" : "border-slate-400"}`}>
                        {planOption === "suggested" && <Check className="w-3 h-3 text-white" />}
                      </div>
                      <span className="font-bold text-sm">Génération automatique du plan</span>
                    </div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 pl-6">
                      L'Assistant BERSA conçoit un plan scientifique rigoureux et validable.
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPlanOption("existing")}
                    className={`p-3 rounded-lg border text-left transition-all flex flex-col gap-1 ${
                      planOption === "existing"
                        ? "border-[#1E3A8A] bg-blue-50/60 dark:bg-blue-950/40 text-[#1E3A8A] dark:text-blue-200 ring-2 ring-[#1E3A8A]"
                        : "border-slate-200 dark:border-slate-700 hover:border-slate-300 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${planOption === "existing" ? "border-[#1E3A8A] bg-[#1E3A8A]" : "border-slate-400"}`}>
                        {planOption === "existing" && <Check className="w-3 h-3 text-white" />}
                      </div>
                      <span className="font-bold text-sm">Saisir ou importer mon plan</span>
                    </div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 pl-6">
                      Vous fournissez les chapitres déjà arrêtés avec votre promoteur.
                    </span>
                  </button>
                </div>

                <div className="mt-2.5 flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#1E3A8A] dark:text-blue-400 hover:bg-blue-50/50 cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Importer un plan (DOCX, PDF, TXT)</span>
                    <input type="file" accept=".pdf,.doc,.docx,.txt" className="hidden" disabled={uploading} onChange={(e) => void handleFileUpload(e, true)} />
                  </label>
                  {attachedFiles.length > 0 && (
                    <span className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" /> {attachedFiles.length} document(s) joint(s)
                    </span>
                  )}
                </div>

                {planOption === "existing" && (
                  <textarea
                    value={existingPlanText}
                    onChange={(e) => setExistingPlanText(e.target.value)}
                    placeholder="Collez ici votre plan : Introduction, Chapitre 1 (Section 1...), Chapitre 2..."
                    rows={4}
                    className="w-full mt-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-[#1E3A8A]"
                  />
                )}
              </div>
            </div>
          )}

          {/* ÉTAPE 4 : Volumes étendus jusqu'à 150 000 mots */}
          {step === 4 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                  Volume de rédaction souhaité (minimum garanti, peut être dépassé)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[
                    { val: "3000", label: "3 000 mots", desc: "~10-12 pages" },
                    { val: "6000", label: "6 000 mots", desc: "~20-25 pages" },
                    { val: "10000", label: "10 000 mots", desc: "~35-40 pages" },
                    { val: "15000", label: "15 000 mots", desc: "~50-55 pages" },
                    { val: "20000", label: "20 000 mots", desc: "~60-80 pages (défaut)" },
                    { val: "30000", label: "30 000 mots", desc: "~100-120 pages" },
                    { val: "50000", label: "50 000 mots", desc: "~170-200 pages · Thèse" },
                    { val: "80000", label: "80 000 mots", desc: "~270-320 pages · Livre, thèse" },
                    { val: "100000", label: "100 000 mots", desc: "~350-400 pages · Grande thèse" },
                    { val: "120000", label: "120 000 mots", desc: "~420-480 pages · Traité complet" },
                    { val: "150000", label: "150 000 mots", desc: "~500+ pages · Somme doctorale" },
                  ].map((item) => (
                    <button
                      key={item.val}
                      type="button"
                      onClick={() => setWordCount(item.val as any)}
                      className={`flex flex-col items-center justify-center p-3 rounded-lg border text-center transition-all ${
                        wordCount === item.val
                          ? "border-[#1E3A8A] bg-[#1E3A8A] text-white shadow-md ring-2 ring-[#1E3A8A]"
                          : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <span className="text-sm font-bold leading-tight">{item.label}</span>
                      <span className={`text-[11px] mt-1 leading-snug ${wordCount === item.val ? "text-blue-100" : "text-slate-500 dark:text-slate-400"}`}>
                        {item.desc}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">Tonalité</label>
                  <select
                    value={tone}
                    onChange={(e) => setTone(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-[#1E3A8A]"
                  >
                    <option value="Académique formelle & fluide">Académique formelle & fluide</option>
                    <option value="Analytique approfondie">Analytique approfondie</option>
                    <option value="Critique et argumentative">Critique et argumentative</option>
                    <option value="Descriptive et méthodologique">Descriptive et méthodologique</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">Langue</label>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-[#1E3A8A]"
                  >
                    <option value="Français">Français</option>
                    <option value="Anglais">Anglais</option>
                    <option value="Espagnol">Espagnol</option>
                    <option value="Portugais">Portugais</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">Norme de citation</label>
                  <select
                    value={citationStyle}
                    onChange={(e) => setCitationStyle(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-[#1E3A8A]"
                  >
                    <option value="APA (7e édition)">APA (7e édition)</option>
                    <option value="Chicago">Chicago</option>
                    <option value="Harvard">Harvard</option>
                    <option value="MLA">MLA</option>
                    <option value="Vancouver">Vancouver</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* ÉTAPE 5 : Récapitulatif et Actions */}
          {step === 5 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="bg-slate-50 dark:bg-slate-850 rounded-xl p-4 border border-slate-200 dark:border-slate-800 space-y-2 text-xs sm:text-sm">
                <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-700 pb-2">
                  <span className="font-semibold text-slate-500">Sujet de recherche :</span>
                  <span className="font-bold text-slate-900 dark:text-white text-right max-w-sm">{subject || "(Non défini)"}</span>
                </div>
                <div className="flex justify-between border-b border-slate-200 dark:border-slate-700 pb-2">
                  <span className="font-semibold text-slate-500">Niveau & Domaine :</span>
                  <span className="text-slate-800 dark:text-slate-200">{level} — {domain}</span>
                </div>
                <div className="flex justify-between border-b border-slate-200 dark:border-slate-700 pb-2">
                  <span className="font-semibold text-slate-500">Institution :</span>
                  <span className="text-slate-800 dark:text-slate-200">{university || "Non précisée"} ({country})</span>
                </div>
                <div className="flex justify-between border-b border-slate-200 dark:border-slate-700 pb-2">
                  <span className="font-semibold text-slate-500">Volume & Style :</span>
                  <span className="text-slate-800 dark:text-slate-200">~{wordCount} mots | {citationStyle}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-slate-500">Structure du plan :</span>
                  <span className="text-slate-800 dark:text-slate-200">{planOption === "suggested" ? "Plan automatique BERSA" : "Plan personnalisé"}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  disabled={uploading || !subject.trim()}
                  onClick={() => handleLaunch("generate_plan")}
                  className="w-full py-3 px-4 rounded-lg border-2 border-[#1E3A8A] text-[#1E3A8A] dark:text-blue-400 hover:bg-[#1E3A8A]/10 font-bold flex items-center justify-center gap-2 transition-all"
                >
                  <BookOpen className="w-4 h-4" />
                  GÉNÉRER MON PLAN SCIENTIFIQUE
                </button>
                <button
                  type="button"
                  disabled={uploading || !subject.trim()}
                  onClick={() => handleLaunch("start_writing")}
                  className="w-full py-3 px-4 rounded-lg bg-[#1E3A8A] hover:bg-[#1E3A8A]/90 text-white font-bold flex items-center justify-center gap-2 shadow-lg shadow-blue-900/20 transition-all"
                >
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  {isThese ? "COMMENCER MA THÈSE" : "COMMENCER MON MÉMOIRE"}
                </button>
              </div>
            </div>
          )}

        </div>

        {/* Pied de navigation avec les couleurs officielles BERSA */}
        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-850 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <Button
            type="button"
            variant="outline"
            onClick={() => setStep((s) => Math.max(1, s - 1) as any)}
            disabled={step === 1}
            className="border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-sm px-4 py-2 rounded-lg flex items-center gap-1.5"
          >
            <ChevronLeft className="w-4 h-4" />
            Précédent
          </Button>

          {step < 5 && (
            <Button
              type="button"
              onClick={() => {
                if (step === 1 && !subject.trim()) {
                  toast.error("Veuillez renseigner le sujet de recherche.");
                  return;
                }
                setStep((s) => Math.min(5, s + 1) as any);
              }}
              disabled={step === 1 && !subject.trim()}
              className="bg-[#1E3A8A] hover:bg-[#1E3A8A]/90 text-white font-bold text-sm px-6 py-2 rounded-lg flex items-center gap-1.5 shadow-md shadow-blue-900/20"
            >
              Suivant
              <ChevronRight className="w-4 h-4" />
            </Button>
          )}
        </div>

      </div>
    </div>
  );
};
                    
