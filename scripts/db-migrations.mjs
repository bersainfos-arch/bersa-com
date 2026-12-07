#!/usr/bin/env node
/**
 * Outil de migration pour les diffuseurs de BERSA.
 *
 * Objectif : permettre à un diffuseur (personne qui héberge sa propre copie de
 * l'application avec sa propre base Supabase) de savoir exactement où en est sa
 * base et d'appliquer uniquement les migrations manquantes, sans risque de
 * rejouer une migration déjà passée (les fichiers SQL ne sont pas idempotents :
 * CREATE POLICY / ADD COLUMN échouent s'ils sont rejoués).
 *
 * Usage :
 *   node scripts/db-migrations.mjs --check      # lecture seule : état de la base (défaut)
 *   node scripts/db-migrations.mjs --apply      # applique les migrations non encore enregistrées
 *   node scripts/db-migrations.mjs --baseline   # marque tout comme appliqué (base déjà à jour)
 *   node scripts/db-migrations.mjs --help
 *
 * Connexion : variable d'environnement LOVABLE_DB_MIGRATION_URL (utilisée aussi
 * par drizzle.config.ts) ou à défaut DATABASE_URL. L'URL doit pointer vers la
 * base Postgres/Supabase du diffuseur, jamais vers celle d'un autre.
 *
 * Ce script ne modifie JAMAIS le schéma applicatif ni les fichiers de migration.
 */
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Dossier des migrations versionnées. */
export const MIGRATIONS_DIR = path.resolve(HERE, "..", "drizzle", "migrations");

/** Table de suivi propre à cet outil (ne touche pas au suivi interne de drizzle-kit). */
export const TRACKING_TABLE = "public.bersa_migrations";

/**
 * État cible attendu après 0011 → 0016, décrit par des objets réellement
 * présents dans la base. Volontairement indépendant de l'historique : une base
 * peut avoir appliqué les migrations à la main, dans un ordre légèrement
 * différent, sans table de suivi.
 */
export const TARGET_CHECKS = [
  {
    key: "table:document_templates",
    label: "Table public.document_templates (migration 0012)",
    sql: `select to_regclass('public.document_templates') is not null as ok`,
  },
  {
    key: "column:content_html",
    label: "Colonne document_templates.content_html (migration 0013)",
    sql: `select exists (
            select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'document_templates'
              and column_name = 'content_html'
          ) as ok`,
  },
  {
    key: "column:file_name",
    label: "Colonne document_templates.file_name (migration 0013)",
    sql: `select exists (
            select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'document_templates'
              and column_name = 'file_name'
          ) as ok`,
  },
  {
    key: "policy:templates_read",
    label: 'Politique « published templates readable » (migration 0012)',
    sql: `select exists (
            select 1 from pg_policies
            where schemaname = 'public' and tablename = 'document_templates'
              and policyname = 'published templates readable'
          ) as ok`,
  },
  {
    key: "policy:templates_manage",
    label: 'Politique « admins manage templates » (migration 0012)',
    sql: `select exists (
            select 1 from pg_policies
            where schemaname = 'public' and tablename = 'document_templates'
              and policyname = 'admins manage templates'
          ) as ok`,
  },
  {
    key: "policy:likes_own",
    label: 'Politique « Lecture de ses propres likes » (migration 0014)',
    sql: `select exists (
            select 1 from pg_policies
            where schemaname = 'public' and tablename = 'community_post_likes'
              and policyname = 'Lecture de ses propres likes'
          ) as ok`,
  },
  {
    key: "policy:comments_scoped",
    label: 'Politique « Lecture commentaires auteur ou admin » (migration 0015)',
    sql: `select exists (
            select 1 from pg_policies
            where schemaname = 'public' and tablename = 'community_post_comments'
              and policyname = 'Lecture commentaires auteur ou admin'
          ) as ok`,
  },
  {
    key: "policy:posts_scoped",
    label: 'Politique « Lecture publications auteur ou admin » (migration 0015)',
    sql: `select exists (
            select 1 from pg_policies
            where schemaname = 'public' and tablename = 'community_posts'
              and policyname = 'Lecture publications auteur ou admin'
          ) as ok`,
  },
  {
    key: "policy:storage_community",
    label: 'Politique Storage « community_read » liée à l’appelant (migration 0016)',
    sql: `select exists (
            select 1 from pg_policies
            where schemaname = 'storage' and tablename = 'objects'
              and policyname = 'community_read'
          ) as ok`,
  },
  {
    key: "policy:storage_books",
    label: 'Politique Storage « books files entitled read » liée à l’appelant (migration 0016)',
    sql: `select exists (
            select 1 from pg_policies
            where schemaname = 'storage' and tablename = 'objects'
              and policyname = 'books files entitled read'
          ) as ok`,
  },
];

/**
 * Liste les fichiers de migration dans l'ordre d'application (0000 → 0016).
 * Le tri lexicographique est correct car tous les préfixes sont sur 4 chiffres.
 */
export async function listMigrationFiles(dir = MIGRATIONS_DIR) {
  const entries = await readdir(dir);
  return entries
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort((a, b) => a.localeCompare(b, "en"));
}

/** Résout l'URL de connexion depuis l'environnement. */
export function resolveDatabaseUrl(env = process.env) {
  const url = env.LOVABLE_DB_MIGRATION_URL || env.DATABASE_URL || "";
  return url.trim();
}

/** Masque le mot de passe avant tout affichage. */
export function maskUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.password) parsed.password = "***";
    return parsed.toString();
  } catch {
    return "(URL illisible)";
  }
}

async function connect(url) {
  const { default: postgres } = await import("postgres");
  return postgres(url, { max: 1, onnotice: () => {}, connect_timeout: 15 });
}

async function ensureTrackingTable(sql) {
  await sql.unsafe(`
    create table if not exists ${TRACKING_TABLE} (
      version text primary key,
      applied_at timestamptz not null default now(),
      applied_by text
    )
  `);
}

async function readAppliedVersions(sql) {
  const rows = await sql.unsafe(`select version from ${TRACKING_TABLE} order by version`);
  return new Set(rows.map((row) => row.version));
}

async function runTargetChecks(sql) {
  const results = [];
  for (const check of TARGET_CHECKS) {
    let ok = false;
    let error = null;
    try {
      const rows = await sql.unsafe(check.sql);
      ok = Boolean(rows[0]?.ok);
    } catch (err) {
      error = err.message;
    }
    results.push({ ...check, ok, error });
  }
  return results;
}

/** Codes SQLSTATE considérés comme « objet déjà présent » (fichiers non idempotents). */
const ALREADY_APPLIED_CODES = new Set([
  "42P07", // duplicate_table
  "42710", // duplicate_object (policy, contrainte, index…)
  "42701", // duplicate_column
  "42P16", // invalid_table_definition (colonne déjà présente selon la version)
]);

async function applyMigration(sql, file) {
  const content = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe(content);
    });
    return "applied";
  } catch (err) {
    if (ALREADY_APPLIED_CODES.has(err.code)) {
      return `already-present (${err.code})`;
    }
    throw new Error(`${file} : ${err.message}${err.code ? ` [${err.code}]` : ""}`);
  }
}

async function recordVersion(sql, file, note) {
  await sql.unsafe(
    `insert into ${TRACKING_TABLE} (version, applied_by)
     values ($1, $2)
     on conflict (version) do nothing`,
    [file, note],
  );
}

function printHelp() {
  console.log(`
Migrations BERSA — outil pour les diffuseurs

  node scripts/db-migrations.mjs --check      Vérifie l'état de la base (lecture seule, défaut)
  node scripts/db-migrations.mjs --apply      Applique les migrations non encore enregistrées
  node scripts/db-migrations.mjs --baseline   Enregistre toutes les migrations comme appliquées
                                              (à utiliser seulement si --check est entièrement vert)

Connexion (une des deux variables d'environnement) :
  LOVABLE_DB_MIGRATION_URL   URL Postgres/Supabase de VOTRE base (prioritaire)
  DATABASE_URL               URL Postgres/Supabase de VOTRE base

Exemple :
  LOVABLE_DB_MIGRATION_URL="postgresql://postgres:motdepasse@db.xxxx.supabase.co:5432/postgres" \\
    node scripts/db-migrations.mjs --check

Faites une sauvegarde de la base avant --apply : ces migrations modifient des
politiques d'accès (RLS) et les droits de lecture des fichiers.
`);
}

async function main(argv) {
  const args = new Set(argv.slice(2));
  if (args.has("--help") || args.has("-h")) {
    printHelp();
    return 0;
  }

  const mode = args.has("--apply") ? "apply" : args.has("--baseline") ? "baseline" : "check";
  const url = resolveDatabaseUrl();
  if (!url) {
    console.error(
      "Aucune URL de base fournie.\n" +
        "Définissez LOVABLE_DB_MIGRATION_URL (ou DATABASE_URL) avec l'URL Postgres de votre base,\n" +
        "puis relancez. Voir : node scripts/db-migrations.mjs --help",
    );
    return 1;
  }

  const files = await listMigrationFiles();
  console.log(`Base ciblée : ${maskUrl(url)}`);
  console.log(`${files.length} fichiers de migration versionnés (${files[0]} … ${files.at(-1)})`);

  const sql = await connect(url);
  try {
    if (mode === "check") {
      const results = await runTargetChecks(sql);
      let applied = 0;
      for (const result of results) {
        if (result.ok) applied += 1;
        console.log(`${result.ok ? "OK  " : "MANQUE"}  ${result.label}`);
        if (result.error) console.log(`        (erreur : ${result.error})`);
      }
      const total = results.length;
      console.log(`\nÉtat cible : ${applied}/${total} objets présents.`);
      if (applied === total) {
        console.log(
          "Base à jour pour 0011 → 0016. Si la table de suivi est vide, lancez --baseline pour l'initialiser.",
        );
        return 0;
      }
      console.log(
        "Des objets manquent : lancez --apply pour appliquer les migrations absentes (sauvegarde conseillée).",
      );
      return 2;
    }

    await ensureTrackingTable(sql);
    const appliedVersions = await readAppliedVersions(sql);

    if (mode === "baseline") {
      let added = 0;
      for (const file of files) {
        if (appliedVersions.has(file)) continue;
        await recordVersion(sql, file, "baseline");
        added += 1;
      }
      console.log(`Baseline : ${added} migration(s) enregistrée(s) comme déjà appliquées.`);
      console.log("Vérifiez avec --check que l'état cible est bien complet.");
      return 0;
    }

    const pending = files.filter((file) => !appliedVersions.has(file));
    if (pending.length === 0) {
      console.log("Aucune migration à appliquer : tout est déjà enregistré.");
      return 0;
    }
    console.log(`Migrations à appliquer (${pending.length}) : ${pending.join(", ")}`);
    for (const file of pending) {
      const outcome = await applyMigration(sql, file);
      await recordVersion(sql, file, `apply (${outcome})`);
      console.log(`  ${file} → ${outcome}`);
    }

    const results = await runTargetChecks(sql);
    const applied = results.filter((result) => result.ok).length;
    console.log(`\nÉtat cible après application : ${applied}/${results.length} objets présents.`);
    for (const result of results.filter((entry) => !entry.ok)) {
      console.log(`MANQUE  ${result.label}`);
    }
    return applied === results.length ? 0 : 2;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (invokedDirectly) {
  main(process.argv)
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      console.error(`Échec : ${err.message}`);
      process.exitCode = 1;
    });
}
