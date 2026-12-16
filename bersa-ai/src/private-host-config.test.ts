import { describe, expect, it } from "vitest";
import { readBersaPrivateHostEnvironment } from "./private-host-config";

const validRegistryEnvironment = {
  SUPABASE_URL: "https://bersa-test.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-test-secret",
};

describe("BERSA private-host environment", () => {
  it("accepts an absolute artifact directory and a sufficiently strong internal token", () => {
    expect(readBersaPrivateHostEnvironment({
      ...validRegistryEnvironment,
      BERSA_MODEL_ARTIFACTS_DIR: "/srv/bersa/model-artifacts",
      BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN: "a".repeat(48),
    })).toEqual({
      artifactsDirectory: "/srv/bersa/model-artifacts",
      internalToken: "a".repeat(48),
    });
  });

  it("rejects relative or missing artifact directories", () => {
    expect(() => readBersaPrivateHostEnvironment({
      ...validRegistryEnvironment,
      BERSA_MODEL_ARTIFACTS_DIR: "model-artifacts",
      BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN: "a".repeat(48),
    })).toThrow("absolute private-host path");
    expect(() => readBersaPrivateHostEnvironment({
      ...validRegistryEnvironment,
      BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN: "a".repeat(48),
    })).toThrow("absolute private-host path");
  });

  it("trims deployment environment values before using them", () => {
    expect(readBersaPrivateHostEnvironment({
      ...validRegistryEnvironment,
      BERSA_MODEL_ARTIFACTS_DIR: "  /srv/bersa/artifacts  ",
      BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN: `  ${"b".repeat(40)}  `,
    })).toEqual({
      artifactsDirectory: "/srv/bersa/artifacts",
      internalToken: "b".repeat(40),
    });
  });

  it("requires the server-only Supabase registry credentials", () => {
    expect(() => readBersaPrivateHostEnvironment({
      BERSA_MODEL_ARTIFACTS_DIR: "/srv/bersa/artifacts",
      BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN: "a".repeat(48),
      SUPABASE_URL: "https://bersa-test.supabase.co",
    })).toThrow("SUPABASE_SERVICE_ROLE_KEY is required");
    expect(() => readBersaPrivateHostEnvironment({
      ...validRegistryEnvironment,
      BERSA_MODEL_ARTIFACTS_DIR: "/srv/bersa/artifacts",
      BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN: "a".repeat(48),
      SUPABASE_URL: "http://bersa-test.supabase.co",
    })).toThrow("HTTPS URL");
  });

  it("rejects weak internal tokens", () => {
    expect(() => readBersaPrivateHostEnvironment({
      ...validRegistryEnvironment,
      BERSA_MODEL_ARTIFACTS_DIR: "/srv/bersa/model-artifacts",
      BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN: "short",
    })).toThrow("at least 32 characters");
  });
});
