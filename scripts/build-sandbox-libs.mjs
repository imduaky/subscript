/**
 * Bundles pure-JS sandbox libraries into `src/sandbox/generated/sandbox-libs.bundle.js`
 * for direct evaluation inside `isolated-vm` (no Node.js built-ins allowed).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const entryFile = path.join(rootDir, 'src/sandbox/sandboxLibsEntry.js');
const outFile = path.join(rootDir, 'src/sandbox/generated/sandbox-libs.bundle.js');

fs.mkdirSync(path.dirname(outFile), { recursive: true });

const result = await esbuild.build({
  entryPoints: [entryFile],
  outfile: outFile,
  bundle: true,
  format: 'iife',
  platform: 'neutral',
  target: ['es2022'],
  mainFields: ['module', 'main'],
  minify: true,
  metafile: true,
  logLevel: 'info',
});

const outputText = fs.readFileSync(outFile, 'utf8');
const forbiddenRefs = [];
for (const pattern of [/\brequire\s*\(\s*["']node:/g, /\bprocess\.versions\b/g]) {
  if (pattern.test(outputText)) {
    forbiddenRefs.push(String(pattern));
  }
}

if (forbiddenRefs.length > 0) {
  throw new Error(`Sandbox bundle contains forbidden Node.js references: ${forbiddenRefs.join(', ')}`);
}

const stats = fs.statSync(outFile);
console.log(
  `Built ${path.relative(rootDir, outFile)} (${(stats.size / 1024).toFixed(1)} KiB, ${Object.keys(result.metafile.inputs).length} input files)`,
);
