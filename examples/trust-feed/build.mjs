import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
process.chdir(import.meta.dirname);
mkdirSync('dist', { recursive: true });
for (const file of ['index.html', 'style.css']) copyFileSync(file, 'dist/' + file);
await build({absWorkingDir:import.meta.dirname, entryPoints:['app.ts'], outfile:'dist/app.js', bundle:true, platform:'browser', target:'es2022', minify:true});
