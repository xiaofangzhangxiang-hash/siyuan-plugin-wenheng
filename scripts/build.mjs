import {build} from 'esbuild';import {zipSync} from 'fflate';import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {dirname} from 'node:path';
await mkdir('dist',{recursive:true});await mkdir('artifacts',{recursive:true});await build({entryPoints:['src/index.ts'],outfile:'dist/index.js',bundle:true,format:'cjs',target:'chrome120',external:['siyuan'],minify:false});
await copyFile('plugin.json','dist/plugin.json');await copyFile('README.plugin.md','dist/README.md');await copyFile('LICENSE','dist/LICENSE');
await writeFile('dist/index.css',await readFile('src/ui.css','utf8'));
// Explicit package contents; development files are never collected recursively.
const files=['index.js','index.css','plugin.json','README.md','LICENSE','THIRD_PARTY_NOTICES.md','icon.png','preview.png','images/layouts.png','images/settings.png','images/scope.png'];
for(const name of files.slice(5)){await mkdir(dirname('dist/'+name),{recursive:true});await copyFile(name,'dist/'+name)}
const zip={};for(const name of files)zip[name]=[new Uint8Array(await readFile('dist/'+name)),{mtime:new Date('2026-01-01T00:00:00Z')}];await writeFile('artifacts/package.zip',zipSync(zip));console.log('Built dist/ and artifacts/package.zip ('+files.length+' allowlisted files)');

const candidate = await build({stdin:{contents:'export { ENGINE_CSS as default } from "./src/engine.ts"',resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'neutral',target:'es2022'});
const css = (await import('data:text/javascript;base64,'+Buffer.from(candidate.outputFiles[0].text).toString('base64'))).default;
await writeFile('artifacts/wenheng-editor.css',css);
