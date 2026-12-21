import React, { useEffect, useMemo, useState } from "react";
import { X, ChevronLeft, ChevronRight, Sparkles, Upload, FileText, Check, RotateCcw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { importGenerationFile } from "@/lib/redaction-center/generation-client";
import type { Attachment } from "@/lib/attachments";
import type { GenerationFormData, ModelItem } from "@/lib/redaction-center/redaction-types";

interface Props {
  model: ModelItem;
  isOpen: boolean;
  onClose: () => void;
  onStartGeneration: (data: GenerationFormData & { academicPlanMode?: "generate_plan" | "start_writing" }) => void;
}

const WORD_OPTIONS = [
  { value: 3000, label: "3 000 mots", pages: "10–12 pages" },
  { value: 6000, label: "6 000 mots", pages: "20–25 pages" },
  { value: 10000, label: "10 000 mots", pages: "35–40 pages" },
  { value: 15000, label: "15 000 mots", pages: "50–55 pages" },
  { value: 20000, label: "20 000 mots", pages: "60–80 pages" },
  { value: 30000, label: "30 000 mots", pages: "100–120 pages" },
  { value: 50000, label: "50 000 mots", pages: "170–200 pages" },
  { value: 80000, label: "80 000 mots", pages: "270–320 pages" },
  { value: 100000, label: "100 000 mots", pages: "350–400 pages" },
  { value: 120000, label: "120 000 mots", pages: "environ 420 pages" },
  { value: 150000, label: "150 000 mots", pages: "500 pages et plus" },
];

const stepTitles = ["Sujet & objectifs", "Contexte & public", "Plan & consignes", "Volume & style", "Vérification"];

function profile(modelId: string) {
  if (/roman/.test(modelId)) return { subject: "Titre ou idée centrale du roman", detail: "Genre littéraire", detailPlaceholder: "Roman historique, policier, social, romance…", audience: "Lecteurs visés", context: "Époque et lieu de l'intrigue", contextPlaceholder: "Ex. Kinshasa, époque contemporaine", plan: "Synopsis, personnages et grandes scènes" };
  if (/livre|ebook/.test(modelId)) return { subject: "Titre ou thème du livre", detail: "Angle éditorial / genre", detailPlaceholder: "Essai, manuel, guide pratique, ouvrage scientifique…", audience: "Public cible", context: "Contexte éditorial / domaine", contextPlaceholder: "Domaine, collection ou maison d'édition (facultatif)", plan: "Plan éditorial ou sommaire" };
  if (/rapport_stage/.test(modelId)) return { subject: "Objet du rapport de stage", detail: "Service ou fonction occupée", detailPlaceholder: "Ex. Service juridique, comptabilité, laboratoire…", audience: "Destinataire du rapport", context: "Organisme d'accueil", contextPlaceholder: "Nom de l'entreprise ou institution", plan: "Activités, missions et plan du rapport" };
  if (/etude_cas/.test(modelId)) return { subject: "Sujet ou situation à analyser", detail: "Domaine du cas", detailPlaceholder: "Gestion, droit, santé, organisation…", audience: "Lecteurs visés", context: "Organisation / terrain concerné", contextPlaceholder: "Institution, entreprise ou lieu d'étude", plan: "Faits, données et axes du diagnostic" };
  if (/dissertation/.test(modelId)) return { subject: "Sujet de dissertation", detail: "Discipline", detailPlaceholder: "Droit, philosophie, économie, lettres…", audience: "Niveau d'étude", context: "Cadre ou juridiction", contextPlaceholder: "Ex. RDC, droit constitutionnel…", plan: "Plan dialectique ou thématique" };
  if (/expose/.test(modelId)) return { subject: "Thème de l'exposé", detail: "Discipline / cours", detailPlaceholder: "Intitulé du cours", audience: "Auditoire", context: "Durée de présentation", contextPlaceholder: "Ex. 10, 15 ou 20 minutes", plan: "Axes et messages essentiels" };
  if (/article|revue_litterature|protocole/.test(modelId)) return { subject: "Titre ou question de recherche", detail: "Discipline scientifique", detailPlaceholder: "Droit, médecine, économie, sciences sociales…", audience: "Revue / lectorat cible", context: "Cadre géographique ou institutionnel", contextPlaceholder: "Pays, institution, période étudiée", plan: "Plan, hypothèses ou corpus documentaire" };
  if (/travail_pratique/.test(modelId)) return { subject: "Sujet du travail pratique", detail: "Cours / discipline", detailPlaceholder: "Intitulé du cours ou laboratoire", audience: "Niveau d'étude", context: "Établissement / cadre du TP", contextPlaceholder: "Université, faculté, laboratoire…", plan: "Énoncé, exercices ou démarche à suivre" };
  return { subject: "Sujet ou titre du document", detail: "Domaine / catégorie", detailPlaceholder: "Précisez le domaine", audience: "Public visé", context: "Institution / organisation", contextPlaceholder: "Nom de l'organisation (facultatif)", plan: "Plan ou structure souhaitée" };
}

type SpecializedField = { label: string; placeholder: string };

export function specializedFields(model: ModelItem): SpecializedField[] {
  const id = model.id.toLowerCase();
  const category = model.category;
  if (/these|doctorat/.test(id)) return [
    { label: "Contribution scientifique originale", placeholder: "Ex. Apport inédit, lacune scientifique et valeur ajoutée…" },
    { label: "État de l'art et controverses", placeholder: "Ex. Travaux majeurs, débats, limites des connaissances…" },
    { label: "Cadre doctoral et direction", placeholder: "Ex. École doctorale, laboratoire, directeur, co-encadrement…" },
    { label: "Terrain, corpus et protocole", placeholder: "Ex. Données, population, sources, méthode et validation…" },
  ];
  if (/these|memoire|dissertation|tfc|travail_pratique/.test(id)) return [
    { label: "Établissement, faculté et filière", placeholder: "Ex. Université, faculté, département, option…" },
    { label: "Discipline et niveau exact", placeholder: "Ex. Droit privé, Licence 3, Master…" },
    { label: "Problème, question ou objectifs", placeholder: "Ex. Question centrale et résultats recherchés…" },
    { label: "Terrain, corpus et méthode", placeholder: "Ex. Institution étudiée, période, textes, données, méthode…" },
  ];
  if (/article|art_scientifique|revue_litterature/.test(id)) return [
    { label: "Type d'article et question", placeholder: "Ex. Recherche originale, revue, étude de cas, article doctrinal…" },
    { label: "Revue cible et consignes", placeholder: "Ex. Nom de la revue, longueur, style, consignes auteurs…" },
    { label: "Données, résultats ou corpus", placeholder: "Ex. Résultats réels, corpus, période, matériaux analysés…" },
    { label: "Auteurs et déclarations", placeholder: "Ex. Contributeurs, financement, conflits d'intérêts, éthique…" },
  ];
  if (/protocole|projet_recherche/.test(id)) return [
    { label: "Problématique et objectifs", placeholder: "Ex. Problème à résoudre, objectif général et objectifs spécifiques…" },
    { label: "Méthode et dispositif", placeholder: "Ex. Type d'étude, instruments, procédure, analyse…" },
    { label: "Population, échantillon ou corpus", placeholder: "Ex. Critères, taille prévue, période, sources…" },
    { label: "Calendrier, ressources et budget", placeholder: "Ex. Étapes, échéances, équipe, matériel, financement…" },
  ];

  if (/rapport_stage/.test(id)) return [
    { label: "Organisme et service d'accueil", placeholder: "Ex. Nom de la structure, direction, service…" },
    { label: "Période et encadrement", placeholder: "Ex. Dates, durée, maître de stage…" },
    { label: "Missions réellement effectuées", placeholder: "Ex. Activités, responsabilités et tâches confiées…" },
    { label: "Outils, résultats et difficultés", placeholder: "Ex. Logiciels, méthodes, productions, obstacles…" },
  ];
  if (/rapport|compte_rendu|etude_cas/.test(id)) return [
    { label: "Commanditaire et destinataire", placeholder: "Ex. Direction, institution, responsable de mission…" },
    { label: "Mandat, période et périmètre", placeholder: "Ex. Objet, dates couvertes, services concernés…" },
    { label: "Constats et éléments de preuve", placeholder: "Ex. Faits observés, documents, indicateurs, données…" },
    { label: "Décisions ou recommandations attendues", placeholder: "Ex. Mesures, responsables, échéances…" },
  ];
  if (/ouvrage|livre|ebook|roman/.test(id)) return [
    { label: "Genre et promesse éditoriale", placeholder: "Ex. Essai, manuel, guide, fiction, ouvrage scientifique…" },
    { label: "Lecteurs et niveau visés", placeholder: "Ex. Débutants, professionnels, étudiants, grand public…" },
    { label: "Angle, univers ou progression", placeholder: "Ex. Thèse défendue, intrigue, époque, chapitres…" },
    { label: "Éditeur, collection ou références", placeholder: "Ex. Maison d'édition, consignes, ouvrages de référence…" },
  ];
  if (/note_de_service|note_interne/.test(id)) return [
    { label: "Autorité émettrice et service", placeholder: "Ex. Direction générale, département, responsable habilité…" },
    { label: "Destinataires et périmètre", placeholder: "Ex. Services, agents, sites ou équipes concernés…" },
    { label: "Instruction ou procédure", placeholder: "Ex. Mesure à appliquer, responsable, modalités concrètes…" },
    { label: "Date d'effet et suivi", placeholder: "Ex. Entrée en vigueur, échéance, contrôle, contact…" },
  ];
  if (/proces_verbal|pv_/.test(id) && !/proces_verbal_ag|pv_assemblee|pv_ag/.test(id)) return [
    { label: "Réunion et organe concerné", placeholder: "Ex. Conseil, assemblée, comité, objet de la séance…" },
    { label: "Date, lieu et participants", placeholder: "Ex. Date, heure, lieu, présidence, secrétaire, présence…" },
    { label: "Ordre du jour et débats", placeholder: "Ex. Points examinés, interventions et documents présentés…" },
    { label: "Décisions et signatures prévues", placeholder: "Ex. Résolutions, votes, réserves, personnes habilitées…" },
  ];
  if (/convocation/.test(id)) return [
    { label: "Autorité convocatrice et invités", placeholder: "Ex. Organisme, responsable, personnes ou services invités…" },
    { label: "Objet et ordre du jour", placeholder: "Ex. Motif précis, points à traiter, préparation demandée…" },
    { label: "Date, heure et lieu", placeholder: "Ex. Jour, heure de début, adresse ou lien de réunion…" },
    { label: "Modalités de participation", placeholder: "Ex. Confirmation, pièces à apporter, contact, délai…" },
  ];
  if (/attestation|certificat/.test(id)) return [
    { label: "Organisme émetteur et signataire habilité", placeholder: "Ex. Institution, service, qualité du signataire…" },
    { label: "Personne concernée", placeholder: "Ex. Nom et qualité, uniquement les données nécessaires…" },
    { label: "Fait ou situation attestée", placeholder: "Ex. Fait précis pouvant être confirmé par l'organisme…" },
    { label: "Période et référence justificative", placeholder: "Ex. Dates, registre, dossier ou pièce vérifiable…" },
  ];
  if (/circulaire/.test(id)) return [
    { label: "Autorité émettrice", placeholder: "Ex. Ministère, direction, administration compétente…" },
    { label: "Services et publics destinataires", placeholder: "Ex. Directions, établissements, agents concernés…" },
    { label: "Objet et mesures diffusées", placeholder: "Ex. Règles, instructions, explications et actions attendues…" },
    { label: "Entrée en vigueur et diffusion", placeholder: "Ex. Date, modalités de transmission, contact…" },
  ];
  if (/lettre|correspondance/.test(id)) return [
    { label: "Émetteur et fonction", placeholder: "Ex. Nom, qualité, service ou administration…" },
    { label: "Destinataire et qualité", placeholder: "Ex. Nom, titre, organisme, adresse…" },
    { label: "Objet et références", placeholder: "Ex. Objet précis, lieu, date, numéro si existant…" },
    { label: "Demande ou action attendue", placeholder: "Ex. Décision sollicitée, délai, pièces jointes…" },
  ];
  if (/proces_verbal_ag|pv_assemblee|pv_ag/.test(id)) return [
    { label: "Assemblée et organe compétent", placeholder: "Ex. Assemblée générale ordinaire ou extraordinaire, organe…" },
    { label: "Convocation, présence et quorum", placeholder: "Ex. Convocations, membres présents/représentés, quorum vérifié…" },
    { label: "Ordre du jour et résolutions", placeholder: "Ex. Délibérations, votes, résultats et réserves…" },
    { label: "Signataires et formalités", placeholder: "Ex. Président, secrétaire, certification et dépôt requis…" },
  ];
  if (category === "administratif" || /lettre|note_de_service|convocation|circulaire/.test(id)) return [
    { label: "Émetteur et fonction", placeholder: "Ex. Nom, qualité, service ou administration…" },
    { label: "Destinataire et qualité", placeholder: "Ex. Nom, titre, organisme, adresse…" },
    { label: "Objet, date et référence", placeholder: "Ex. Objet précis, lieu, date, numéro si existant…" },
    { label: "Demande ou action attendue", placeholder: "Ex. Décision sollicitée, délai, pièce jointe…" },
  ];
  if (/contrat/.test(id)) return [
    { label: "Parties et capacité de signature", placeholder: "Ex. Identités, formes juridiques, représentants habilités…" },
    { label: "Objet, durée et territoire", placeholder: "Ex. Prestation, emploi, objet du contrat, durée, lieu…" },
    { label: "Obligations, prix et échéances", placeholder: "Ex. Prestations, rémunération, paiements, délais…" },
    { label: "Garanties, rupture et règlement des litiges", placeholder: "Ex. Responsabilité, résiliation, médiation, juridiction…" },
  ];
  if (/mise_en_demeure/.test(id)) return [
    { label: "Créancier et débiteur", placeholder: "Ex. Identités, qualités, coordonnées de notification…" },
    { label: "Obligation et fondement", placeholder: "Ex. Contrat, facture, engagement ou texte vérifié…" },
    { label: "Faits et pièces justificatives", placeholder: "Ex. Chronologie, relances, montants, documents…" },
    { label: "Délai et demande formelle", placeholder: "Ex. Exécution demandée, délai applicable, mode d'envoi…" },
  ];
  if (/statuts/.test(id)) return [
    { label: "Forme, dénomination et siège", placeholder: "Ex. Forme juridique, nom, adresse du siège…" },
    { label: "Associés et apports", placeholder: "Ex. Fondateurs, apports, répartition, pièces utiles…" },
    { label: "Objet, durée et gouvernance", placeholder: "Ex. Activités, durée, organes, pouvoirs et décisions…" },
    { label: "Régime juridique et formalités", placeholder: "Ex. Pays, OHADA si applicable, immatriculation, clauses…" },
  ];
  if (/requete|conclusions|memoire_juridique/.test(id)) return [
    { label: "Juridiction et procédure", placeholder: "Ex. Juridiction compétente, matière, stade de procédure…" },
    { label: "Parties et qualités procédurales", placeholder: "Ex. Demandeur, défendeur, représentants, adresses utiles…" },
    { label: "Faits et pièces", placeholder: "Ex. Chronologie vérifiable, numéros de pièces, preuves…" },
    { label: "Demandes et fondements à vérifier", placeholder: "Ex. Prétentions, textes, jurisprudence, délais…" },
  ];
  if (category === "juridique" || /contrat|statuts|mise_en_demeure|proces_verbal/.test(id)) return [
    { label: "Parties et qualités", placeholder: "Ex. Identité, forme juridique, représentant habilité…" },
    { label: "Juridiction et droit applicable", placeholder: "Ex. RDC, OHADA, droit du travail, juridiction…" },
    { label: "Objet, obligations et délais", placeholder: "Ex. Engagements, prix, durée, échéances…" },
    { label: "Faits, pièces et clauses particulières", placeholder: "Ex. Chronologie, documents, garanties, résiliation…" },
  ];
  if (/business_plan|business|projet_pro/.test(id)) return [
    { label: "Entreprise, activité et localisation", placeholder: "Ex. Nom du projet, secteur, ville, statut…" },
    { label: "Clients et besoin du marché", placeholder: "Ex. Clients visés, problème résolu, zone de marché…" },
    { label: "Offre, prix et concurrence", placeholder: "Ex. Produits, tarifs, concurrents, avantage…" },
    { label: "Investissement et financement", placeholder: "Ex. Coûts, apports, crédit, revenus attendus…" },
  ];
  if (/affiche_recrutement/.test(id)) return [
    { label: "Employeur et poste à pourvoir", placeholder: "Ex. Organisation, intitulé du poste, lieu de travail…" },
    { label: "Missions et critères indispensables", placeholder: "Ex. Responsabilités principales, diplôme, expérience, compétences…" },
    { label: "Modalités de candidature", placeholder: "Ex. Dossier demandé, adresse ou lien de dépôt, date limite…" },
    { label: "Contact et identité visuelle", placeholder: "Ex. Contact RH, logo autorisé, couleurs, format de l'affiche…" },
  ];
  if (/affiche_formation|affiche_conf/.test(id)) return [
    { label: "Thème et organisateur", placeholder: "Ex. Intitulé, institution, département ou partenaire confirmé…" },
    { label: "Intervenants et programme", placeholder: "Ex. Noms et fonctions confirmés, sujets, objectifs…" },
    { label: "Date, lieu et inscription", placeholder: "Ex. Date, horaires, salle, lien ou contact d'inscription…" },
    { label: "Public et format de diffusion", placeholder: "Ex. Public concerné, dimensions, impression ou réseaux…" },
  ];
  if (/affiche_pub/.test(id)) return [
    { label: "Produit, service et marque", placeholder: "Ex. Offre réelle, nom commercial et description…" },
    { label: "Bénéfice et offre commerciale", placeholder: "Ex. Avantage vérifiable, prix, réduction et conditions…" },
    { label: "Public et appel à l'action", placeholder: "Ex. Clientèle visée, action souhaitée, canal de commande…" },
    { label: "Contacts et identité visuelle", placeholder: "Ex. Téléphone, adresse, site, logo autorisé, format…" },
  ];
  if (/flyer|depliant/.test(id) || category === "flyers") return [
    { label: "Organisation et offre présentée", placeholder: "Ex. Structure, produits, services ou activité…" },
    { label: "Public et besoin auquel répondre", placeholder: "Ex. Clients visés, problème, attentes, zone…" },
    { label: "Avantages, preuves et conditions", placeholder: "Ex. Bénéfices réels, tarifs, modalités, garanties vérifiées…" },
    { label: "Panneaux, contacts et action", placeholder: "Ex. Recto/verso, ordre des volets, coordonnées, appel à l'action…" },
  ];
  if (/invitation/.test(id) || category === "invitations") return [
    { label: "Hôte et nature de l'événement", placeholder: "Ex. Personne ou institution invitante, cérémonie, soutenance…" },
    { label: "Invités et protocole", placeholder: "Ex. Public, titres à afficher, tenue ou consignes éventuelles…" },
    { label: "Date, heure et lieu", placeholder: "Ex. Jour, heure, adresse, salle ou lien…" },
    { label: "Confirmation et message", placeholder: "Ex. RSVP, contact, date limite de réponse, message d'accueil…" },
  ];
  if (/carte_visite/.test(id)) return [
    { label: "Nom et fonction", placeholder: "Ex. Nom à afficher, poste, titre professionnel…" },
    { label: "Organisation et activité", placeholder: "Ex. Entreprise, service, secteur, logo autorisé…" },
    { label: "Coordonnées professionnelles", placeholder: "Ex. Téléphone, e-mail, site, réseaux professionnels…" },
    { label: "Adresse et style souhaité", placeholder: "Ex. Adresse utile, couleurs, format, recto-verso…" },
  ];
  if (/certificat_reussite/.test(id)) return [
    { label: "Organisme et autorité émettrice", placeholder: "Ex. Établissement, service, signataire habilité…" },
    { label: "Bénéficiaire et identité utile", placeholder: "Ex. Nom complet tel qu'il doit apparaître…" },
    { label: "Formation, épreuve ou mérite", placeholder: "Ex. Intitulé exact, période, résultat réellement obtenu…" },
    { label: "Date et références authentiques", placeholder: "Ex. Date de délivrance, registre, numéro s'il existe…" },
  ];
  if (category === "cv" || /^cv_/.test(id)) return [
    { label: "Poste et objectif professionnel", placeholder: "Ex. Fonction recherchée, secteur, type d'organisation…" },
    { label: "Expériences et réalisations", placeholder: "Ex. Employeurs, fonctions, périodes, résultats mesurables…" },
    { label: "Formation et qualifications", placeholder: "Ex. Diplômes, établissements, certifications, années…" },
    { label: "Compétences et coordonnées", placeholder: "Ex. Compétences clés, langues, contacts à afficher…" },
  ];
  if (/support_pedagogique|expose/.test(id)) return [
    { label: "Public apprenant et prérequis", placeholder: "Ex. Classe, filière, niveau, connaissances préalables…" },
    { label: "Programme et compétences", placeholder: "Ex. Matières, objectifs d'apprentissage, compétences…" },
    { label: "Durée et modalités", placeholder: "Ex. Heures, séances, présentiel ou distance…" },
    { label: "Activités et évaluations", placeholder: "Ex. Exercices, travaux pratiques, critères, barème…" },
  ];
  return [
    { label: "Destinataire ou public visé", placeholder: "Ex. Personnes concernées par le document…" },
    { label: "Contexte et objectif", placeholder: "Ex. Situation de départ et résultat attendu…" },
    { label: "Informations essentielles", placeholder: "Ex. Dates, lieux, acteurs, données disponibles…" },
    { label: "Contraintes et résultat attendu", placeholder: "Ex. Normes, délais, format, décision ou livrable…" },
  ];
}

function wordOptionsFor(model: ModelItem) {
  const id = model.id.toLowerCase();
  if (["affiches", "flyers", "invitations"].includes(model.category) || /affiche|flyer|depliant|invitation|carte_visite|certificat_reussite/.test(id)) {
    return [{ value: 100, label: "100 mots", pages: "très court" }, { value: 250, label: "250 mots", pages: "court" }, { value: 400, label: "400 mots", pages: "standard" }, { value: 600, label: "600 mots", pages: "détaillé" }, { value: 1000, label: "1 000 mots", pages: "contenu développé" }];
  }
  if (model.category === "administratif" || model.category === "cv" || /lettre|note_de_service|convocation|attestation|certificat|cv_/.test(id)) {
    return [{ value: 300, label: "300 mots", pages: "1 page" }, { value: 600, label: "600 mots", pages: "1–2 pages" }, { value: 1000, label: "1 000 mots", pages: "2–3 pages" }, { value: 1500, label: "1 500 mots", pages: "3–4 pages" }, { value: 2500, label: "2 500 mots", pages: "4–6 pages" }];
  }
  if (model.category === "juridique") {
    return [{ value: 1000, label: "1 000 mots", pages: "acte court" }, { value: 2500, label: "2 500 mots", pages: "acte détaillé" }, { value: 5000, label: "5 000 mots", pages: "dossier" }, { value: 8000, label: "8 000 mots", pages: "analyse juridique" }, { value: 12000, label: "12 000 mots", pages: "étude approfondie" }];
  }
  if (/business_plan|business|projet_pro/.test(id)) {
    return [{ value: 1500, label: "1 500 mots", pages: "synthèse" }, { value: 3000, label: "3 000 mots", pages: "dossier court" }, { value: 6000, label: "6 000 mots", pages: "plan détaillé" }, { value: 10000, label: "10 000 mots", pages: "dossier complet" }, { value: 15000, label: "15 000 mots", pages: "étude développée" }];
  }
  if (/support_pedagogique|expose/.test(id)) {
    return [{ value: 1000, label: "1 000 mots", pages: "fiche / exposé court" }, { value: 2500, label: "2 500 mots", pages: "séquence" }, { value: 5000, label: "5 000 mots", pages: "cours" }, { value: 8000, label: "8 000 mots", pages: "module" }, { value: 12000, label: "12 000 mots", pages: "manuel de cours" }];
  }
  return WORD_OPTIONS;
}

export function DocumentCreationWizard({ model, isOpen, onClose, onStartGeneration }: Props) {
  const [step, setStep] = useState(1);
  const [subject, setSubject] = useState("");
  const [detail, setDetail] = useState("");
  const [specificValues, setSpecificValues] = useState<Record<string, string>>({});
  const [audience, setAudience] = useState("");
  const [context, setContext] = useState("");
  const [country, setCountry] = useState("RDC");
  const [level, setLevel] = useState("Universitaire");
  const [instructions, setInstructions] = useState("");
  const [planOption, setPlanOption] = useState<"automatic" | "provided">("automatic");
  const [plan, setPlan] = useState("");
  const [wordCount, setWordCount] = useState(["affiches", "flyers", "invitations"].includes(model.category) || /affiche|flyer|depliant|invitation|carte_visite|certificat_reussite/.test(model.id) ? 400 : model.category === "administratif" || model.category === "cv" ? 1000 : model.category === "juridique" ? 2500 : /business_plan|business|projet_pro/.test(model.id) ? 6000 : /support_pedagogique|expose/.test(model.id) ? 5000 : 10000);
  const [language, setLanguage] = useState("Français");
  const [tone, setTone] = useState("Clair, structuré et approfondi");
  const [citationStyle, setCitationStyle] = useState("APA (7e édition)");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uid, setUid] = useState("");
  const [restored, setRestored] = useState(false);
  const p = useMemo(() => profile(model.id), [model.id]);
  const fields = useMemo(() => specializedFields(model), [model.id, model.category]);
  const availableWordOptions = useMemo(() => wordOptionsFor(model), [model.id, model.category]);
  const storageKey = `bersa_document_wizard_${model.id}_${uid}`;

  useEffect(() => {
    let active = true;
    setRestored(false);
    void supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      const userId = data.user?.id ?? "";
      setUid(userId);
      if (userId) {
        try {
          const raw = localStorage.getItem(`bersa_document_wizard_${model.id}_${userId}`);
          if (raw) {
            const d = JSON.parse(raw);
            setSubject(d.subject ?? ""); setDetail(d.detail ?? ""); setSpecificValues(d.specificValues ?? {}); setAudience(d.audience ?? "");
            setContext(d.context ?? ""); setCountry(d.country ?? "RDC"); setLevel(d.level ?? "Universitaire");
            setInstructions(d.instructions ?? ""); setPlanOption(d.planOption ?? "automatic"); setPlan(d.plan ?? "");
            setWordCount(d.wordCount ?? (["affiches", "flyers", "invitations"].includes(model.category) || /affiche|flyer|depliant|invitation|carte_visite|certificat_reussite/.test(model.id) ? 400 : model.category === "administratif" || model.category === "cv" ? 1000 : model.category === "juridique" ? 2500 : /business_plan|business|projet_pro/.test(model.id) ? 6000 : /support_pedagogique|expose/.test(model.id) ? 5000 : 10000)); setLanguage(d.language ?? "Français");
            setTone(d.tone ?? "Clair, structuré et approfondi"); setCitationStyle(d.citationStyle ?? "APA (7e édition)");
          }
        } catch { /* Un brouillon illisible ne bloque pas le formulaire. */ }
      }
      setRestored(true);
    });
    return () => { active = false; };
  }, [model.id]);

  useEffect(() => {
    if (!restored || !uid) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ subject, detail, specificValues, audience, context, country, level, instructions, planOption, plan, wordCount, language, tone, citationStyle }));
    } catch { /* Le formulaire reste utilisable si le stockage local est plein. */ }
  }, [restored, storageKey, uid, subject, detail, specificValues, audience, context, country, level, instructions, planOption, plan, wordCount, language, tone, citationStyle]);

  if (!isOpen) return null;

  const upload = async (event: React.ChangeEvent<HTMLInputElement>, asPlan = false) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const item = await importGenerationFile(file);
      if (asPlan && item.type === "text") {
        setPlan(item.content);
        setPlanOption("provided");
        toast.success("Plan importé.");
      } else {
        setAttachments(current => [...current.filter(x => x.name !== item.name), item].slice(-5));
        toast.success("Document ajouté au contexte.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Import du fichier impossible.");
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };

  const reset = () => {
    if (uid) localStorage.removeItem(`bersa_document_wizard_${model.id}_${uid}`);
    setSubject(""); setDetail(""); setSpecificValues({}); setAudience(""); setContext(""); setCountry("RDC"); setLevel("Universitaire");
    setInstructions(""); setPlan(""); setAttachments([]); setStep(1); setWordCount(["affiches", "flyers", "invitations"].includes(model.category) || /affiche|flyer|depliant|invitation|carte_visite|certificat_reussite/.test(model.id) ? 400 : model.category === "administratif" || model.category === "cv" ? 1000 : model.category === "juridique" ? 2500 : /business_plan|business|projet_pro/.test(model.id) ? 6000 : /support_pedagogique|expose/.test(model.id) ? 5000 : 10000); setPlanOption("automatic");
    setLanguage("Français"); setTone("Clair, structuré et approfondi"); setCitationStyle("APA (7e édition)");
  };

  const next = () => {
    if (step === 1 && !subject.trim()) { toast.error("Veuillez préciser le sujet ou le titre."); return; }
    if (step === 3 && planOption === "provided" && !plan.trim()) { toast.error("Saisissez ou importez votre plan, ou choisissez le plan automatique."); return; }
    setStep(current => Math.min(5, current + 1));
  };

  const launch = (mode: "generate_plan" | "start_writing") => {
    if (!subject.trim()) { setStep(1); toast.error("Le sujet est obligatoire."); return; }
    const isLiterary = /roman/.test(model.id);
    const extra = [
      `Type de document : ${model.title} (${model.id})`,
      `${p.detail} : ${detail || "Non précisé"}`,
      `${p.audience} : ${audience || "Non précisé"}`,
      `${p.context} : ${context || "Non précisé"}`,
      ...fields.map((field, index) => { const value = specificValues[String(index)]?.trim(); return value ? `${field.label} : ${value}` : ""; }),
      `Pays / cadre : ${country}`,
      `Niveau : ${level}`,
      `Volume cible : environ ${wordCount} mots (tolérance de ± 10 %)`,
      `Tonalité : ${tone}`,
      `Langue : ${language}`,
      isLiterary ? "Respecte la cohérence narrative, les personnages, les lieux, la chronologie et les voix des personnages." : `Norme de citation : ${citationStyle}`,
      instructions.trim() ? `Consignes particulières :\n${instructions.trim()}` : "",
      planOption === "provided" ? `PLAN FOURNI À RESPECTER :\n${plan.trim()}` : "Élaborer une structure complète adaptée au type de document.",
    ].filter(Boolean).join("\n\n");

    onStartGeneration({
      modelId: model.id, category: model.category, title: subject.trim(), subject: subject.trim(),
      language, length: wordCount <= 6000 ? "court" : wordCount <= 20000 ? "moyen" : wordCount <= 50000 ? "long" : "tres_long",
      wordCount, instructions: extra, attachments, scope: "complet", selectedSections: [],
      citationStyle, tone, institution: context, country,
      academicLevel: /doctorat/i.test(level) ? "doctorat" : /master/i.test(level) ? "master" : /graduat|licence/i.test(level) ? "graduat_licence" : /secondaire/i.test(level) ? "secondaire" : "autre",
      jurisdiction: country === "RDC" ? "RDC" : country === "France" ? "FR" : country === "Belgique" ? "BE" : "AUTRE",
      academicPlanMode: mode,
      ...(planOption === "provided" ? { existingPlan: plan.trim() } : {}),
    });
  };

  const renderField = (label: string, value: string, setValue: (v: string) => void, placeholder: string) => (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Input value={value} onChange={e => setValue(e.target.value)} placeholder={placeholder} />
    </div>
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-2 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="document-wizard-title">
      <div className="flex h-[96dvh] max-h-[96dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white text-foreground shadow-xl">
        <header className="flex items-center justify-between border-b border-transparent bg-white px-4 py-3 text-foreground">
          <div className="min-w-0">
            <h2 id="document-wizard-title" className="truncate text-base font-bold">{model.title}</h2>
            <p className="text-xs text-muted-foreground">Étape {step}/5 — {stepTitles[step - 1]}</p>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={reset} aria-label="Réinitialiser le formulaire" className="rounded-lg p-2 hover:bg-white/10"><RotateCcw className="h-4 w-4" /></button>
            <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-lg p-2 hover:bg-white/10"><X className="h-5 w-5" /></button>
          </div>
        </header>
        <div className="grid grid-cols-5 gap-1 bg-white px-4 py-2">
          {stepTitles.map((title, index) => <div key={title} className={`h-1.5 rounded-full ${index < step ? "bg-primary" : "bg-muted"}`} />)}
        </div>
        <main className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {step === 1 && <section className="flex min-h-full flex-col justify-between gap-5">
            <div className="space-y-1.5"><Label>{p.subject} *</Label><Textarea rows={3} value={subject} onChange={e => setSubject(e.target.value)} placeholder="Sujet, question ou idée centrale…" /></div>
            {renderField(p.detail, detail, setDetail, p.detailPlaceholder)}
            <div className="grid grid-cols-1 gap-4">{fields.slice(0, 2).map((field, index) => <div key={field.label} className="space-y-1.5"><Label>{field.label}</Label><Textarea rows={3} value={specificValues[String(index)] ?? ""} onChange={e => setSpecificValues(current => ({ ...current, [String(index)]: e.target.value }))} placeholder={field.placeholder} /></div>)}</div>
          </section>}
          {step === 2 && <section className="flex min-h-full flex-col justify-between gap-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {renderField(p.audience, audience, setAudience, "Ex. Étudiants, chercheurs, grand public…")}
              {renderField(p.context, context, setContext, p.contextPlaceholder)}
            </div>
            <div className="grid grid-cols-1 gap-4">{fields.slice(2, 4).map((field, index) => <div key={field.label} className="space-y-1.5"><Label>{field.label}</Label><Textarea rows={3} value={specificValues[String(index + 2)] ?? ""} onChange={e => setSpecificValues(current => ({ ...current, [String(index + 2)]: e.target.value }))} placeholder={field.placeholder} /></div>)}</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label>Pays / cadre juridique ou géographique</Label><select value={country} onChange={e => setCountry(e.target.value)} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"><option>RDC</option><option>Congo-Brazzaville</option><option>France</option><option>Belgique</option><option>Canada</option><option>Sénégal</option><option>Autre</option></select></div>
              <div className="space-y-1.5"><Label>Niveau / degré de technicité</Label><select value={level} onChange={e => setLevel(e.target.value)} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"><option>Secondaire</option><option>Graduat / Licence</option><option>Universitaire</option><option>Master</option><option>Doctorat</option><option>Professionnel</option><option>Grand public</option></select></div>
            </div>
          </section>}
          {step === 3 && <section className="flex min-h-full flex-col justify-between gap-5">
            <div className="space-y-2"><Label>{p.plan}</Label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button type="button" onClick={() => setPlanOption("automatic")} className={`rounded-lg p-3 text-left text-sm ${planOption === "automatic" ? "bg-primary/5 ring-1 ring-primary" : "bg-muted/40"}`}><strong>Plan automatique</strong></button>
                <button type="button" onClick={() => setPlanOption("provided")} className={`rounded-lg p-3 text-left text-sm ${planOption === "provided" ? "bg-primary/5 ring-1 ring-primary" : "bg-muted/40"}`}><strong>Mon propre plan</strong></button>
              </div>
              {planOption === "provided" && <Textarea rows={5} value={plan} onChange={e => setPlan(e.target.value)} placeholder="Collez ici les parties, chapitres, sections ou scènes à respecter…" />}
              <label className="inline-flex cursor-pointer items-center gap-2 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs font-semibold text-primary"><Upload className="h-4 w-4" />Importer un plan<input type="file" accept=".pdf,.doc,.docx,.txt" className="hidden" disabled={uploading} onChange={e => void upload(e, true)} /></label>
            </div>
            <div className="space-y-2"><Label>Consignes complémentaires</Label><Textarea rows={4} value={instructions} onChange={e => setInstructions(e.target.value)} placeholder="Exigences de forme, documents à exploiter, méthode, données disponibles, personnages, scènes…" /></div>
            <div className="space-y-2 rounded-lg bg-muted/30 p-3"><div className="flex items-center gap-2 text-xs font-semibold"><FileText className="h-4 w-4" />Pièces jointes ({attachments.length})</div><label className="inline-flex cursor-pointer items-center gap-2 text-xs text-primary"><Upload className="h-3.5 w-3.5" />{uploading ? "Importation…" : "Joindre PDF, Word, TXT ou image"}<input type="file" accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg" className="hidden" disabled={uploading} onChange={e => void upload(e)} /></label>{attachments.map(file => <p key={file.name} className="text-xs text-muted-foreground">{file.name}</p>)}</div>
          </section>}
          {step === 4 && <section className="flex min-h-full flex-col justify-between gap-5">
            <div className="space-y-2"><Label>Volume cible souhaité</Label><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {availableWordOptions.map(option => <button key={option.value} type="button" onClick={() => setWordCount(option.value)} className={`rounded-lg border p-3 text-left transition-colors ${wordCount === option.value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:border-primary"}`}><span className="block text-sm font-bold">{option.label}</span><span className={`mt-1 block text-[11px] ${wordCount === option.value ? "opacity-90" : "text-muted-foreground"}`}>{option.pages}</span></button>)}
            </div></div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label>Langue</Label><select value={language} onChange={e => setLanguage(e.target.value)} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"><option>Français</option><option>Anglais</option><option>Espagnol</option></select></div>
              <div className="space-y-1.5"><Label>Style rédactionnel</Label><select value={tone} onChange={e => setTone(e.target.value)} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"><option>Clair, structuré et approfondi</option><option>Académique formel</option><option>Analytique et critique</option><option>Professionnel et opérationnel</option><option>Narratif et immersif</option><option>Pédagogique et accessible</option><option>Argumentatif et persuasif</option></select></div>
            </div>
            {!/roman/.test(model.id) && <div className="space-y-1.5"><Label>Norme de citation (si applicable)</Label><select value={citationStyle} onChange={e => setCitationStyle(e.target.value)} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"><option>APA (7e édition)</option><option>Chicago Notes & Bibliographie</option><option>Harvard</option><option>Vancouver</option><option>ISO 690</option></select></div>}
          </section>}
          {step === 5 && <section className="flex min-h-full flex-col justify-between gap-5">
            <div className="rounded-xl bg-muted/30 p-3"><div className="flex items-center gap-2 text-sm font-bold"><Check className="h-4 w-4 text-emerald-600" />Récapitulatif</div><dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2"><div><dt className="text-xs text-muted-foreground">Type</dt><dd className="font-medium">{model.title}</dd></div><div><dt className="text-xs text-muted-foreground">Volume</dt><dd className="font-medium">{wordCount.toLocaleString("fr-FR")} mots minimum</dd></div><div><dt className="text-xs text-muted-foreground">Langue</dt><dd className="font-medium">{language}</dd></div><div><dt className="text-xs text-muted-foreground">Plan</dt><dd className="font-medium">{planOption === "automatic" ? "À élaborer par l’IA" : "Plan fourni"}</dd></div></dl><p className="mt-3 text-sm font-semibold">{subject}</p><div className="mt-3 space-y-2">{fields.map((field, index) => specificValues[String(index)]?.trim() ? <div key={field.label} className="text-xs"><dt className="text-muted-foreground">{field.label}</dt><dd className="font-medium">{specificValues[String(index)]}</dd></div> : null)}</div></div>
            
          </section>}
        </main>
        <footer className="flex items-center justify-between gap-2 border-t border-transparent bg-white p-3">
          <Button variant="outline" onClick={() => step === 1 ? onClose() : setStep(current => Math.max(1, current - 1))}><ChevronLeft className="mr-1 h-4 w-4" />{step === 1 ? "Fermer" : "Précédent"}</Button>
          {step < 5 ? <Button onClick={next}>Suivant <ChevronRight className="ml-1 h-4 w-4" /></Button> : <Button onClick={() => launch("generate_plan")}><Sparkles className="mr-1 h-4 w-4" />Préparer le document</Button>}
        </footer>
      </div>
    </div>
  );
}
