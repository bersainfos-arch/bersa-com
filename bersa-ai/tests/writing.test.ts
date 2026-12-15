import { describe, expect, it } from "vitest";
import { countWords, assessWordTarget } from "../src/writing/word-count";
import { validateApprovedPlan, getNextUnwrittenSection } from "../src/writing/plan";
import { assessDocumentQuality } from "../src/writing/quality-rubric";
import { assembleDocument, mergeSectionDraft, type DraftCheckpoint } from "../src/writing/checkpoint";
import { buildSectionDraftingInstructions } from "../src/writing/drafting-instructions";
import { clampDocumentWords, estimateDocumentPages, requiredDocumentSections, targetWordsForNextSection } from "../src/writing/long-document";

const plan = [
  { id: "intro", title: "Introduction générale", level: 1, parentId: null, order: 1 },
  { id: "chap1", title: "Chapitre premier", level: 1, parentId: null, order: 2 },
  { id: "sec1", title: "Première section", level: 2, parentId: "chap1", order: 3 },
];

describe("BERSA AI writing foundations", () => {
  it("counts apostrophized and hyphenated French words consistently", () => {
    expect(countWords("L'administration congolaise protège les droits de l'auteur. Rendez-vous en 2026 !")).toBe(10);
    expect(assessWordTarget("un deux trois", 3).withinTolerance).toBe(true);
  });
  it("validates the approved outline and finds the next unwritten section", () => {
    expect(validateApprovedPlan(plan).valid).toBe(true);
    expect(getNextUnwrittenSection(plan, ["intro"])?.id).toBe("chap1");
  });
  it("rejects a section whose parent does not precede it", () => {
    const invalid = [
      { id: "child", title: "Sous-section", level: 2, parentId: "parent", order: 1 },
      { id: "parent", title: "Chapitre", level: 1, parentId: null, order: 2 },
    ];
    expect(validateApprovedPlan(invalid).valid).toBe(false);
  });
  it("scores a document only from explicit quality signals", () => {
    const signals = {
      followsApprovedPlan: true, hasIntroduction: true, hasConclusion: true,
      sectionsComplete: true, coherentTransitions: true, terminologyConsistent: true,
      citationsVerified: true, noInventedReferences: true, wordTargetMet: true,
      noObviousDuplicateSections: true,
    };
    expect(assessDocumentQuality(signals).percentage).toBe(100);
  });
  it("reassembles saved sections in approved plan order", () => {
    const checkpoint: DraftCheckpoint = {
      documentId: "draft-test", approvedPlan: plan, completedSectionIds: [],
      activeSectionId: null, sectionDrafts: {}, totalWords: 0, targetWords: 1000,
      revision: 0, updatedAt: "2026-12-14T00:00:00.000Z",
    };
    const first = mergeSectionDraft(checkpoint, "chap1", "Texte du chapitre.", true);
    const second = mergeSectionDraft(first, "intro", "Texte de l'introduction.", true);
    expect(assembleDocument(second)).toBe("Texte de l'introduction.\n\nTexte du chapitre.");
  });
  it("locks drafting instructions to the validated plan and active section", () => {
    const instructions = buildSectionDraftingInstructions({
      kind: "memoire", subject: "La responsabilité pénale", approvedPlan: plan,
      currentSection: plan[1]!, requestedTotalWords: 10000, wordsAlreadyWritten: 1200,
      targetSectionWords: 1400, remainingSections: 7,
      userRequirements: ["Citer les textes applicables."], sourceNotes: [],
    });
    expect(instructions).toContain("PLAN VALIDÉ");
    expect(instructions).toContain("Chapitre premier");
    expect(instructions).toContain("Ne recommence pas les parties déjà rédigées");
    expect(instructions).toContain("1400 mots");
  });
  it("supports requested manuscripts exceeding one hundred pages", () => {
    expect(estimateDocumentPages(60000)).toBe(120);
    expect(requiredDocumentSections(60000)).toBeGreaterThan(40);
    expect(clampDocumentWords(250000)).toBe(150000);
    expect(targetWordsForNextSection(60000, 10000, 36)).toBeLessThanOrEqual(1650);
  });
});
