import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {unzipSync} from 'fflate';
const files = unzipSync(await readFile('artifacts/package.zip'));
const names = ['index.js','index.css','plugin.json','README.md','LICENSE','THIRD_PARTY_NOTICES.md','icon.png','preview.png','images/layouts.png','images/settings.png','images/scope.png'];
assert.deepEqual(Object.keys(files).sort(), names.sort());
const manifest = JSON.parse(Buffer.from(files['plugin.json']).toString());
assert.equal(manifest.name, 'siyuan-plugin-wenheng');
assert.equal(manifest.author, 'johnnysevn');
assert.equal(manifest.url, 'https://github.com/xiaofangzhangxiang-hash/siyuan-plugin-wenheng');
assert.equal(manifest.version, JSON.parse(await readFile('package.json','utf8')).version);
assert.equal(manifest.displayName.default, '文衡');
assert.equal(manifest.displayName['zh-CN'], '文衡');
assert.equal(manifest.icon, 'icon.png'); assert.equal(manifest.preview, 'preview.png');
for (const name of names.filter(x => x !== 'index.js' && x !== 'index.css')) {
  const source = name === 'README.md' ? 'README.plugin.md' : name;
  assert(Buffer.from(files[name]).equals(await readFile(source)), name + ' differs from source');
}
assert(Buffer.from(files['index.css']).equals(await readFile('src/ui.css')));
const readme = Buffer.from(files['README.md']).toString();
for (const match of readme.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) assert(files[match[1]], 'Missing offline image: '+match[1]);
for (const [name,w,h,limit] of [['icon.png',160,160,64*1024],['preview.png',1024,768,512*1024]]) {
  const b=Buffer.from(files[name]); assert.equal(b.subarray(1,4).toString(),'PNG');
  assert.equal(b.readUInt32BE(16),w); assert.equal(b.readUInt32BE(20),h); assert(b.length<=limit);
}
for (const [name, bytes] of Object.entries(files)) {
  if (/\.(js|css|json|md)$/.test(name)) {
    const text=Buffer.from(bytes).toString();
    assert(!/\/Users\/|\/Volumes\/|[A-Za-z]:\\Users\\|BEGIN (?:RSA |OPENSSH )?PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/.test(text), 'Private path or credential pattern: '+name);
    assert(!text.includes('文恒'), 'Incorrect display name: '+name);
  }
}
console.log('Release package: manifest, 11-file whitelist, offline images, exact source bytes, dimensions and privacy patterns passed.');
