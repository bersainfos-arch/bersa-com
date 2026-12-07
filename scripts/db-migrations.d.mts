/**
 * Déclarations de types pour scripts/db-migrations.mjs (outil CLI des diffuseurs).
 * Permet à `tsc --noEmit` et aux tests d'importer le script sans allowJs global.
 */
export declare const MIGRATIONS_DIR: string;
export declare const TRACKING_TABLE: string;

export interface TargetCheck {
  key: string;
  label: string;
  sql: string;
}

export declare const TARGET_CHECKS: TargetCheck[];

export declare function listMigrationFiles(dir?: string): Promise<string[]>;

export declare function resolveDatabaseUrl(env?: Record<string, string | undefined>): string;

export declare function maskUrl(url: string): string;
