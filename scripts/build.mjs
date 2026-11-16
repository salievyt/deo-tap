import { build } from 'esbuild';
import { readFile, writeFile, readdir, mkdir, rm, copyFile } from 'node:fs/promises';
import { resolve, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const client = resolve(root, 'client');
execFileSync('npm', ['run', 'build'], { cwd: client, stdio: 'inherit', env: {...process.env, VITE_HOSTED_SIWC: '1'} });
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.ico':'image/x-icon','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.webmanifest':'application/manifest+json'};
const assets = {};
async function collect(dir) {
  for (const entry of await readdir(dir, {withFileTypes:true})) {
    const path = resolve(dir, entry.name);
    if(entry.isDirectory()) await collect(path);
    else {
      const name = '/' + relative(resolve(client,'dist'), path).replaceAll('\\','/');
      const data = await readFile(path);
      assets[name] = {type:types[extname(path)] || 'application/octet-stream', data:data.toString('base64')};
    }
  }
}
await collect(resolve(client,'dist'));
await rm(resolve(root,'dist'), {recursive:true, force:true});
await mkdir(resolve(root,'dist/server'), {recursive:true});
await mkdir(resolve(root,'dist/.openai'), {recursive:true});
await build({entryPoints:[resolve(root,'worker/index.js')], outfile:resolve(root,'dist/server/index.js'), bundle:true, format:'esm', platform:'browser', target:'es2022', minify:true, define:{__STATIC_ASSETS__:JSON.stringify(assets)}});
await copyFile(resolve(root,'.openai/hosting.json'),resolve(root,'dist/.openai/hosting.json'));
// Sites applies these on publish; the storage bridge itself never runs DDL.
await mkdir(resolve(root,'dist/.openai/drizzle/meta'), {recursive:true});
for (const name of await readdir(resolve(root,'drizzle'))) if (name.endsWith('.sql')) await copyFile(resolve(root,'drizzle',name),resolve(root,'dist/.openai/drizzle',name));
for (const name of await readdir(resolve(root,'drizzle/meta'))) await copyFile(resolve(root,'drizzle/meta',name),resolve(root,'dist/.openai/drizzle/meta',name));
console.log(`Built Worker with ${Object.keys(assets).length} embedded assets`);
