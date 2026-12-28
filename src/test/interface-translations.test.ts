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

  it("keeps user prompts and API payload strings unchanged", () => {
    const output = transform('export const SamplePage = () => <main>{prompt("Write my personal letter")}</main>;');
    expect(output).toContain('prompt("Write my personal letter")');
    expect(output).toContain("bersaTranslateUi");
  });

  it("does not transform files outside component and route folders", () => {
    const source = 'export const Sample = () => <main>Documents</main>;';
    expect(transform(source, "/repo/src/lib/sample.ts")).toBe(source);
  });
});
