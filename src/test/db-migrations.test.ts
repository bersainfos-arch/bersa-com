import { describe, expect, it } from "vitest";
import {
  listMigrationFiles,
  maskUrl,
  resolveDatabaseUrl,
  TARGET_CHECKS,
} from "../../scripts/db-migrations.mjs";

describe("db-migrations : inventaire des fichiers", () => {
  it("liste les migrations dans l'ordre d'application, de 0000 à 0016", async () => {
    const files = await listMigrationFiles();
    expect(files.length).toBeGreaterThanOrEqual(17);
    expect(files[0]).toBe("0000_migration.sql");
    expect(files.at(-1)).toBe("0016_bind_storage_reads_to_caller.sql");

    const sorted = [...files].sort((a, b) => a.localeCompare(b, "en"));
    expect(files).toEqual(sorted);
  });

  it("contient bien les six migrations attendues par les diffuseurs", async () => {
    const files = await listMigrationFiles();
    const expected = [
      "0011_community_read_signed_in.sql",
      "0012_migration.sql",
      "0013_word_template_content.sql",
      "0014_scope_community_likes.sql",
      "0015_scope_community_reads.sql",
      "0016_bind_storage_reads_to_caller.sql",
    ];
    for (const file of expected) {
      expect(files).toContain(file);
    }
    // Les six fichiers doivent se suivre sans trou après 0010.
    const fromEleven = files.filter((file) => file >= "0011");
    expect(fromEleven).toEqual(expected);
  });
});

describe("db-migrations : état cible", () => {
  it("décrit des vérifications exécutables et étiquetées", () => {
    expect(TARGET_CHECKS.length).toBeGreaterThanOrEqual(10);
    const keys = new Set<string>();
    for (const check of TARGET_CHECKS) {
      expect(check.key).toBeTruthy();
      expect(check.label).toBeTruthy();
      expect(check.sql.toLowerCase()).toContain("select");
      expect(keys.has(check.key)).toBe(false);
      keys.add(check.key);
    }
  });

  it("couvre les objets des migrations 0012 à 0016", () => {
    const keys = TARGET_CHECKS.map((check) => check.key);
    expect(keys).toContain("table:document_templates");
    expect(keys).toContain("column:content_html");
    expect(keys).toContain("policy:likes_own");
    expect(keys).toContain("policy:posts_scoped");
    expect(keys).toContain("policy:storage_community");
    expect(keys).toContain("policy:storage_books");
  });
});

describe("db-migrations : résolution de la connexion", () => {
  it("préfère LOVABLE_DB_MIGRATION_URL puis DATABASE_URL", () => {
    expect(resolveDatabaseUrl({ LOVABLE_DB_MIGRATION_URL: "postgres://a", DATABASE_URL: "postgres://b" })).toBe(
      "postgres://a",
    );
    expect(resolveDatabaseUrl({ DATABASE_URL: "postgres://b" })).toBe("postgres://b");
    expect(resolveDatabaseUrl({})).toBe("");
    expect(resolveDatabaseUrl({ DATABASE_URL: "   " })).toBe("");
  });

  it("masque le mot de passe avant tout affichage", () => {
    const masked = maskUrl("postgresql://postgres:secret123@db.exemple.supabase.co:5432/postgres");
    expect(masked).not.toContain("secret123");
    expect(masked).toContain("db.exemple.supabase.co");
  });
});
