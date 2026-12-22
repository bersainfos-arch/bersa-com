// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { interfaceTranslations } from "./tooling/interface-translations";

export default defineConfig({
  vite: {
    plugins: [interfaceTranslations()],
    // Cloudflare fournit ce module natif à l’exécution du Worker ; le bundler
    // GitHub/Lovable ne doit pas tenter de le résoudre comme une dépendance npm.
    build: { rolldownOptions: { external: ["cloudflare:workers"] } },
  },
  // Pin the generated Nitro Wrangler config to the existing production Worker.
  // The standalone wrangler.jsonc name is not guaranteed to be copied into Nitro's
  // generated .output/server/wrangler.json unless it is also set here.
  nitro: {
    cloudflare: {
      deployConfig: true,
      // Le nom du Worker est normalisé dans la configuration Nitro générée
      // par le preflight post-build, car l'adaptateur ne type pas d'option wrangler.
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
