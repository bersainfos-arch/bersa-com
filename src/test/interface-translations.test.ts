import { describe, expect, it } from "vitest";
import { interfaceTranslations } from "../../tooling/interface-translations";

type TransformResult = { code?: string } | string | null | undefined;

function transform(source: string, id = "/repo/src/routes/sample.tsx"): string {
  const plugin = interfaceTranslations();
  const run = plugin.transform as unknown as (source: string, id: string) => TransformResult;
  const result = run(source, id);
  if (typeof result === "string") return result;
  return result?.code ?? source;
}

describe("interface translation compiler", () => {
  it("subscribes arrow-function page components to language changes", () => {
    const output = transform('export const SamplePage = () => <main>Documents</main>;');
    expect(output).toContain("bersaUseUiLanguage()");
    expect(output).toContain("bersaTranslateUi");
    expect(output).toMatch(/SamplePage\s*=\s*\(\)\s*=>\s*\{/);
  });

  it("subscribes block-bodied arrow components without duplicating an existing hook", () => {
    const output = transform('export const SamplePage = () => { bersaUseUiLanguage(); return <main>Documents</main>; };');
    expect(output.match(/bersaUseUiLanguage\(\)/g)).toHaveLength(1);
  });

  it("translates built-in interface prompts but preserves payload data", () => {
    const output = transform('export const SamplePage = () => { const request = { payload: "user document content" }; return <main>{prompt("Choose a template")}{request.payload}</main>; };');
    expect(output).toContain('prompt(bersaTranslateUi("Choose a template"))');
    expect(output).toContain('payload: "user document content"');
  });

  it("does not transform files outside component and route folders", () => {
    const source = 'export const Sample = () => <main>Documents</main>;';
    expect(transform(source, "/repo/src/lib/sample.ts")).toBe(source);
  });
});
