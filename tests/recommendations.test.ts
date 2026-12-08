import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {recommendations,recommendation,matchingRecommendation} from '../src/recommendations.ts';
import {builtin,clone,emptyConfig,isNative,validateStyle,validateConfig} from '../src/model.ts';
import {TypographyCore} from '../src/core.ts';
import {ConfigStore} from '../src/storage.ts';
import {readFileSync} from 'node:fs';
import type {TypographyEngine} from '../src/engine.ts';

test('catalogue retains five defaults and provides independent valid reading snapshots',()=>{
  const all=recommendations();assert.equal(all.length,8);assert.equal(new Set(all.map(x=>x.id)).size,8);
  for(const item of all){assert.deepEqual(validateStyle(item.style),item.style);assert.equal(matchingRecommendation(item.style),item.id);}
  for(const mode of ['book','official','daily','academic'] as const)assert.deepEqual(recommendation(mode),builtin(mode));
  all[0].style.size=40;assert.equal(recommendation('book').size,18);assert.throws(()=>recommendation('missing'));
  assert(!all.some(x=>x.id==='native'));assert.equal(recommendation('fangsong').cjk,'FangSong_GB2312');
});
test('all eight presets match the user-defined v0.1.1 table including complete headings',()=>{
  const expected=JSON.parse(readFileSync(new URL('../scripts/fixtures/recommendations-v011.json',import.meta.url),'utf8'));
  for(const row of expected){
    const p=recommendation(row.id);assert.equal(recommendations().find(x=>x.id===row.id)?.name,row.name);
    for(const key of ['cjk','latin','size','chars','leading','paragraph','indent','align'])assert.equal((p as any)[key],row[key],`${row.id}/${key}`);
    assert.equal(p.weight,400);assert.equal(p.spacing,0);assert.equal(p.widthMode,'chars');assert.equal(p.special,'wide');
    Object.values(p.headings).forEach((h,i)=>{assert.equal(h.size,row.headingSizes[i]);assert.equal(h.color,'auto');assert.equal(h.before,i?32:0);assert.equal(h.after,i?14:24);if(row.id!=='official')assert.equal(h.weight,i<3?600:500);});
    if(row.id==='fangsong')assert(Object.values(p.headings).every(x=>x.font==='Heiti SC'));
  }
});
test('recommendation matching is independent of JSON order and personal presets retain ownership',()=>{
  const p=recommendation('book-relaxed');p.edited=true;
  const reversed=Object.fromEntries(Object.entries(p).reverse());assert.equal(matchingRecommendation(validateStyle(reversed)),'book-relaxed');
  p.size=22;assert.equal(matchingRecommendation(p),undefined);
  const personal=recommendation('book');personal.custom=true;personal.presetId='custom-a';assert.equal(matchingRecommendation(personal),undefined);
});
test('fresh and old config loading makes catalogue available without writes, migrations or overrides',async()=>{
  let writes=0;const old=emptyConfig();old.global=builtin('academic');old.docs['20261207120000-abcdefg']=builtin('official');
  const p=builtin('daily');p.custom=true;p.presetId='custom-existing';p.name='已有版式';old.presets.push({id:p.presetId,style:p});
  for(const disk of [null,old]){const store=new ConfigStore({read:async()=>clone(disk),write:async()=>{writes++}});const loaded=await store.load();assert.deepEqual(loaded,disk===null?emptyConfig():validateConfig(old));assert.equal(recommendations().length,8);}
  assert.equal(writes,0);
});
test('optional independent heading alignment round trips while old defaults stay absent',()=>{
  const p=recommendation('book');p.headings.title.align='center';p.headings.title.indent=2;p.headings.h1.align='left';p.headings.h1.indent=2;
  const cfg=emptyConfig();cfg.docs['20261207120000-abcdefg']=p;const loaded=validateConfig(JSON.parse(JSON.stringify(cfg)));
  assert.equal(loaded.docs['20261207120000-abcdefg'].headings.h1.indent,2);assert.equal(loaded.docs['20261207120000-abcdefg'].headings.title.align,'center');
  assert(!('align' in builtin('book').headings.h1));assert(!('indent' in builtin('official').headings.title));
  const invalid=clone(p) as any;invalid.headings.h2.align='right';assert.throws(()=>validateStyle(invalid));delete invalid.headings.h2.align;invalid.headings.h2.indent=1;assert.throws(()=>validateStyle(invalid));
});
test('recommend, adjust, save personal, cancel, persist doc and reload reuse one config with scope intact',async()=>{
  let disk:any=null,writes=0;const {document}=parseHTML('<html><body></body></html>');const prev=globalThis.document;globalThis.document=document as unknown as Document;
  const io={read:async()=>clone(disk),write:async(v:any)=>{writes++;disk=clone(v)}};
  const engine={apply:()=>{},clear:()=>{},destroy:()=>{},preserve:(_:unknown,f:()=>void)=>f()} as unknown as TypographyEngine;
  const store=new ConfigStore(io);await store.load();const core=new TypographyCore(store,engine,{open:()=>{},close:()=>{},notify:()=>{}});
  const root=document.createElement('div');root.getBoundingClientRect=()=>({width:800,height:900}) as DOMRect;document.body.append(root);
  core.attach({root,body:root,scroll:root,documentId:'20261207120000-abcdefg'});
  try{
    assert(isNative(core.snapshot()!.style));core.begin();core.applyRecommendation('book-relaxed');assert.equal(writes,0);assert.equal(core.snapshot()?.recommendationId,'book-relaxed');core.cancel();assert(isNative(core.snapshot()!.style));
    core.applyRecommendation('book-relaxed');const changed=core.snapshot()!.style;changed.size=21;changed.edited=true;core.preview(changed);core.resetMode();assert.equal(core.snapshot()?.style.size,20);assert.equal(core.snapshot()?.style.leading,1.95);core.preview(changed);await core.preset('create','我的舒展');const id=core.snapshot()!.style.presetId!;
    assert.equal(core.snapshot()?.recommendationId,undefined);assert.equal(store.value.presets.length,1);assert.equal(store.value.global,null);assert.deepEqual(store.value.docs,{});assert.equal(recommendation('book-relaxed').size,20);
    await core.save('document');core.applyRecommendation('daily');core.begin();core.applyPreset(id);assert.equal(core.snapshot()?.style.size,21);core.cancel();assert.equal(core.snapshot()?.style.mode,'daily');
    core.quick('native');assert(isNative(core.snapshot()!.style));await core.reload();assert.equal(store.value.docs['20261207120000-abcdefg'].size,21);
    const loaded=new ConfigStore(io);await loaded.load();assert.deepEqual(loaded.value,store.value);assert.equal(loaded.value.version,1);assert.deepEqual(Object.keys(loaded.value).sort(),['docs','global','presets','version']);
  }finally{core.destroy();globalThis.document=prev;}
});
