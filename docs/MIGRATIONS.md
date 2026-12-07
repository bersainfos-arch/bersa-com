# Migrations de base de données — guide des diffuseurs

Ce guide s'adresse à toute personne qui héberge **sa propre copie** de BERSA avec
**sa propre base**. Le code publié sur `Main` (et `appjet`) attend des objets créés
par les migrations `0011` → `0016`. Tant qu'elles ne sont pas appliquées, les
modules concernés renvoient des erreurs (500 / 403) même si le code est correct.

## Ce que font ces six migrations

| Fichier | Effet |
| --- | --- |
| `0011_community_read_signed_in.sql` | Réserve la lecture des publications, commentaires et likes aux membres connectés (retire l'accès `anon`). |
| `0012_migration.sql` | Crée la table `public.document_templates` (modèles de documents) avec ses droits et sa RLS. |
| `0013_word_template_content.sql` | Ajoute `content_html` et `file_name` à `document_templates` (import de modèles Word). |
| `0014_scope_community_likes.sql` | Un membre ne voit plus que **ses propres** likes. |
| `0015_scope_community_reads.sql` | Un membre ne voit que ses publications/commentaires, plus ceux des administrateurs. |
| `0016_bind_storage_reads_to_caller.sql` | Les fichiers Storage (`community`, `books`) ne sont lisibles que par l'appelant autorisé. |

> `0014` et `0015` **remplacent** des politiques créées par `0011`. C'est normal :
> c'est l'état final qui compte, pas l'état intermédiaire.

Ces migrations contiennent des politiques RLS et des policies Storage : elles
supposent une base **Supabase** (schémas `auth` et `storage`, rôles `anon`,
`authenticated`, `service_role`) et que les migrations `0000` → `0010` sont déjà
appliquées (elles créent `public.has_role`, `public.can_access_course`,
`public.can_access_book` et les tables `books`, `courses`, `opportunities`,
`author_profiles`, `community_*`).

## 1. Sauvegarder

Avant toute modification : sauvegarde de la base (Supabase → *Database* →
*Backups*, ou `pg_dump`). Ces migrations changent des règles d'accès aux données.

## 2. Vérifier l'état (lecture seule)

Renseignez l'URL Postgres de **votre** base (Supabase → *Project Settings* →
*Database* → *Connection string*, de préférence le *Session pooler*) :

```sh
export LOVABLE_DB_MIGRATION_URL="postgresql://postgres:VOTRE_MOT_DE_PASSE@db.xxxx.supabase.co:5432/postgres"
npm run db:migrations:check
```

Sortie attendue si tout est en place :

```
État cible : 10/10 objets présents.
```

Sinon, chaque ligne `MANQUE` indique précisément l'objet absent. Le script ne
modifie rien dans ce mode et n'affiche jamais le mot de passe.

## 3. Appliquer

**Option A — avec l'outil (recommandé)**

```sh
npm run db:migrations:apply
```

Chaque fichier est exécuté dans sa propre transaction ; les migrations déjà
présentes sont détectées (codes `42P07`, `42710`, `42701`) et ne bloquent pas.
L'outil tient à jour une table de suivi dédiée, `public.bersa_migrations`, sans
toucher au suivi interne de drizzle-kit.

**Option B — via l'éditeur SQL de Supabase**

Ouvrez `drizzle/migrations/` et exécutez, **dans cet ordre**, le contenu de :
`0011`, `0012`, `0013`, `0014`, `0015`, `0016`. Puis relancez `--check`.

## 4. Cas particulier : base déjà à jour

Si `--check` affiche `10/10` mais que l'outil annonce des migrations « à
appliquer » (base migrée à la main auparavant), initialisez le suivi sans rien
exécuter :

```sh
npm run db:migrations:baseline
```

## 5. Erreurs fréquentes

| Erreur | Cause | Solution |
| --- | --- | --- |
| `relation "public.books" does not exist` | `0000` → `0010` non appliquées | appliquer les migrations précédentes d'abord |
| `permission denied` / `must be owner` | rôle trop limité | utiliser l'utilisateur `postgres` de la base |
| `schema "storage" does not exist` | base Postgres non Supabase | `0016` nécessite Supabase Storage |
| `Aucune URL de base fournie` | variable absente | exporter `LOVABLE_DB_MIGRATION_URL` |

## 6. Après application

Redémarrez ou redéployez l'application, puis vérifiez : connexion d'un membre,
ouverture d'un modèle de document, et lecture d'un fichier de la communauté.

Ne désactivez pas ces politiques pour « faire marcher » l'application : `0011` →
`0016` corrigent des fuites de données (lecture publique de contenus privés et de
fichiers appartenant à d'autres membres).
