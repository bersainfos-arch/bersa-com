import { describe, expect, it } from "vitest";
import { detectDocumentWritingProfile } from "@/lib/document-writing-profile";

describe("reconnaissance locale et script des documents importés", () => {
  it("reconnaît le français, l'anglais, le kiswahili et le lingala avec un texte suffisamment caractéristique", () => {
    expect(detectDocumentWritingProfile(" Le rapport présente les résultats dans une étude avec des données pour vous. ").language).toBe("fr-FR");
    expect(detectDocumentWritingProfile(" The report shows the results and explains this process with data from the study. ").language).toBe("en-US");
    expect(detectDocumentWritingProfile(" Katika ripoti hii, watu wanafanya kazi kwa pamoja na kutoka katika jamii. ").language).toBe("sw");
    expect(detectDocumentWritingProfile(" Biso tozali kosala mosala na ndenge ya malamu pona bato nyonso. ").language).toBe("ln");
  });

  it("reconnaît l'écriture arabe et active le sens droite-à-gauche", () => {
    expect(detectDocumentWritingProfile("هذا مستند باللغة العربية").).toMatchObject({ language: "ar", script: "arabic", direction: "rtl", confidence: "high" });
  });

  it("distingue le japonais du chinois lorsqu'il y a des kana", () => {
    expect(detectDocumentWritingProfile("これは日本語の文章です。").language).toBe("ja");
    expect(detectDocumentWritingProfile("这是中文文件内容。").language).toBe("zh");
  });

  it("n'invente pas le pays ou la langue quand le texte est trop court", () => {
    expect(detectDocumentWritingProfile("12345")).toMatchObject({ language: "fr-FR", script: "other", direction: "ltr", confidence: "low" });
  });
});
