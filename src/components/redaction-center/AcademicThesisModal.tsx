import React, { useState, useEffect } from "react";
import { 
  X, ChevronLeft, ChevronRight, GraduationCap, Award, 
  FileText, Upload, CheckCircle2, BookOpen, Sparkles, RotateCcw 
} from "lucide-react";
import { Button } from "@/components/ui/button";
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
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);

  // Étape 1 : Objet & Niveau
  const [subject, setSubject] = useState("");
  const [domain, setDomain] = useState("Droit");
  const [level, setLevel] = useState(isThese ? "Doctorat" : "Master 2");

  // Étape 2 : Institution
  const [country, setCountry] = useState("RDC");
  const [university, setUniversity] = useState("");
  const [faculty, setFaculty] = useState("");
  const [docType, setDocType] = useState(isThese ? "Thèse de doctorat" : "Mémoire de fin d'études");

  // Étape 3 : Directives & Fichiers
  const [instructions, setInstructions] = useState("");
  const [planOption, setPlanOption] = useState<"suggested" | "existing">("suggested");
  const [existingPlanText, setExistingPlanText] = useState("");
  const [attachedFiles, setAttachedFiles] = useState<{ name: string; type: string; content: string }[]>([]);

  // Étape 4 : Paramètres scientifiques
  const [wordCount, setWordCount] = useState<"6000" | "10000" | "20000" | "30000">("20000");
  const [tone, setTone] = useState("Académique formelle & fluide");
  const [language, setLanguage] = useState("Français");
  const [citationStyle, setCitationStyle] = useState("APA (7e édition)");

  // Restauration automatique du brouillon
  useEffect(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_${model.id}`);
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
    } catch {
      // Ignorer si indisponible
    }
  }, [model.id]);

  // Sauvegarde continue
  useEffect(() => {
    try {
      localStorage.setItem(
        `${STORAGE_KEY}_${model.id}`,
        JSON.stringify({
          subject, domain, level, country, university, faculty,
          docType, instructions, planOption, existingPlanText,
          wordCount, tone, language, citationStyle,
        })
      );
    } catch {
      // Ignorer
    }
  }, [
    model.id, subject, domain, level, country, university, faculty,
    docType, instructions, planOption, existingPlanText,
    wordCount, tone, language, citationStyle,
  ]);

  if (!isOpen) return null;

  const handleReset = () => {
    localStorage.removeItem(`${STORAGE_KEY}_${model.id}`);
    setSubject("");
    setUniversity("");
    setFaculty("");
    setInstructions("");
    setExistingPlanText("");
    setAttachedFiles([]);
    setStep(1);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const file = files[0];
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === "string" ? reader.result : "";
      setAttachedFiles((prev) => [...prev, { name: file.name, type: file.type, content }]);
    };
    reader.readAsText(file);
  };

  const handleLaunch = (mode: "generate_plan" | "start_writing") => {
    if (!subject.trim()) {
      setStep(1);
      return;
    }

    const compiledInstructions = `
[CADRE ACADÉMIQUE]
- Type : ${docType} (${level})
- Domaine : ${domain}
- Institution : ${university || "Non précisée"} (${faculty || "Non précisée"}), ${country}
- Norme de citation : ${citationStyle}
- Tonalité : ${tone}
- Volume estimé : ~${wordCount} mots
- Mode de travail : ${mode === "generate_plan" ? "Élaboration du plan scientifique détaillé" : "Rédaction académique"}

[DIRECTIVES DE L'ENCADREUR & RECHERCHE]
${instructions || "Aucune consigne spécifique"}

${planOption === "existing" && existingPlanText ? `[PLAN FOURNI PAR L'ÉTUDIANT]\n${existingPlanText}` : "[PLAN] À structurer selon les normes scientifiques BERSA"}
    `.trim();

    onStartGeneration({
      modelId: model.id,
      category: model.category,
      title: `${model.title} : ${subject}`,
      subject,
      language,
      length: wordCount === "6000" ? "court" : wordCount === "10000" ? "moyen" : wordCount === "20000" ? "long" : "tres_long",
      instructions: compiledInstructions,
      attachments: attachedFiles,
      scope: "complet",
      selectedSections: [],
      academicPlanMode: mode,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in">
      <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* En-tête avec progression */}
        <div className="bg-gradient-to-r from-blue-900 via-blue-800 to-indigo-950 text-white px-5 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center">
                {isThese ? <Award className="w-5 h-5 text-amber-300" /> : <GraduationCap className="w-5 h-5 text-blue-200" />}
              </div>
              <div>
                <h3 className="text-base font-bold text-white font-serif tracking-wide">{model.title}</h3>
                <p className="text-xs text-blue-200/80">Étape {step} sur 5</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleReset}
                title="Réinitialiser le formulaire"
                className="text-white/60 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                onClick={onClose}
                className="text-white/60 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Barre d'étapes */}
          <div className="grid grid-cols-5 gap-1.5 mt-3 pt-3 border-t border-white/10">
            {[1, 2, 3, 4, 5].map((s) => (
              <div
                key={s}
                className={`h-1.5 rounded-full transition-all ${
                  s <= step ? "bg-amber-400" : "bg-white/20"
                }`}
              />
            ))}
          </div>
        </div>

        {/* Corps des étapes */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4 text-slate-800 text-sm">
          
          {/* ÉTAPE 1 : Objet & Niveau */}
          {step === 1 && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  Sujet ou Titre de recherche <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Ex : L'impact de l'intelligence artificielle sur l'efficacité des décisions judiciaires en RDC..."
                  rows={3}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-100 text-slate-900 text-sm leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Domaine d'étude</label>
                  <select
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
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
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Niveau académique</label>
                  <select
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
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

          {/* ÉTAPE 2 : Contexte institutionnel */}
          {step === 2 && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Pays de l'université</label>
                  <select
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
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
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Type de document</label>
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  >
                    <option value="Mémoire de fin d'études">Mémoire de fin d'études</option>
                    <option value="Travail de Fin de Cycle (TFC)">Travail de Fin de Cycle (TFC)</option>
                    <option value="Thèse de doctorat">Thèse de doctorat</option>
                    <option value="Dissertation académique">Dissertation académique</option>
                    <option value="Autre travail académique">Autre travail académique</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Université ou Institution</label>
                <input
                  type="text"
                  value={university}
                  onChange={(e) => setUniversity(e.target.value)}
                  placeholder="Ex : Université de Kinshasa (UNIKIN), UPC, UPN..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Faculté / Département</label>
                <input
                  type="text"
                  value={faculty}
                  onChange={(e) => setFaculty(e.target.value)}
                  placeholder="Ex : Faculté de Droit / Droit Privé et Judiciaire"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                />
              </div>
            </div>
          )}

          {/* ÉTAPE 3 : Consignes & Plan */}
          {step === 3 && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  Consignes de l'encadreur ou exigences de forme (facultatif)
                </label>
                <textarea
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Ex : Insister sur la jurisprudence constitutionnelle récente, inclure une étude comparative..."
                  rows={3}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Documents de référence (PDF, DOC, DOCX)</label>
                <label className="flex items-center justify-center gap-2 px-4 py-3 border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl cursor-pointer bg-slate-50 hover:bg-blue-50/50 transition-colors">
                  <Upload className="w-4 h-4 text-slate-500" />
                  <span className="text-xs font-medium text-slate-600">Joindre un document ou syllabus d'appui</span>
                  <input type="file" accept=".pdf,.doc,.docx,.txt" onChange={handleFileUpload} className="hidden" />
                </label>
                {attachedFiles.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {attachedFiles.map((f, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs text-blue-900 bg-blue-50 px-2.5 py-1.5 rounded-lg border border-blue-200">
                        <FileText className="w-3.5 h-3.5" />
                        <span className="truncate">{f.name}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Choix de la structure du plan</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPlanOption("suggested")}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      planOption === "suggested"
                        ? "border-blue-600 bg-blue-50/70 text-blue-950 ring-1 ring-blue-500"
                        : "border-slate-200 hover:border-slate-300 bg-white"
                    }`}
                  >
                    <p className="font-semibold text-xs text-blue-900">Plan suggéré par BERSA</p>
                    <p className="text-[11px] text-slate-600 mt-0.5">Structure scientifique rigoureuse en chapitres selon la discipline</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPlanOption("existing")}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      planOption === "existing"
                        ? "border-blue-600 bg-blue-50/70 text-blue-950 ring-1 ring-blue-500"
                        : "border-slate-200 hover:border-slate-300 bg-white"
                    }`}
                  >
                    <p className="font-semibold text-xs text-blue-900">Mon propre plan validé</p>
                    <p className="text-[11px] text-slate-600 mt-0.5">Saisir ou coller directement vos titres et parties</p>
                  </button>
                </div>

                {planOption === "existing" && (
                  <textarea
                    value={existingPlanText}
                    onChange={(e) => setExistingPlanText(e.target.value)}
                    placeholder="Collez ici votre plan : Introduction, Chapitre 1, Chapitre 2..."
                    rows={3}
                    className="w-full mt-2.5 px-3 py-2 rounded-xl border border-slate-300 text-xs focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  />
                )}
              </div>
            </div>
          )}

          {/* ÉTAPE 4 : Paramètres & Style */}
          {step === 4 && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Volume de rédaction estimé</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { val: "6000", label: "6 000 mots", desc: "~20-25 pages" },
                    { val: "10000", label: "10 000 mots", desc: "~35-40 pages" },
                    { val: "20000", label: "20 000 mots", desc: "~60-80 pages (défaut)" },
                    { val: "30000", label: "30 000+ mots", desc: "Thèse & Doctorat" },
                  ].map((item) => (
                    <button
                      key={item.val}
                      type="button"
                      onClick={() => setWordCount(item.val as any)}
                      className={`p-2.5 rounded-xl border text-center transition-all ${
                        wordCount === item.val
                          ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                          : "border-slate-200 hover:border-slate-300 bg-white text-slate-700"
                      }`}
                    >
                      <p className="text-xs font-bold">{item.label}</p>
                      <p className={`text-[10px] mt-0.5 ${wordCount === item.val ? "text-blue-100" : "text-slate-400"}`}>{item.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Tonalité</label>
                  <select
                    value={tone}
                    onChange={(e) => setTone(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white focus:border-blue-600"
                  >
                    <option value="Académique formelle & fluide">Académique formelle & fluide</option>
                    <option value="Analytique approfondie">Analytique approfondie</option>
                    <option value="Critique et argumentative">Critique et argumentative</option>
                    <option value="Descriptive et méthodologique">Descriptive et méthodologique</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Langue</label>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white focus:border-blue-600"
                  >
                    <option value="Français">Français</option>
                    <option value="Anglais">Anglais</option>
                    <option value="Espagnol">Espagnol</option>
                    <option value="Portugais">Portugais</option>
                    <option value="Allemand">Allemand</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Norme bibliographique</label>
                  <select
                    value={citationStyle}
                    onChange={(e) => setCitationStyle(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white focus:border-blue-600"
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

          {/* ÉTAPE 5 : Récapitulatif & Actions */}
          {step === 5 && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-2 text-xs">
                <div className="flex items-start justify-between border-b border-slate-200 pb-2">
                  <span className="font-semibold text-slate-500">Sujet de recherche :</span>
                  <span className="font-bold text-slate-900 text-right max-w-xs">{subject || "(Non défini)"}</span>
                </div>
                <div className="flex justify-between border-b border-slate-200 pb-2">
                  <span className="font-semibold text-slate-500">Niveau & Domaine :</span>
                  <span className="text-slate-800">{level} — {domain}</span>
                </div>
                <div className="flex justify-between border-b border-slate-200 pb-2">
                  <span className="font-semibold text-slate-500">Institution & Pays :</span>
                  <span className="text-slate-800">{university || "Non précisée"} ({country})</span>
                </div>
                <div className="flex justify-between border-b border-slate-200 pb-2">
                  <span className="font-semibold text-slate-500">Volume & Style :</span>
                  <span className="text-slate-800">~{wordCount} mots | {citationStyle}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-slate-500">Structure :</span>
                  <span className="text-slate-800">{planOption === "suggested" ? "Plan automatique BERSA" : "Plan fourni"}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <Button
                  onClick={() => handleLaunch("generate_plan")}
                  variant="outline"
                  className="w-full py-5 rounded-xl border-2 border-blue-900 text-blue-950 font-bold hover:bg-blue-50 flex items-center justify-center gap-2"
                >
                  <BookOpen className="w-4 h-4 text-blue-900" />
                  GÉNÉRER MON PLAN
                </Button>
                <Button
                  onClick={() => handleLaunch("start_writing")}
                  className="w-full py-5 rounded-xl bg-blue-900 hover:bg-blue-950 text-white font-bold flex items-center justify-center gap-2 shadow-md shadow-blue-900/20"
                >
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  COMMENCER MON MÉMOIRE
                </Button>
              </div>
            </div>
          )}

        </div>

        {/* Pied de dialogue de navigation */}
        <div className="bg-slate-50 px-5 py-3.5 border-t border-slate-200 flex items-center justify-between">
          <Button
            variant="ghost"
            onClick={() => setStep((s) => Math.max(1, s - 1) as any)}
            disabled={step === 1}
            className="text-slate-600 hover:text-slate-900 text-xs flex items-center gap-1.5"
          >
            <ChevronLeft className="w-4 h-4" />
            Précédent
          </Button>

          {step < 5 ? (
            <Button
              onClick={() => {
                if (step === 1 && !subject.trim()) return;
                setStep((s) => Math.min(5, s + 1) as any);
              }}
              disabled={step === 1 && !subject.trim()}
              className="bg-blue-900 hover:bg-blue-950 text-white text-xs px-5 py-2 rounded-xl flex items-center gap-1.5 font-semibold"
            >
              Suivant
              <ChevronRight className="w-4 h-4" />
            </Button>
          ) : (
            <span className="text-[11px] text-slate-500 italic">Prêt pour la génération</span>
          )}
        </div>

      </div>
    </div>
  );
};

