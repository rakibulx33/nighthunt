import { build } from 'esbuild';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
const dir = new URL('../', import.meta.url).pathname;
await mkdir(dir + 'dist', { recursive: true });
await build({ entryPoints: [dir + 'client/main.js'], bundle: true, minify: true, format: 'iife', target: 'chrome80', outfile: dir + 'dist/app.js', logLevel: 'warning' });
await cp(dir + 'client/index.html', dir + 'dist/index.html');
await cp(dir + 'client/style.css', dir + 'dist/style.css');
// One self-contained file, for previewing.
const html = await readFile(dir + 'client/index.html', 'utf8'), js = await readFile(dir + 'dist/app.js', 'utf8'), css = await readFile(dir + 'client/style.css', 'utf8');
await writeFile(dir + 'dist/preview.html', html.replace('<html lang="en">', '<html lang="en" data-preview="1">').replace('<link rel="stylesheet" href="style.css">', () => `<style>${css}</style>`).replace('<script src="app.js"></script>', () => `<script>${js.replace(/<\/script/g, '<\\/script')}</script>`));
console.log('built dist/ (app.js ' + Math.round(js.length / 1024) + ' KB)');
