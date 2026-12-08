import { HEADINGS, isNative, validateStyle, FONTS, headingLayout } from './model.ts';
import type { TypographyStyle } from './types.ts';
export interface EditorSurface {
    id: string;
    documentId: string;
    root: HTMLElement;
    body: HTMLElement;
    scroll: HTMLElement;
    title?: HTMLElement;
    readonly?: boolean;
    ancestors?:string[];
}
const ALLOWED = '[data-type="NodeParagraph"],[data-type="NodeList"],[data-type="NodeBlockquote"]';
const excluded = '.protyle-wysiwyg__embed,.protyle-lite-fragment,[data-type="NodeAttributeView"],[data-type="NodeTable"],[data-type="NodeCodeBlock"]';
// No global editor font, padding or database/toolbar styles; explicit inline formatting wins.
export const ENGINE_CSS = `
@font-face {font-family:"Wenheng Latin System";src:local(".AppleSystemUIFont"),local("Segoe UI"),local("Arial"),local("DejaVu Sans");unicode-range:U+0000-024F,U+1E00-1EFF;font-display:swap;}
.protyle[data-wh-selected="true"][data-wh-split="true"] {outline:2px solid var(--b3-theme-primary);outline-offset:-2px;}
.wh-document[data-wh-active] {--wh-body-color:var(--b3-theme-on-background);}
.wh-document[data-wh-active] > :is(${ALLOWED},[data-type="NodeHeading"]) {inline-size:min(100%,var(--wh-width));max-inline-size:min(100%,var(--wh-width));margin-inline:auto;box-sizing:border-box;}
.wh-document[data-wh-active] [data-type="NodeParagraph"]:not(:is(${excluded}) *),
.wh-document[data-wh-active] [data-type="NodeListItem"]:not(:is(${excluded}) *) {font-family:var(--wh-latin),var(--wh-cjk),"Songti SC","SimSun",serif;font-size:var(--wh-size);font-weight:var(--wh-weight);line-height:var(--wh-leading);letter-spacing:var(--wh-spacing);color:var(--wh-body-color);line-break:strict;word-break:normal;overflow-wrap:anywhere;}
.wh-document[data-wh-active] [data-type="NodeParagraph"]:not(:is(${excluded}) *) {margin-block:0 var(--wh-paragraph);text-align:var(--wh-align);text-align-last:auto;}
.wh-document[data-wh-active] > [data-type="NodeParagraph"] {text-indent:var(--wh-indent);}
.wh-document[data-wh-active] [data-type="NodeListItem"] [data-type="NodeParagraph"],
.wh-document[data-wh-active] [data-type="NodeBlockquote"] [data-type="NodeParagraph"] {text-indent:0;text-align:start;}
.wh-document[data-wh-active][data-wh-special="wide"] > [data-type="NodeParagraph"]:has(img) {inline-size:100%;max-inline-size:100%;text-indent:0;}
.wh-document[data-wh-active] :is([data-type="NodeCodeBlock"],[data-type="NodeTable"],[data-type="NodeAttributeView"],[data-type="NodeWidget"],[data-type="NodeIFrame"],[data-type="NodeVideo"],[data-type="NodeAudio"],[data-type="NodeMathBlock"],[data-type="NodeMindmap"],[data-type="NodeTabs"]) {text-indent:0;letter-spacing:normal;}
.wh-document[data-wh-active][data-wh-special="text"] > :is([data-type="NodeCodeBlock"],[data-type="NodeTable"],[data-type="NodeAttributeView"],[data-type="NodeMathBlock"],[data-type="NodeWidget"],[data-type="NodeIFrame"]) {max-inline-size:min(100%,var(--wh-width));margin-inline:auto;}
.protyle .protyle-wysiwyg .protyle-title__input[data-wh-title][contenteditable] {font-family:var(--wh-latin),var(--wh-title-font),"Songti SC","SimSun",serif;font-size:var(--wh-title-size);font-weight:var(--wh-title-weight);color:var(--wh-title-color);line-height:1.45;text-align:var(--wh-title-align);text-indent:var(--wh-title-indent,0);margin-block:var(--wh-title-before) var(--wh-title-after);}
${HEADINGS.filter(k => k !== 'title').map(k => `.wh-document[data-wh-active] [data-type="NodeHeading"][data-subtype="${k}"]:not(:is(${excluded}) *) {font-family:var(--wh-latin),var(--wh-${k}-font),"Songti SC","SimSun",serif;font-size:var(--wh-${k}-size);font-weight:var(--wh-${k}-weight);color:var(--wh-${k}-color);margin-block:var(--wh-${k}-before) var(--wh-${k}-after);line-height:1.55;text-indent:0;letter-spacing:normal;}`).join('\n')}
${HEADINGS.filter(k=>k!=='title').map(k=>`.wh-document[data-wh-active][data-wh-${k}-align] [data-type="NodeHeading"][data-subtype="${k}"]:not(:is(${excluded}) *) {inline-size:min(100%,var(--wh-width));text-align:var(--wh-${k}-align);text-indent:var(--wh-${k}-indent);}`).join('\n')}
`;
const font = (value: string) => '"' + (FONTS.includes(value) ? value : 'Songti SC') + '"';
const safeColor = (c: string, element: HTMLElement) => { if (c === 'auto')
    return 'var(--b3-theme-on-background)'; const rgb = c.slice(1).match(/../g)!.map(x => parseInt(x, 16) / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4), l = .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2]; const dark = element.ownerDocument.documentElement.dataset.themeMode === 'dark' || element.ownerDocument.documentElement.dataset.themeMode === '1'; return dark ? (l + .05) / .069 >= 4.5 ? c : 'var(--b3-theme-on-background)' : 1.05 / (l + .05) >= 4.5 ? c : 'var(--b3-theme-on-background)'; };
interface Saved {
    attributes: Map<string, string | null>;
    variables: Map<string, [
        string,
        string
    ]>;
    hadClass: boolean;
}
export class TypographyEngine {
    private applied = new Map<HTMLElement,{body:HTMLElement;title?:HTMLElement;key:string;width:number}>();
    private saved = new Map<HTMLElement, Saved>();
    private sheet: HTMLStyleElement;
    private frames = new Set<number>();
    private pending = new Map<HTMLElement, {
        stop: (navigation?:boolean) => void;
        watch: () => void;
        layout: (action:()=>void) => void;
    }>();
    constructor(private doc: Document = document) { this.sheet = doc.createElement('style'); this.sheet.dataset.wenheng = 'engine'; this.sheet.textContent = ENGINE_CSS; doc.head.append(this.sheet); }
    private remember(el: HTMLElement) { let s = this.saved.get(el); if (!s) {
        s = { attributes: new Map(), variables: new Map(), hadClass: el.classList.contains('wh-document') };
        this.saved.set(el, s);
    } return s; }
    private attr(el: HTMLElement, key: string, val: string) { const s = this.remember(el); if (!s.attributes.has(key))
        s.attributes.set(key, el.getAttribute(key)); el.setAttribute(key, val); }
    private variable(el: HTMLElement, key: string, val: string) { const s = this.remember(el); if (!s.variables.has(key))
        s.variables.set(key, [el.style.getPropertyValue(key), el.style.getPropertyPriority(key)]); el.style.setProperty(key, val); }
    private clearElement(el: HTMLElement) { const s = this.saved.get(el); if (!s)
        return; for (const [k, v] of s.attributes)
        v === null ? el.removeAttribute(k) : el.setAttribute(k, v); for (const [k, [v, priority]] of s.variables)
        v ? el.style.setProperty(k, v, priority) : el.style.removeProperty(k); if (!s.hadClass)
        el.classList.remove('wh-document'); this.saved.delete(el); }
    apply(surface: EditorSurface, value: TypographyStyle) {
        const p = validateStyle(value);
            const layout=headingLayout(p);
            const vars: Record<string, string> = { latin: p.latin === 'system-ui' ? '"Wenheng Latin System"' : '"' + p.latin + '"', cjk: font(p.cjk), size: p.size + 'px', weight: String(p.weight), leading: String(p.leading), spacing: p.spacing + 'px', paragraph: p.paragraph + 'em', indent: p.indent + 'em', align: p.align, width: (p.widthMode === 'chars' ? p.chars * (p.size + p.spacing) : p.pixels) + 'px', 'title-align': layout.align, 'title-indent':layout.indent+'em', 'body-color': p.mode === 'official' && !(this.doc.documentElement.dataset.themeMode === 'dark' || this.doc.documentElement.dataset.themeMode === '1') ? '#000000' : 'var(--b3-theme-on-background)' };
            for (const [key, h] of Object.entries(p.headings)) {
                vars[key + '-font'] = font(h.font);
                vars[key + '-size'] = h.size + 'px';
                vars[key + '-weight'] = String(h.weight);
                vars[key + '-color'] = safeColor(h.color, surface.body);
                vars[key + '-before'] = h.before + 'px';
                vars[key + '-after'] = h.after + 'px';
                if(key!=='title'){
                    vars[key+'-align']=layout.align;
                    vars[key+'-indent']=layout.indent+'em';
                }
            }
        const key=isNative(p)?'native':JSON.stringify([p.special,vars]);
        const previous=this.applied.get(surface.root);
        if(previous?.body===surface.body&&previous.title===surface.title&&previous.key===key){if(previous.width!==surface.scroll.clientWidth){previous.width=surface.scroll.clientWidth;this.announce(surface,isNative(p)?null:vars.width);}return;}
        const remember=()=>this.applied.set(surface.root,{body:surface.body,title:surface.title,key,width:surface.scroll.clientWidth});
        if(isNative(p)&&![surface.root,surface.body,surface.title].some(el=>el&&this.saved.has(el))){remember();this.announce(surface,null);return;}
        this.preserve(surface, () => {
            this.clearElement(surface.body);
            if (surface.title)
                this.clearElement(surface.title);
            this.clearElement(surface.root);
            if (isNative(p)) {
                remember();
                this.announce(surface, null);
                return;
            }
            this.remember(surface.body);
            surface.body.classList.add('wh-document');
            this.attr(surface.body, 'data-wh-active', surface.id);
            this.attr(surface.body, 'data-wh-special', p.special);
            for(const key of HEADINGS)if(key!=='title')this.attr(surface.body,'data-wh-'+key+'-align',layout.align);
            for (const [key, val] of Object.entries(vars)) {
                this.variable(surface.body, '--wh-' + key, val);
                if (surface.title)
                    this.variable(surface.title, '--wh-' + key, val);
            }
            if (surface.title)
                this.attr(surface.title, 'data-wh-title', surface.id);
            this.variable(surface.root, '--wenheng-body-width', vars.width);
            remember();
            this.announce(surface, vars.width);
        });
    }
    private announce(s: EditorSurface, width: string | null) { s.root.dispatchEvent(new CustomEvent('wenheng-layout', { bubbles: true, detail: { editorId: s.id, documentId: s.documentId, bodyWidth: width, availableWidth: s.scroll.clientWidth, native: width === null } })); }
    preserve(s: EditorSurface, action: () => void, hostLayout = false) {
        const pending = this.pending.get(s.root);
        if (pending) {
            if (hostLayout)pending.layout(action);else action();
            return;
        }
        const anchor = capture(s), win = this.doc.defaultView;
        if (!anchor || !win) {
            action();
            return;
        }
        let frame = 0, timer: number | undefined, observer: MutationObserver | undefined, events: AbortController | undefined, watching = false, stopped = false;
        const ownedMarkers=new Map<Element,string>();
        const stop = (navigation=false) => { if (stopped)
            return; stopped = true; win.cancelAnimationFrame(frame); this.frames.delete(frame); if (timer !== undefined)
            win.clearTimeout(timer); observer?.disconnect(); events?.abort(); this.pending.delete(s.root);
            // Only invalidate the native transient anchors created by our own dock operation.
            // Leave pre-existing anchors and newer native layout work untouched.
            if(navigation)for(const [node,value] of ownedMarkers)if(node.getAttribute('data-resize-top')===value)node.removeAttribute('data-resize-top');
        };
        const schedule = (final = false) => { if (stopped)
            return; win.cancelAnimationFrame(frame); this.frames.delete(frame); frame = win.requestAnimationFrame(() => { this.frames.delete(frame); frame = win.requestAnimationFrame(() => { this.frames.delete(frame); if (stopped)
            return; restore(s, anchor); if (final || !watching)
            stop(); }); this.frames.add(frame); }); this.frames.add(frame); };
        // SiYuan 3.8.12 restores its block anchor after the native dock/padding transition.
        // Observe only that short-lived completion signal, then restore the finer text anchor.
        const watch = () => { if (watching || stopped)
            return; watching = true; events = new AbortController(); for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
            s.scroll.addEventListener(type, ()=>stop(true), { capture: true, passive: true, signal: events.signal }); observer = new MutationObserver(records => { if (records.some(r => r.oldValue !== null && !(r.target as Element).hasAttribute('data-resize-top')) && ![...ownedMarkers].some(([node,value])=>node.getAttribute('data-resize-top')===value))
            schedule(true); }); observer.observe(s.body, { attributes: true, attributeOldValue: true, attributeFilter: ['data-resize-top'], subtree: true }); };
        const layout=(change:()=>void)=>{
            watch();const before=new Map([...s.body.querySelectorAll('[data-resize-top]')].map(el=>[el,el.getAttribute('data-resize-top')]));
            try{change();}finally{for(const el of s.body.querySelectorAll('[data-resize-top]')){const value=el.getAttribute('data-resize-top')!;if(before.get(el)!==value)ownedMarkers.set(el,value);}
                // A second dock action supersedes an already queued completion.
                // Keep ownership until its own native resize has finished or navigation cancels it.
                schedule();if(timer!==undefined)win.clearTimeout(timer);timer=win.setTimeout(stop,900);
            }
        };
        this.pending.set(s.root, { stop, watch,layout });
        try {
            if(hostLayout)layout(action);else action();
        }
        finally {
            schedule();
        }
    }
    cancelPending(root?:HTMLElement) { if(root)this.pending.get(root)?.stop(true);else for(const task of [...this.pending.values()])task.stop(true); }
    navigateTo(s:EditorSurface) {
        this.cancelPending(s.root);
        // An explicit jump makes the target's pre-navigation resize anchor stale,
        // including one recorded by the host while switching native sidebars.
        // Pure-native surfaces and anchors recorded after this event stay untouched.
        if(s.body.hasAttribute('data-wh-active'))for(const block of s.body.querySelectorAll('[data-resize-top]'))block.removeAttribute('data-resize-top');
    }
    clear(s: EditorSurface) { this.applied.delete(s.root);this.pending.get(s.root)?.stop(true); for (const el of [s.body, s.title, s.root])
        if (el)
            this.clearElement(el); }
    destroy() { this.applied.clear();for (const entry of this.pending.values())
        entry.stop(true); for (const [el] of this.saved)
        this.clearElement(el); for (const id of this.frames)
        this.doc.defaultView?.cancelAnimationFrame(id); this.frames.clear(); this.pending.clear(); this.sheet.remove(); }
}
interface Anchor {
    node: Text;
    offset: number;
    top: number;
    blockId: string | null;
    blockOffset: number;
}
function capture(s: EditorSurface): Anchor | null {
    if (!s.body.isConnected || s.scroll.clientHeight < 1)
        return null;
    const doc = s.body.ownerDocument, view = s.scroll.getBoundingClientRect(), body = s.body.getBoundingClientRect();
    const y = Math.max(view.top + 6, Math.min(view.top + 65, view.bottom - 8)), x = Math.max(view.left + 8, Math.min(Math.max(body.left + 12, view.left + 24), view.right - 12));
    const fn = (doc as Document & {
        caretRangeFromPoint?: (x: number, y: number) => Range | null;
    }).caretRangeFromPoint;
    const r = fn?.call(doc, x, y);
    if (!r || r.startContainer.nodeType !== 3 || !s.body.contains(r.startContainer))
        return null;
    const node = r.startContainer as Text;
    const range = doc.createRange();
    range.setStart(node, r.startOffset);
    range.setEnd(node, Math.min(node.length, r.startOffset + 1));
    const block = node.parentElement?.closest('[data-node-id]') as HTMLElement | null;
    let offset = 0;
    if (block) {
        const w = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = w.nextNode())) {
            if (n === node)
                break;
            offset += (n.textContent || '').length;
        }
    }
    return { node, offset: r.startOffset, top: range.getBoundingClientRect().top - view.top, blockId: block?.dataset.nodeId || null, blockOffset: offset + r.startOffset };
}
function restore(s: EditorSurface, a: Anchor) {
    if (!s.body.isConnected)
        return;
    let node: Text | null = a.node, offset = a.offset;
    if (!node.isConnected || !s.body.contains(node)) {
        node = null;
        if (a.blockId) {
            const block = s.body.querySelector(`[data-node-id="${CSS.escape(a.blockId)}"]`);
            if (block) {
                const w = s.body.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
                let remaining = a.blockOffset, n;
                while ((n = w.nextNode())) {
                    if (remaining <= (n.textContent || '').length) {
                        node = n as Text;
                        offset = remaining;
                        break;
                    }
                    remaining -= (n.textContent || '').length;
                }
            }
        }
    }
    if (!node)
        return;
    const r = s.body.ownerDocument.createRange();
    r.setStart(node, Math.min(offset, node.length));
    r.setEnd(node, Math.min(offset + 1, node.length));
    const top = r.getBoundingClientRect().top - s.scroll.getBoundingClientRect().top;
    s.scroll.scrollTo({ top: s.scroll.scrollTop + top - a.top, behavior: 'instant' });
}
