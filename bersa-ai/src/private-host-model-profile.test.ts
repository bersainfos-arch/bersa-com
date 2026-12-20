import { describe, expect, it } from "vitest";
import { BERSA_110M_CONFIG } from "../model/architecture";
import { resolveBersaPrivateHostModelProfile } from "./private-host-model-profile";

describe("resolveBersaPrivateHostModelProfile", () => {
  it("keeps BERSA-LM-110M as the default production profile", () => {
    expect(resolveBersaPrivateHostModelProfile().config.name).toBe(BERSA_110M_CONFIG.name);
  });

  it("allows an explicitly selected supported pilot profile", () => {
    const profile = resolveBersaPrivateHostModelProfile("BERSA-MICRO");
    expect(profile.config.name).toBe("BERSA-MICRO");
    expect(profile.maximumTensorArtifactBytes).toBeGreaterThan(0);
  });

  it("rejects unknown or unimplemented model profiles", () => {
    expect(() => resolveBersaPrivateHostModelProfile("external-model")).toThrow(
      "Unsupported BERSA private-host model profile",
    );
  });
});
