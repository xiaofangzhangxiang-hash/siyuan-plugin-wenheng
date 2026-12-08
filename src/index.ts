import { Plugin, Dialog, getActiveEditor, getAllEditor, getAllTabs, getFrontend, showMessage, type IProtyle, type ICommandContext } from 'siyuan';
import { TypographyCore } from './core.ts';
import { ConfigStore, timeout } from './storage.ts';
import { TypographyEngine } from './engine.ts';
import { createTypographyUI } from './ui.ts';
import type { Config, TypographyUI, Mode } from './types.ts';
import {DocumentService,ancestorsFromPath} from './documents.ts';
const FILE = 'typography.json';
export default class Wenheng extends Plugin {
    private core?: TypographyCore;
    private ui?: TypographyUI;
    private dockId = '';
    private dockElement?: HTMLElement;
    private dialog?: Dialog;
    private channel?: BroadcastChannel;
    private theme?: MutationObserver;
    private disposed = false;
    private bindings: Array<[
        string,
        (e: CustomEvent<{
            protyle: IProtyle;
        }>) => void
    ]> = [];
    private titleWatches = new Map<HTMLElement, {
        host: HTMLElement;
        protyle: IProtyle;
        input: HTMLElement | undefined;
        observer: MutationObserver;
    }>();
    private top?: HTMLElement;
    private commandsRegistered = false;
    private documents=new DocumentService();
    private navigationFocus?:{id:string;before:Map<HTMLElement,number>};
    private navigationFrame=0;
    private updateNavigationFocus(){if(!this.navigationFocus)return;cancelAnimationFrame(this.navigationFrame);this.navigationFrame=requestAnimationFrame(()=>{this.navigationFrame=0;const intent=this.navigationFocus;if(!this.disposed&&intent&&this.core?.focusNavigation(intent.id,intent.before))this.navigationFocus=undefined;});}
    private navigationInput = (e:Event) => {const target=e.target as Element|null;if(target?.closest?.('.wh-ui'))return;this.navigationFocus=undefined;cancelAnimationFrame(this.navigationFrame);this.core?.interruptNavigation(target?.closest?.('.protyle') as HTMLElement||undefined);};
    private navigationClick = (e:Event) => {
        const target=e.target as Element|null;if(!target?.closest||target.closest('.wh-ui'))return;
        const block=target.closest('.sy__outline [data-node-id],.file-tree [data-node-id],.search__list [data-node-id]') as HTMLElement|null;
        const ref=target.closest('span[data-type="block-ref"][data-id]') as HTMLElement|null;
        const link=target.closest('span[data-type~="a"][data-href^="siyuan://blocks/"]') as HTMLElement|null;
        const id=block?.dataset.nodeId||ref?.dataset.id||link?.dataset.href?.match(/^siyuan:\/\/blocks\/(\d{14}-[a-z0-9]{7})(?:[/?#]|$)/)?.[1];
        if(id&&this.core){this.navigationFocus={id,before:this.core.navigationPositions()};this.core.navigateToBlock(id);this.updateNavigationFocus();}
    };
    private pointer = (e: Event) => { this.navigationInput(e);let element = (e.target as Element | null)?.closest?.('.protyle') as HTMLElement | null; while (element) {
        if (this.core?.activate(element))
            break;
        element = element.parentElement?.closest('.protyle') as HTMLElement | null;
    } };
    onload() {
        const frontend = getFrontend();
        if (!['desktop', 'browser-desktop', 'desktop-window'].includes(frontend) || window.siyuan.config?.readonly || window.siyuan.isPublish)
            return;
        const io = { read: async () => { const result = await timeout(fetch('/api/file/getFile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: `/data/storage/petal/${this.name}/${FILE}` }) })); if (result.status === 202 || result.status === 404)
                return null; if (!result.ok)
                throw Error('配置读取失败'); return JSON.parse(await result.text()) as unknown; }, write: async (value: Config) => { const result = await timeout(this.saveData(FILE, value)); if (!result || typeof result !== 'object' || result.code !== 0)
                throw Error('版式未保存，请重试'); this.channel?.postMessage('changed'); }, lock: async <T>(task: () => Promise<T>) => { if (!navigator.locks)
                throw Error('当前窗口不支持安全保存，请使用思源桌面主窗口'); return navigator.locks.request('siyuan-plugin-wenheng-config', task); } };
        this.core = new TypographyCore(new ConfigStore(io), new TypographyEngine(), { open: () => this.showDetails(), close: () => this.closeDetails(), notify: t => showMessage(t),documents:this.documents });
        this.ui = createTypographyUI(this.core);
        this.addIcons('<symbol id="iconWenheng" viewBox="0 0 24 24"><path d="M3 5h12M9 5v15M5 20h8M16 10h5M18.5 10v10" fill="none" stroke="currentColor" stroke-width="1.7"/></symbol>');
        const self = this;
        const dock = this.addDock({ type: 'typography', config: { position: 'RightBottom', size: { width: 340, height: 0 }, icon: 'iconWenheng', title: '文衡排版', show: false }, data: {}, init() { self.dockElement = this.element as HTMLElement; self.ui?.mountDetails(this.element as HTMLElement); }, resize() { self.core?.refresh(); } });
        this.dockId = dock.id;
        this.top = this.addTopBar({ icon: 'iconWenheng', title: '文衡排版', position: 'right', callback: () => { this.attachActive(); if (this.top)
                this.ui?.openQuick(this.top); } });
        for (const event of ['loaded-protyle-static', 'loaded-protyle-dynamic', 'switch-protyle', 'switch-protyle-mode', 'destroy-protyle']) {
            const fn = (e: CustomEvent<{
                protyle: IProtyle;
            }>) => { if (this.disposed || !e.detail?.protyle)
                return; this.core?.interruptNavigation(e.detail.protyle.element);if (event === 'destroy-protyle') {
                this.titleWatches.get(e.detail.protyle.element)?.observer.disconnect();
                this.titleWatches.delete(e.detail.protyle.element);
                this.core?.detach(e.detail.protyle.element);
            }
            else
                this.attach(e.detail.protyle, event === 'switch-protyle' && getActiveEditor()?.protyle.element === e.detail.protyle.element);this.updateNavigationFocus(); };
            this.eventBus.on(event as any, fn);
            this.bindings.push([event, fn]);
        }
        document.addEventListener('pointerdown', this.pointer, true);
        document.addEventListener('keydown',this.navigationInput,true);
        document.addEventListener('click',this.navigationClick,true);
        this.theme = new MutationObserver(() => this.core?.refresh());
        this.theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme-mode'] });
        this.channel = new BroadcastChannel('siyuan-plugin-wenheng-config');
        this.channel.onmessage = () => { void this.core?.reload(); };
        void this.core.reload().then(() => { if (this.disposed)
            return; this.attachAll(); this.attachActive(); });
    }
    private registerCommands() {
        if (this.commandsRegistered)
            return;
        this.commandsRegistered = true;
        for (const [mode, key] of [['book', 'B'], ['official', 'O'], ['native', 'N']] as Array<[
            Mode,
            string
        ]>) {
            const run = (p?: IProtyle) => { if (p)
                this.attach(p, true); try {
                this.core?.quick(mode);
            }
            catch (e) {
                this.report(e);
            } };
            this.addCommand({ langKey: 'wenheng-' + mode, langText: { book: '书籍排版', official: '公文排版', native: '原生排版' }[mode as 'book' | 'official' | 'native'], hotkey: '⌥⇧⌘' + key, when: (c: ICommandContext) => !!c.protyle, editorCallback: p => run(p), execute: c => run(c.protyle) });
        }
    }
    async onDataChanged() { await this.core?.reload(); }
    onLayoutReady() { if (this.core) {
        this.registerCommands();
        this.attachAll();
        this.attachActive();
        const entry = document.querySelector(`.dock__item[data-type="${this.name + this.dockId}"]`) as HTMLElement | null;
        if (entry)
            entry.style.display = "none";
    } }
    private attachAll() { for (const editor of getAllEditor())
        this.attach(editor.protyle, false); }
    private attachActive() { const p = getActiveEditor()?.protyle; if (p)
        this.attach(p, true); }
    private attach(p: IProtyle, active = false) { if (p.lite || !p.block?.rootID || !/^\d{14}-[a-z0-9]{7}$/.test(p.block.rootID) || !p.element?.isConnected)
        return; const body = p.wysiwyg?.element as HTMLElement | undefined; if (!body || !body.classList.contains('protyle-wysiwyg') || body.closest('.protyle-lite-fragment'))
        return; const scroll = p.contentElement || body.closest('.protyle-content') as HTMLElement | null; if (!scroll)
        return; let ancestors:string[]|undefined;try{if(p.path)ancestors=ancestorsFromPath(p.path);}catch{}
        this.core?.attach({ documentId: p.block.rootID, root: p.element, body, scroll, title: this.titleInput(p), readonly: p.disabled,ancestors }); this.watchTitle(p); if (active)
        this.core?.activate(p.element); }
    private titleInput(p: IProtyle) { const host = p.title?.element; if (!host || !p.element.contains(host))
        return undefined; return (host.matches('.protyle-title__input') ? host : host.querySelector('.protyle-title__input')) as HTMLElement | undefined; }
    private watchTitle(p: IProtyle) { const host = p.title?.element; const current = this.titleWatches.get(p.element); if (current && current.host === host) {
        current.protyle = p;
        current.input = this.titleInput(p);
        return;
    } current?.observer.disconnect(); this.titleWatches.delete(p.element); if (!host)
        return; const record = { host, protyle: p, input: this.titleInput(p), observer: new MutationObserver(() => { if (this.disposed)
            return; const input = this.titleInput(record.protyle); if (input !== record.input) {
            record.input = input;
            this.attach(record.protyle, false);
        } }) }; record.observer.observe(host, { childList: true, subtree: true }); this.titleWatches.set(p.element, record); }
    private showDetails() { this.core?.preserveAll(() => { const layout = window.siyuan.layout as any; const dock = layout?.rightDock || layout?.leftDock; if (dock && this.dockId) {
        dock.toggleModel(this.name + this.dockId, true);
        if (this.dockElement)
            this.ui?.mountDetails(this.dockElement);
    }
    else {
        this.dialog = new Dialog({ title: '文衡排版', content: '<div class="wh-ui-host"></div>', width: '360px', destroyCallback: () => { if (this.core?.snapshot()) this.core.cancel(); this.dialog = undefined; } });
        const el = this.dialog.element.querySelector('.wh-ui-host') as HTMLElement;
        this.ui?.mountDetails(el);
    } }); }
    private closeDetails() { const target = this.core?.targetRoot(); this.core?.preserveAll(() => { if (this.dialog) {
        const d = this.dialog;
        this.dialog = undefined;
        d.destroy();
    }
    else {
        const layout = window.siyuan.layout as any;
        (layout?.rightDock || layout?.leftDock)?.toggleModel(this.name + this.dockId, false, true, false, false);
    } if (target?.isConnected) {
        const tab = getAllTabs().find(t => t.panelElement?.contains(target));
        tab?.parent.switchTab(tab.headElement, false, false, false, true);
        this.core?.activate(target);
    } }); }
    openSetting() { this.attachActive(); this.core?.openDetails(); }
    private report(e: unknown) { showMessage(e instanceof Error ? e.message : '排版操作失败，请重试', 5000, 'error'); }
    onunload() { this.disposed = true;cancelAnimationFrame(this.navigationFrame);this.navigationFocus=undefined; for (const [name, fn] of this.bindings)
        this.eventBus.off(name as any, fn); this.bindings = []; document.removeEventListener('pointerdown', this.pointer, true);document.removeEventListener('keydown',this.navigationInput,true);document.removeEventListener('click',this.navigationClick,true); this.theme?.disconnect(); for (const watch of this.titleWatches.values())
        watch.observer.disconnect(); this.titleWatches.clear(); this.channel?.close(); this.dialog?.destroy(); this.ui?.destroy(); this.core?.destroy(); this.top?.remove(); if (this.dockId)
        this.removeDock(this.dockId); }
}
