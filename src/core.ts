import {recommendations, recommendation, matchingRecommendation} from './recommendations.ts';
import { builtin, clone, emptyConfig, importPresets, isNative, validateStyle, headingLayout } from './model.ts';
import type {DocumentService} from './documents.ts';
import { ConfigStore } from './storage.ts';
import { TypographyEngine, type EditorSurface } from './engine.ts';
import type { Config, Mode, TypographyBridge, TypographyStyle, UISnapshot } from './types.ts';
function sameAppearance(a:TypographyStyle,b:TypographyStyle):boolean {
    const view=(p:TypographyStyle)=>{
        const {name,edited,custom,presetId,headings,headingLayout:layout,...body}=p;
        return {native:isNative(p),...body,layout:headingLayout(p),headings:Object.fromEntries(Object.entries(headings).map(([k,{align,indent,...h}])=>[k,h]))};
    };
    const ordered=(v:any):any=>v&&typeof v==='object'?Array.isArray(v)?v.map(ordered):Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,ordered(x)])):v;
    return JSON.stringify(ordered(view(a)))===JSON.stringify(ordered(view(b)));
}
interface Controller {
    surface: EditorSurface;
    temp: TypographyStyle | null;
    before: TypographyStyle | null | undefined;
}
export class TypographyCore implements TypographyBridge {
    private editors = new Map<HTMLElement, Controller>();
    private active: Controller | null = null;
    private counter = 0;
    private sessionOpen = false;
    private listeners = new Set<() => void>();
    private dead = false;
    private markers = new Map<HTMLElement, [
        string | null,
        string | null
    ]>();
    constructor(readonly store: ConfigStore, readonly engine: TypographyEngine, private host: {
        open: () => void;
        close: () => void;
        notify: (text: string) => void;
        documents?:Pick<DocumentService,'resolve'|'search'|'subtreeIds'> & Partial<Pick<DocumentService,'notebooks'|'children'>>;
    }) { }
    subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
    private emit() { if (!this.dead)
        for (const fn of this.listeners)
            fn(); }
    attach(input: Omit<EditorSurface, 'id'>) { let c = this.editors.get(input.root); if (c && c.surface.documentId !== input.documentId) {
        this.engine.clear(c.surface);
        if(this.active===c)this.active=null;
        this.editors.delete(input.root);
        c = undefined;
    } if (!c) {
        c = { surface: { ...input, id: String(++this.counter) }, temp: null, before: undefined };
        this.editors.set(input.root, c);
    }
    else {
        if (c.surface.body !== input.body || c.surface.title !== input.title)
            this.engine.clear(c.surface);
        c.surface = { ...input, id: c.surface.id };
    } if (!this.active)
        this.active = c; this.apply(c); this.markActive(); this.emit(); return c.surface.id; }
    activate(root: HTMLElement) { const next = this.editors.get(root); if (!next)
        return false; if (next === this.active)
        return true; const editing = this.sessionOpen; this.active = next; this.markActive(); if (editing)
        this.begin();
    else
        this.emit(); return true; }
    detach(root: HTMLElement) { const c = this.editors.get(root); if (!c)
        return; this.engine.clear(c.surface); this.editors.delete(root); this.restoreMarker(root); if (this.active === c)
        this.active = null; this.markActive(); this.emit(); }
    private markActive() { const split = [...this.editors.values()].filter(c => c.surface.root.isConnected && c.surface.root.getBoundingClientRect().width > 0 && c.surface.root.getBoundingClientRect().height > 0).length > 1; for (const [root, c] of this.editors) {
        if (!this.markers.has(root))
            this.markers.set(root, [root.getAttribute('data-wh-selected'), root.getAttribute('data-wh-split')]);
        root.setAttribute('data-wh-selected', String(c === this.active));
        root.setAttribute('data-wh-split', String(split));
    } }
    private restoreMarker(root: HTMLElement) { const old = this.markers.get(root); if (old) {
        for (const [i, key] of ['data-wh-selected', 'data-wh-split'].entries())
            old[i] === null ? root.removeAttribute(key) : root.setAttribute(key, old[i]!);
        this.markers.delete(root);
    } }
    targetRoot() { return this.active?.surface.root; }
    interruptNavigation(root?:HTMLElement){this.engine.cancelPending(root);}
    navigateToBlock(id:string){
        if(!/^\d{14}-[a-z0-9]{7}$/.test(id))return;
        for(const c of this.editors.values())if(c.surface.documentId===id||c.surface.body.querySelector(`[data-node-id="${id}"]`))this.engine.navigateTo(c.surface);
    }
    navigationPositions(){return new Map([...this.editors.values()].map(c=>[c.surface.root,c.surface.scroll.scrollTop]));}
    focusNavigation(id:string,before:Map<HTMLElement,number>):boolean{
        if(!/^\d{14}-[a-z0-9]{7}$/.test(id))return false;
        const visible=[...this.editors.values()].filter(c=>{
            const s=c.surface;if(!s.root.isConnected||s.root.getBoundingClientRect().width<=0)return false;
            if(s.documentId===id)return true;
            const block=s.body.querySelector(`[data-node-id="${id}"]`),r=block?.getBoundingClientRect(),v=s.scroll.getBoundingClientRect();return !!r&&r.bottom>v.top&&r.top<v.bottom;
        });
        const moved=visible.filter(c=>!before.has(c.surface.root)||Math.abs(c.surface.scroll.scrollTop-before.get(c.surface.root)!)>1);
        const target=moved.length===1?moved[0]:visible.length===1?visible[0]:undefined;
        return target?this.activate(target.surface.root):false;
    }
    private current() { if (!this.active || !this.active.surface.root.isConnected)
        throw Error('请先打开文档'); return this.active; }
    private effective(c: Controller,preview=true) { const doc = this.store.value.docs[c.surface.documentId];
        const ancestors=c.surface.ancestors??[c.surface.documentId];
        const rootId=[...ancestors].reverse().find(id=>this.store.value.trees?.[id]);
        const tree=rootId?this.store.value.trees?.[rootId]:undefined;
        return preview&&c.temp ? { style: c.temp, source: '临时预览' as const } : doc ? { style: doc, source: '文档独立设置' as const } : tree ? {style:tree,source:'文档树设置' as const,treeRootId:rootId} : this.store.value.global ? { style: this.store.value.global, source: '全局默认' as const } : { style: builtin('native'), source: '原生' as const }; }
    private definition(p:TypographyStyle){return p.presetId?this.store.value.presets.find(x=>x.id===p.presetId)?.style:recommendations().find(x=>x.style.name===p.name&&x.style.mode===p.mode)?.style;}
    snapshot(): UISnapshot | null { try {
        const c = this.current(), e = this.effective(c),original=this.definition(e.style);
        return clone({ editorId: c.surface.id, documentId: c.surface.documentId, documentTitle: c.surface.title?.textContent?.trim() || '当前文档', style: e.style, headingLayout:headingLayout(e.style),treeRootId:this.effective(c,false).treeRootId,recommendationId: matchingRecommendation(e.style), pending:!sameAppearance(e.style,this.effective(c,false).style),presetEdited:!!original&&!sameAppearance(e.style,original),canRestore:!!original&&!sameAppearance(e.style,original),hasDocumentStyle:!!this.store.value.docs[c.surface.documentId],treeStyleIds:Object.keys(this.store.value.trees??{}),source: e.source, presets: this.store.value.presets, theme: document.documentElement.dataset.themeMode === 'dark' || document.documentElement.dataset.themeMode === '1' ? 'dark' : 'light', readonly: !!c.surface.readonly, storageError: this.store.error || undefined });
    }
    catch {
        return null;
    } }
    private apply(c: Controller) { this.engine.apply(c.surface, this.effective(c).style); }
    refresh() { for (const c of this.editors.values())
        this.apply(c); this.emit(); }
    async reload() { if (this.dead)
        return; await this.store.load(); if (!this.dead){await this.refreshPaths();this.refresh();} }
    recommendations() { return recommendations(); }
    applyRecommendation(id:string) { const p=recommendation(id), c=this.current(); c.temp=p;this.apply(c);this.emit(); }
    quick(mode: Mode) { const c = this.current(); c.temp=builtin(mode);this.apply(c);this.emit(); }
    applyPreset(id: string) { const p = this.store.value.presets.find(x => x.id === id); if (!p)
        throw Error('版式已移除，请重新选择'); const c = this.current(); c.temp = clone(p.style); this.apply(c); this.emit(); }
    begin() { const c = this.current(); this.sessionOpen=true; if (c.before === undefined)
        c.before = clone(c.temp); this.emit(); }
    preview(style: TypographyStyle) { const c = this.current(), p = validateStyle(style); if (isNative(this.effective(c).style) && !isNative(p))
        throw Error('请先基于原生创建自定义版式'); if (isNative(p) && p.edited)
        throw Error('原生不能直接调参'); c.temp = p; this.apply(c); this.emit(); }
    private endSession(){this.sessionOpen=false;for(const c of this.editors.values())c.before=undefined;}
    cancel() { const c = this.current(); if (c.before !== undefined) {
        c.temp = clone(c.before);
        this.apply(c);
    } this.endSession();this.emit(); }
    keep() { this.current();this.endSession();this.emit(); }
    private async change(op: (cfg: Config) => Config) { await this.store.change(op); if (!this.dead)
        this.refresh(); }
    async save(scope: 'document' | 'global',overwrite=false) { const c = this.current(), id = c.surface.documentId, style = clone(this.effective(c).style); await this.change(cfg => { if (scope === 'document')
        cfg.docs[id] = style;
    else {cfg.global = style;if(overwrite){cfg.docs={};delete cfg.trees;}} return cfg; }); if (this.dead)
        return; c.temp = null; c.before = this.sessionOpen ? null : undefined; this.refresh(); }
    async clearDocument() { const c = this.current(), id = c.surface.documentId; await this.change(cfg => { delete cfg.docs[id]; return cfg; }); if (!this.dead) {
        c.temp = null;
        c.before = this.sessionOpen?null:undefined;
        this.refresh();
    } }
    async findDocuments(query:string){
        const service=this.host.documents;if(!service)throw Error('文档选择暂不可用，请重新打开设置');
        const current=this.current(),id=current.surface.documentId;
        const results=await service.search(query);
        if(!query.trim()){
            const item=await service.resolve(id);
            return [item,...results.filter(x=>x.id!==id)];
        }
        return results;
    }
    async listNotebooks(){
        const service=this.host.documents;if(!service?.notebooks)throw Error('笔记本列表未能读取，请重试');
        return service.notebooks();
    }
    async listDocuments(notebook:string,path='/'){
        const service=this.host.documents;if(!service?.children)throw Error('文档列表未能读取，请重试');
        return service.children(notebook,path);
    }
    async saveTree(rootId:string,overwrite=true){
        const c=this.current(),style=clone(this.effective(c).style),service=this.host.documents;
        if(!service)throw Error('文档树设置暂不可用');
        await service.resolve(rootId);
        const covered=overwrite?new Set(await service.subtreeIds(rootId)):null;
        await this.change(cfg=>{
            if(covered){for(const id of covered){delete cfg.docs[id];if(cfg.trees)delete cfg.trees[id];}}
            (cfg.trees??={})[rootId]=style;return cfg;
        });
        if(!this.dead){await this.refreshPaths();if(c.surface.ancestors?.includes(rootId))c.temp=null;c.before=this.sessionOpen?clone(c.temp):undefined;this.refresh();}
    }
    async clearTree(rootId:string){
        if(!/^\d{14}-[a-z0-9]{7}$/.test(rootId))throw Error('文档树标识不正确');
        const c=this.current();await this.change(cfg=>{if(cfg.trees){delete cfg.trees[rootId];if(!Object.keys(cfg.trees).length)delete cfg.trees;}return cfg;});
        if(!this.dead){if(c.surface.ancestors?.includes(rootId))c.temp=null;c.before=this.sessionOpen?clone(c.temp):undefined;this.refresh();}
    }
    private async refreshPaths(){
        if(!this.host.documents)return;
        await Promise.all([...this.editors.values()].map(async c=>{
            try{const value=await this.host.documents!.resolve(c.surface.documentId);if(!this.dead&&this.editors.get(c.surface.root)===c)c.surface.ancestors=value.ancestors;}catch{/* Keep last native path. A later native editor event retries. */}
        }));
    }
    nativeCustom() { const c = this.current(); if (!isNative(this.effective(c).style))
        return; const p = builtin('native'); p.custom = true; p.name = '原生自定义'; p.edited = true; c.temp = p; this.apply(c); this.emit(); }
    resetMode() { const c = this.current(), old = this.effective(c).style; if (isNative(old))
        return; const initial = !old.presetId && recommendations().find(x=>x.style.mode===old.mode&&x.style.name===old.name);
        const personal=old.presetId?this.store.value.presets.find(x=>x.id===old.presetId):undefined;
        const p = personal?clone(personal.style):initial ? clone(initial.style) : builtin(old.mode); if (old.custom || old.presetId) {
        p.custom = true;
        p.name = old.name;
        if (old.presetId)
            p.presetId = old.presetId;
    } c.temp = p; this.apply(c); this.emit(); }
    async preset(action: 'create' | 'copy' | 'rename' | 'update' | 'delete', name?: string) {
        const c = this.current(), style = clone(this.effective(c).style), id = style.presetId;
        let chosen: string | undefined;
        const newId = 'custom-' + crypto.randomUUID().replace(/-/g, '');
        await this.change(cfg => {
            const item = cfg.presets.find(x => x.id === id);
            if (['rename', 'update', 'delete'].includes(action) && !item) {
                if (action === 'delete')
                    return cfg;
                throw Error('请先选择自定义版式');
            }
            if (action === 'delete') {
                cfg.presets = cfg.presets.filter(x => x.id !== id);
                for (const p of [...Object.values(cfg.docs),...Object.values(cfg.trees??{}), cfg.global])
                    if (p && p.presetId === id) {
                        delete p.presetId;
                        p.custom = true;
                    }
                return cfg;
            }
            const p = clone(style);
            if (action === 'create' || action === 'copy' || action === 'rename') {
                if (!name?.trim() || name.length > 32)
                    throw Error('请输入1—32字的版式名称');
                p.name = name.trim();
                if (cfg.presets.some(x => x.style.name === p.name && x.id !== id)) {
                    const duplicate = cfg.presets.find(x => x.style.name === p.name)!;
                    const semantic = (s: TypographyStyle) => { const v = clone(s); delete v.presetId; v.custom = true; return JSON.stringify(v); };
                    if (action === 'create' && semantic(duplicate.style) === semantic(p)) {
                        chosen = duplicate.id;
                        return cfg;
                    }
                    throw Error('已有同名版式，请换一个名称');
                }
            }
            p.custom = true;
            p.presetId = (action === 'rename' || action === 'update') ? id : newId;
            chosen = p.presetId;
            if (item && (action === 'rename' || action === 'update'))
                item.style = p;
            else
                cfg.presets.push({ id: p.presetId!, style: p });
            return cfg;
        });
        if (this.dead)
            return;
        if (action === 'delete') {
            for (const editor of this.editors.values()) {
                for (const p of [editor.temp, editor.before])
                    if (p && p.presetId === id) {
                        delete p.presetId;
                        p.custom = true;
                    }
            }
        }
        else {
            const item = this.store.value.presets.find(x => x.id === chosen);
            if (item)
                c.temp = clone(item.style);
        }
        this.refresh();
    }
    exportPresets() { return JSON.stringify({ version: 1, presets: clone(this.store.value.presets) }, null, 2); }
    async importPresets(json: string) { await this.change(cfg => importPresets(json, cfg)); }
    fontStatus(font: string) { if (typeof document === 'undefined')
        return '字体未检测'; const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d'); if (!ctx)
        return '字体未检测，请看文字样本'; const sample = '天地玄黄，公文阅读Typography123'; const widths = (face: string) => ['monospace', 'sans-serif', 'serif'].map(fallback => { ctx.font = `18px ${face ? JSON.stringify(face) + ',' : ''}${fallback}`; return ctx.measureText(sample).width; }); const actual = widths(font), fallback = widths(''); return actual.some((v, i) => Math.abs(v - fallback[i]) > .1) ? '检测到本机字体；请核对样本文字' : '未确认该字体，使用系统宋体回退'; }
    openDetails() { if(this.snapshot())this.begin(); this.host.open(); }
    closeDetails() { this.endSession();this.host.close(); }
    notify(text: string) { this.host.notify(text); }
    preserveAll(action: () => void) { const surfaces = [...this.editors.values()].map(x => x.surface); const wrap = (i: number): void => i === surfaces.length ? action() : this.engine.preserve(surfaces[i], () => wrap(i + 1), true); wrap(0); }
    destroy() { this.dead = true; this.listeners.clear(); for (const root of this.markers.keys())
        this.restoreMarker(root); this.editors.clear(); this.active = null; this.engine.destroy(); this.store.dispose(); }
}
