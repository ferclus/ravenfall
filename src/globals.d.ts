/** Vrai dans les constructions de développement, supprimé du code de production (voir scripts/build.mjs). */
declare const __DEV__: boolean;

/** Les feuilles de style sont assemblées par esbuild. */
declare module '*.css';
