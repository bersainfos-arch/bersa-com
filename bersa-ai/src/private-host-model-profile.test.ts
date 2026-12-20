import { describe, expect, it } from "vitest";
import { BERSA_MICRO_CONFIG } from "../model/architecture";
import { resolveBersaPrivateHostModelProfile } from "./private-host-model-profile";

describe("resolveBersaPrivateHostModelProfile", () => {
  it("selects BERSA-MICRO as the default first pilot profile", () => {
    expect(resolveBersaPrivateHostModelProfile().config.name).toBe(BERSA_MICRO_CONFIG.name);
  });

  it("allows an explicitly selected supported larger profile", () => {
    const profile = resolveBersaPrivateHostModelProfile("BERSA-LM-110M");
    expect(profile.config.name).toBe("BERSA-LM-110M");
    expect(profile.maximumTensorArtifactBytes).toBeGreaterThan(0);
  });

  it("rejects unknown or unimplemented model profiles", () => {
    expect(() => resolveBersaPrivateHostModelProfile("external-model")).toThrow(
      "Unsupported BERSA private-host model profile",
    );
  });
});
