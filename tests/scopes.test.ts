import {test} from 'node:test';import assert from 'node:assert/strict';import {parseHTML} from 'linkedom';
import {TypographyCore} from '../src/core.ts';import {ConfigStore} from '../src/storage.ts';
import {builtin,clone,emptyConfig,validateConfig,validateStyle,headingLayout} from '../src/model.ts';
import {DocumentService,ancestorsFromPath} from '../src/documents.ts';import type {TypographyEngine} from '../src/engine.ts';
const R='20261208090000-aaaaaaa',C='20261208090000-bbbbbbb',G='20261208090000-ccccccc',S='20261208090000-ddddddd',O='20261208090000-eeeeeee',BOX='20261208090000-fffffff';

test('unified heading alignment overrides legacy individual fields without mutating old snapshots',()=>{
 const p=builtin('book');p.headings.title.align='center';p.headings.h1.align='left';p.headings.h1.indent=2;
 const old=clone(p);assert.deepEqual(headingLayout(p),{align:'center',indent:0});p.headingLayout={align:'right',indent:2};assert.deepEqual(headingLayout(validateStyle(p)),{align:'right',indent:0});
 p.headingLayout={align:'left',indent:2};assert.deepEqual(headingLayout(p),{align:'left',indent:2});assert.deepEqual(old.headings,p.headings);
 for(const bad of [{align:'justify',indent:0},{align:'left',indent:1},{align:'right',indent:0,css:'x'}])assert.throws(()=>validateStyle({...p,headingLayout:bad}));
});
test('tree config is optional, validated, bounded and preserves old fields',()=>{
 const old=emptyConfig();assert.deepEqual(validateConfig(old),old);const cfg={...old,trees:{[R]:builtin('book')}};assert.deepEqual(validateConfig(cfg),cfg);
 for(const bad of [{bad:builtin('book')},[],{[R]:{...builtin('book'),size:100}}])assert.throws(()=>validateConfig({...old,trees:bad}));
});
test('native document service validates paths and limits metadata reads to exact subtree',async()=>{
 const calls:any[]=[];const service=new DocumentService(async(p,b:any)=>{calls.push([p,b]);if(p.endsWith('getPathByID'))return {path:`/${R}/${C}.sy`,notebook:BOX};if(p.endsWith('lsNotebooks'))return {notebooks:[{id:BOX,name:'测试笔记本'}]};if(p.endsWith('getHPathByPath'))return '/目录/子文档';if(p.endsWith('searchDocs'))return [{path:`/${R}/${C}.sy`,hPath:'目录/子文档',box:BOX},{path:'/bad.sy'}];return [{id:C},{id:G}]});
 assert.deepEqual(ancestorsFromPath(`/${R}/${C}.sy`),[R,C]);assert.throws(()=>ancestorsFromPath('/bad/../../file.sy'));
 assert.deepEqual(await service.subtreeIds(C),[C,G]);assert(calls.at(-1)[1].stmt.includes(`path LIKE '/${R}/${C}/%`));assert(!calls.at(-1)[1].stmt.includes('content'));
 assert.equal((await service.search('子文档')).length,1);await assert.rejects(()=>service.resolve("id' OR 1=1"));
});

test('tree browser reads native notebook and hierarchy metadata with readable full paths',async()=>{
 const calls:any[]=[];const service=new DocumentService(async(p,b:any)=>{calls.push([p,b]);if(p.endsWith('lsNotebooks'))return {notebooks:[{id:BOX,name:'验收本'},{id:O,name:'关闭本',closed:true},{id:S,name:'锁定本',encrypted:true,unlocked:false}]};if(p.endsWith('getHPathByPath'))return '/根文档';if(p.endsWith('listDocsByPath'))return {files:[{id:C,path:`/${R}/${C}.sy`,name:'子文档',subFileCount:1}]};return []});
 assert.deepEqual(await service.notebooks(),[{id:BOX,name:'验收本'}]);
 const children=await service.children(BOX,`/${R}.sy`);assert.equal(children[0].title,'验收本/根文档/子文档');assert.equal(children[0].hasChildren,true);assert.equal(children[0].label,'子文档');
 await assert.rejects(()=>service.children(BOX,'/../secret.sy'));await assert.rejects(()=>service.children(O));assert(!calls.some(x=>x[0].includes('getDoc')));
});

async function setup(){
 const {document}=parseHTML('<html><head></head><body></body></html>');const previous=globalThis.document;globalThis.document=document as unknown as Document;
 let disk:any=emptyConfig(),writes=0;const paths:Record<string,string[]>={[R]:[R],[C]:[R,C],[G]:[R,C,G],[S]:[R,S],[O]:[O]};
 const service={resolve:async(id:string)=>({id,title:id,notebook:BOX,path:'/'+paths[id].join('/')+'.sy',ancestors:paths[id]}),search:async()=>[],subtreeIds:async(id:string)=>Object.keys(paths).filter(x=>paths[x].includes(id))};
 const store=new ConfigStore({read:async()=>clone(disk),write:async v=>{writes++;disk=clone(v)}});await store.load();
 const engine={apply:()=>{},clear:()=>{},destroy:()=>{},preserve:(_:unknown,f:()=>void)=>f()} as unknown as TypographyEngine;
 const core=new TypographyCore(store,engine,{open:()=>{},close:()=>{},notify:()=>{},documents:service});const roots:Record<string,HTMLElement>={};
 for(const id of Object.keys(paths)){const root=document.createElement('div');root.getBoundingClientRect=()=>({width:500,height:800}) as DOMRect;document.body.append(root);roots[id]=root as unknown as HTMLElement;core.attach({documentId:id,root:roots[id],body:roots[id],scroll:roots[id],ancestors:paths[id]});}
 return {core,store,service,paths,roots,get writes(){return writes},get disk(){return disk},setDisk(v:any){disk=clone(v)},finish(){core.destroy();globalThis.document=previous}};
}
test('preserve, default overwrite, nearest tree, future document overrides and global modes',async()=>{
 const t=await setup();try{
  const cfg=emptyConfig();cfg.docs[C]=builtin('daily');cfg.docs[O]=builtin('official');cfg.presets=[{id:'custom-keep',style:{...builtin('academic'),name:'保留个人版式',custom:true,presetId:'custom-keep'}}];
  t.setDisk({...cfg,trees:{[G]:builtin('academic'),[O]:builtin('official')}});await t.core.reload();t.core.activate(t.roots[R]);t.core.applyRecommendation('book-relaxed');await t.core.saveTree(R,false);
  t.core.activate(t.roots[C]);assert.equal(t.core.snapshot()?.source,'文档独立设置');t.core.activate(t.roots[G]);assert.equal(t.core.snapshot()?.style.mode,'academic');t.core.activate(t.roots[S]);assert.equal(t.core.snapshot()?.style.size,20);
  t.core.activate(t.roots[R]);t.core.applyRecommendation('large');await t.core.saveTree(R);assert(!t.store.value.docs[C]);assert(!t.store.value.trees?.[G]);assert(t.store.value.docs[O]);assert(t.store.value.trees?.[O]);assert.equal(t.store.value.presets.length,1);
  for(const id of [R,C,G,S]){t.core.activate(t.roots[id]);assert.equal(t.core.snapshot()?.style.size,24)}
  t.core.activate(t.roots[C]);t.core.quick('daily');await t.core.save('document');assert.equal(t.core.snapshot()?.style.mode,'daily');
  t.core.activate(t.roots[S]);t.core.quick('academic');await t.core.save('global',false);assert(t.store.value.docs[C]);assert(t.store.value.trees?.[R]);
  t.core.quick('book');await t.core.save('global',true);assert.deepEqual(t.store.value.docs,{});assert.equal(t.store.value.trees,undefined);assert.equal(t.store.value.presets.length,1);
 }finally{t.finish()}
});
test('moving a document uses its current native ancestry, not its title or old path',async()=>{
 const t=await setup();try{t.setDisk({...emptyConfig(),trees:{[R]:builtin('book'),[O]:builtin('official')}});await t.core.reload();t.core.activate(t.roots[C]);assert.equal(t.core.snapshot()?.style.mode,'book');t.paths[C]=[O,C];await t.core.reload();assert.equal(t.core.snapshot()?.style.mode,'official');}finally{t.finish()}
});
test('tree lookup failure retains preview and original config, with no writes',async()=>{
 const t=await setup();try{t.core.applyRecommendation('large');t.service.subtreeIds=async()=>{throw Error('denied')};const before=clone(t.store.value);await assert.rejects(()=>t.core.saveTree(R));assert.deepEqual(t.store.value,before);assert.equal(t.writes,0);assert.equal(t.core.snapshot()?.style.size,24);}finally{t.finish()}
});
test('applying to another tree keeps current editor preview and preset deletion leaves tree snapshot',async()=>{
 const t=await setup();try{t.core.activate(t.roots[O]);t.core.applyRecommendation('large');await t.core.saveTree(R);assert.equal(t.core.snapshot()?.style.size,24);assert.equal(t.core.snapshot()?.source,'临时预览');await t.core.preset('create','我的版式');await t.core.saveTree(O);const preset=t.store.value.presets[0];assert.equal(t.store.value.trees?.[O].presetId,preset.id);await t.core.preset('delete');assert.equal(t.store.value.presets.length,0);assert.equal(t.store.value.trees?.[O].presetId,undefined);assert.equal(t.store.value.trees?.[O].size,24);}finally{t.finish()}
});

test('apply checkpoints cancel baseline while panel stays open, personal save stays independent',async()=>{
 const t=await setup();try{
  t.core.activate(t.roots[R]);t.core.begin();t.core.quick('book');await t.core.save('document');
  assert.equal(t.disk.docs[R].mode,'book');t.core.quick('daily');t.core.cancel();assert.equal(t.core.snapshot()?.style.mode,'book');
  t.core.begin();t.core.quick('academic');await t.core.saveTree(R,false);t.core.quick('official');t.core.cancel();assert.equal(t.core.snapshot()?.style.mode,'book','preserved document still overrides new tree after cancel');
  t.core.begin();t.core.quick('official');await t.core.saveTree(R,true);t.core.quick('daily');t.core.cancel();assert.equal(t.core.snapshot()?.style.mode,'official');
  t.core.begin();t.core.quick('academic');await t.core.save('global',true);t.core.quick('daily');t.core.cancel();assert.equal(t.core.snapshot()?.style.mode,'academic');
  const docs=clone(t.disk.docs),global=clone(t.disk.global);t.core.begin();t.core.quick('book');await t.core.preset('create','仅个人保存');assert.deepEqual(t.disk.docs,docs);assert.deepEqual(t.disk.global,global);t.core.cancel();assert.equal(t.core.snapshot()?.style.mode,'academic');
 }finally{t.finish()}
});

test('v014 pending, edited and restore reflect saved snapshots without migrating mixed headings',async()=>{
 const t=await setup();try{
  t.core.activate(t.roots[R]);assert.equal(t.core.snapshot()?.pending,false);t.core.begin();t.core.applyRecommendation('official');let s=t.core.snapshot()!;assert.equal(s.pending,true);assert.equal(s.presetEdited,false);assert.notEqual(s.style.headings.title.font,s.style.headings.h1.font);
  const p=clone(s.style);p.headings.h2.size=25;t.core.preview(p);assert.equal(t.core.snapshot()?.presetEdited,true);t.core.resetMode();assert.equal(t.core.snapshot()?.style.headings.h2.size,64/3);
  let custom=t.core.snapshot()!.style;custom.size=27.625;custom.headings.h2.font='Songti SC';t.core.preview(custom);await t.core.preset('create','保存的混合版式');const original=clone(t.core.snapshot()!.style);custom=clone(original);custom.headings.h2.size=30;custom.size=24;t.core.preview(custom);assert.equal(t.core.snapshot()?.canRestore,true);t.core.resetMode();assert.deepEqual(t.core.snapshot()?.style,original);assert.equal(t.core.snapshot()?.presetEdited,false);
  await t.core.save('document');assert.equal(t.core.snapshot()?.pending,false);assert.equal(t.core.snapshot()?.hasDocumentStyle,true);
 }finally{t.finish()}
});
test('v014 inheritance and clearing a single tree preserve descendants and committed cancel baseline',async()=>{
 const t=await setup();try{
  t.setDisk({...emptyConfig(),docs:{[R]:builtin('native'),[C]:builtin('daily')},trees:{[R]:builtin('book'),[G]:builtin('academic')}});await t.core.reload();t.core.activate(t.roots[R]);t.core.begin();await t.core.clearDocument();assert.equal(t.core.snapshot()?.style.mode,'book');t.core.quick('official');t.core.cancel();assert.equal(t.core.snapshot()?.style.mode,'book');assert.equal(t.core.snapshot()?.hasDocumentStyle,false);
  t.core.begin();await t.core.clearTree(R);assert(!t.store.value.trees?.[R]);assert(t.store.value.trees?.[G]);assert(t.store.value.docs[C]);t.core.quick('official');t.core.cancel();assert.equal(t.core.snapshot()?.source,'原生');
 }finally{t.finish()}
});
