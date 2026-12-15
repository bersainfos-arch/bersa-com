import { describe, expect, it } from "vitest";
import {
  BERSA_IMAGE_BASE_CONFIG,
  getBersaImageLatentShape,
  validateBersaImageConfig,
} from "./architecture";

describe("BERSA Image architecture contract", () => {
  it("defines a BERSA-owned 512px latent-diffusion target", () => {
    expect(() => validateBersaImageConfig(BERSA_IMAGE_BASE_CONFIG)).not.toThrow();
    expect(BERSA_IMAGE_BASE_CONFIG.weightsOrigin).toBe("trained-by-bersa");
    expect(getBersaImageLatentShape(BERSA_IMAGE_BASE_CONFIG)).toEqual([4, 64, 64]);
  });

  it("rejects image sizes that cannot map cleanly into the latent grid", () => {
    expect(() => validateBersaImageConfig({
      ...BERSA_IMAGE_BASE_CONFIG,
      imageWidth: 510,
    })).toThrow(/divisible/);
  });

  it("rejects incompatible text-attention dimensions", () => {
    expect(() => validateBersaImageConfig({
      ...BERSA_IMAGE_BASE_CONFIG,
      textHiddenSize: 510,
    })).toThrow(/textHiddenSize/);
  });

  it("rejects empty or invalid U-Net channel multipliers", () => {
    expect(() => validateBersaImageConfig({
      ...BERSA_IMAGE_BASE_CONFIG,
      unetChannelMultipliers: [],
    })).toThrow(/unetChannelMultipliers/);
  });
});
