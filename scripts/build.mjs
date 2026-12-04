// Construction de RAVENFALL avec esbuild.
//
//   node scripts/build.mjs --serve        serveur de développement (rechargement automatique), http://localhost:5173
//   node scripts/build.mjs --dev          construction unique, non minifiée, avec les outils de développement
//   node scripts/build.mjs                construction de production (minifiée), dans dist/
//   option --out=<dossier>                change le dossier de sortie (dist par défaut)
//
// Les outils de développement (__DEV__) n'existent que dans les constructions non minifiées :
// ils sont supprimés du code de production.

import { existsSync } from 'node:fs';
import { cp, mkdir, rm } from 'node:fs/promises';
import { build, context } from 'esbuild';

const args = process.argv.slice(2);
const serve = args.includes('--serve');
const dev = serve || args.includes('--dev');
const outArg = args.find((a) => a.startsWith('--out='));
const outDir = outArg ? outArg.slice('--out='.length) : 'dist';

/** Recharge la page à chaque reconstruction (développement uniquement). */
const liveReload = "new EventSource('/esbuild').addEventListener('change', () => location.reload());";

const options = {
  entryPoints: { main: 'src/main.tsx' },
  bundle: true,
  outdir: `${outDir}/assets`,
  format: 'esm',
  target: 'es2022',
  jsx: 'automatic',
  sourcemap: dev,
  minify: !dev,
  legalComments: 'none',
  define: {
    'process.env.NODE_ENV': dev ? '"development"' : '"production"',
    __DEV__: String(dev),
  },
  banner: serve ? { js: liveReload } : {},
  logLevel: 'info',
};

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
await cp('index.html', `${outDir}/index.html`);
// Fichiers statiques (rendus 3D du jeu, voir src/game/art/renders.ts) : copiés tels quels s'ils existent.
if (existsSync('public')) await cp('public', outDir, { recursive: true });

if (serve) {
  const ctx = await context(options);
  await ctx.watch();
  const { port } = await ctx.serve({ servedir: outDir, port: 5173 });
  console.log(`\nRAVENFALL : http://localhost:${port}\n`);
} else {
  const result = await build({ ...options, metafile: true });
  const bytes = Object.values(result.metafile.outputs).reduce((sum, o) => sum + o.bytes, 0);
  console.log(`Construction terminée dans ${outDir}/ (${(bytes / 1024).toFixed(0)} Kio, ${dev ? 'développement' : 'production'}).`);
}
