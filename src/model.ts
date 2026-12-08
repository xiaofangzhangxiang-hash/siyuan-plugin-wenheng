import type { Config, Mode, TypographyStyle, HeadingKey, HeadingLayout } from './types.ts';
export const MODES: Record<Mode, string> = { native: '原生', book: '书籍', official: '公文', daily: '日常', academic: '学术' };
export const FONTS = ['Songti SC', 'FangSong_GB2312', 'STKaiti', 'Heiti SC', 'PingFang SC', 'LXGW WenKai', 'Source Han Serif SC', 'FZXiaoBiaoSong-B05S'];
export const LATIN = ['Georgia', 'Times New Roman', 'system-ui'];
export const HEADINGS: HeadingKey[] = ['title', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
export const isNative = (p: TypographyStyle) => p.mode === 'native' && !p.custom && !p.presetId && p.name === '原生';
export function headingLayout(p:TypographyStyle):HeadingLayout {
    const align=p.headingLayout?.align ?? p.headings.title.align ?? (p.mode==='official'?'center':'left');
    return {align,indent:align==='left'?(p.headingLayout?.indent??p.headings.title.indent??0):0};
}
export function builtin(mode: Mode): TypographyStyle {
    const p: TypographyStyle = { mode, name: MODES[mode], cjk: 'Songti SC', latin: 'Georgia', size: 18, weight: 400, widthMode: 'chars', chars: 34, pixels: 612, leading: 1.85, spacing: 0, paragraph: .5, indent: 2, align: 'justify', special: 'wide', edited: false, headings: {} as TypographyStyle['headings'] };
    if (mode === 'native')
        Object.assign(p, { cjk: 'PingFang SC', latin: 'system-ui', size: 16, chars: 48, pixels: 760, leading: 1.65, paragraph: .75, indent: 0, align: 'left' });
    if (mode === 'official')
        Object.assign(p, { cjk: 'FangSong_GB2312', latin: 'Times New Roman', size: 64 / 3, chars: 28, pixels: 597.333, leading: 1.875, paragraph: 0 });
    if (mode === 'daily')
        Object.assign(p, { cjk: 'PingFang SC', latin: 'system-ui', size: 16, chars: 46, pixels: 736, leading: 1.6, indent: 0, align: 'left' });
    if (mode === 'academic')
        Object.assign(p, { latin: 'Times New Roman', size: 17, chars: 40, pixels: 680, leading: 1.7, paragraph: .75 });
    const sizes = mode === 'native' ? [30, 25, 22, 20, 18, 16, 16] : mode === 'official' ? [88 / 3, 64 / 3, 64 / 3, 64 / 3, 64 / 3, 19, 18] : [32, 27, 23, 21, 19, 18, 17];
    HEADINGS.forEach((k, i) => p.headings[k] = { font: mode === 'official' ? ['FZXiaoBiaoSong-B05S', 'Heiti SC', 'STKaiti', 'FangSong_GB2312', 'FangSong_GB2312', 'Heiti SC', 'STKaiti'][i] : p.cjk, size: sizes[i], weight: mode === 'official' ? 400 : (i < 3 ? 600 : 500), color: 'auto', before: i ? 32 : 0, after: i ? 14 : 24 });
    return p;
}
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x) && Object.getPrototypeOf(x) !== null;
function keys(x: Record<string, unknown>, allowed: string[]) { if (Object.keys(x).some(k => !allowed.includes(k)))
    throw Error('配置包含不支持的字段'); }
function number(x: unknown, min: number, max: number) { if (typeof x !== 'number' || !Number.isFinite(x) || x < min || x > max)
    throw Error('版式数值超出范围'); }
function name(x: unknown) { if (typeof x !== 'string' || !x.trim() || x.length > 32 || /[\u0000-\u001f]/.test(x))
    throw Error('版式名称须为1—32字'); }
export function validateStyle(value: unknown): TypographyStyle {
    if (!object(value))
        throw Error('版式结构不正确');
    const p = value;
    keys(p, ['mode', 'name', 'cjk', 'latin', 'size', 'weight', 'widthMode', 'chars', 'pixels', 'leading', 'spacing', 'paragraph', 'indent', 'align', 'special', 'edited', 'headings', 'custom', 'presetId', 'headingLayout']);
    if(p.headingLayout!==undefined){
        if(!object(p.headingLayout))throw Error('标题设置不正确');
        keys(p.headingLayout,['align','indent']);
        if(!['left','center','right'].includes(p.headingLayout.align as string)||![0,2].includes(p.headingLayout.indent as number))throw Error('标题对齐或缩进不正确');
    }
    if (typeof p.mode !== 'string' || !Object.hasOwn(MODES, p.mode))
        throw Error('不支持的排版模式');
    name(p.name);
    if (!FONTS.includes(p.cjk as string) || !LATIN.includes(p.latin as string))
        throw Error('字体不在可选名单中');
    for (const [k, [lo, hi]] of Object.entries({ size: [12, 40], weight: [300, 800], chars: [16, 80], pixels: [240, 1600], leading: [1.2, 2.8], spacing: [-1, 4], paragraph: [0, 3], indent: [0, 4] }))
        number(p[k], lo, hi);
    if (!['chars', 'pixels'].includes(p.widthMode as string) || !['left', 'justify'].includes(p.align as string) || !['wide', 'text'].includes(p.special as string) || typeof p.edited !== 'boolean' || (p.custom !== undefined && typeof p.custom !== 'boolean'))
        throw Error('版式选项不正确');
    if (p.presetId !== undefined && (typeof p.presetId !== 'string' || !/^custom-[a-z0-9-]{1,80}$/.test(p.presetId)))
        throw Error('自定义版式标识不正确');
    if (!object(p.headings))
        throw Error('缺少标题设置');
    keys(p.headings, HEADINGS);
    for (const key of HEADINGS) {
        const h = p.headings[key];
        if (!object(h))
            throw Error('标题设置不完整');
        keys(h, ['font', 'size', 'weight', 'color', 'before', 'after', 'align', 'indent']);
        if (h.align !== undefined && h.align !== 'left' && h.align !== 'center')
            throw Error('标题对齐方式不正确');
        if (h.indent !== undefined && h.indent !== 0 && h.indent !== 2)
            throw Error('标题首行缩进只能为0或2字');
        if (!FONTS.includes(h.font as string))
            throw Error('标题字体不正确');
        number(h.size, 12, 56);
        number(h.weight, 300, 800);
        number(h.before, 0, 100);
        number(h.after, 0, 100);
        if (h.color !== 'auto' && (typeof h.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(h.color)))
            throw Error('标题颜色不正确');
    }
    const clean = clone(p) as unknown as TypographyStyle;
    if (clean.mode === 'native' && (clean.edited || clean.custom || clean.presetId || clean.name !== '原生')) {
        clean.custom = true;
        if (clean.name === '原生')
            clean.name = '原生自定义';
    }
    return clean;
}
export const emptyConfig = (): Config => ({ version: 1, global: null, docs: {}, presets: [] });
export function validateConfig(value: unknown): Config {
    if (!object(value))
        throw Error('配置结构不正确');
    keys(value, ['version', 'global', 'docs', 'presets','trees']);
    if (value.version !== 1)
        throw Error('配置版本不受支持，请保留原文件');
    if (!object(value.docs) || Object.keys(value.docs).length > 10000 || !Array.isArray(value.presets) || value.presets.length > 30)
        throw Error('配置容量或结构不正确');
    const result = emptyConfig();
    if(value.trees!==undefined){
        if(!object(value.trees)||Object.keys(value.trees).length>1000)throw Error('文档树设置不正确');
        result.trees={};
        for(const [id,style] of Object.entries(value.trees)){
            if(!/^\d{14}-[a-z0-9]{7}$/.test(id))throw Error('文档树标识不正确');
            result.trees[id]=validateStyle(style);
        }
    }
    result.global = value.global === null ? null : validateStyle(value.global);
    for (const [id, style] of Object.entries(value.docs)) {
        if (!/^\d{14}-[a-z0-9]{7}$/.test(id))
            throw Error('文档标识不正确');
        result.docs[id] = validateStyle(style);
    }
    for (const entry of value.presets) {
        if (!object(entry))
            throw Error('版式条目不正确');
        keys(entry, ['id', 'style']);
        if (typeof entry.id !== 'string' || !/^custom-[a-z0-9-]{1,80}$/.test(entry.id) || result.presets.some(x => x.id === entry.id))
            throw Error('版式标识重复或不正确');
        const style = validateStyle(entry.style);
        style.custom = true;
        style.presetId = entry.id;
        result.presets.push({ id: entry.id, style });
    }
    if (new Set(result.presets.map(x => x.style.name)).size !== result.presets.length)
        throw Error('存在重名版式');
    return result;
}
export function importPresets(text: string, current: Config): Config {
    if (new TextEncoder().encode(text).length > 200 * 1024)
        throw Error('配置文件超过200KB');
    const obj: unknown = JSON.parse(text);
    if (!object(obj))
        throw Error('导入结构不正确');
    keys(obj, ['version', 'presets']);
    if (obj.version !== 1 || !Array.isArray(obj.presets) || obj.presets.length > 30)
        throw Error('导入版本或数量不正确');
    const next = clone(current);
    for (const item of obj.presets) {
        if (!object(item))
            throw Error('导入条目不正确');
        keys(item, ['id', 'style']);
        const style = validateStyle(item.style);
        style.custom = true;
        const stable = (v: unknown): unknown => Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, stable(x)])) : v;
        const semantic = (s: TypographyStyle) => { const copy = clone(s); delete copy.presetId; return JSON.stringify(stable(copy)); };
        if (next.presets.some(x => semantic(x.style) === semantic(style)))
            continue;
        let hash = 2166136261;
        for (const c of semantic(style))
            hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
        const base = 'custom-import-' + (hash >>> 0).toString(36);
        if (next.presets.some(x => { if (x.id !== base && !x.id.startsWith(base + '-'))
            return false; const copy = clone(x.style); copy.name = style.name; return semantic(copy) === semantic(style); }))
            continue;
        let id = base, i = 1;
        while (next.presets.some(x => x.id === id))
            id = base + '-' + i++;
        const original = style.name;
        let suffix = 1;
        while (next.presets.some(x => x.style.name === style.name))
            style.name = original.slice(0, 23) + '·导入' + suffix++;
        style.presetId = id;
        next.presets.push({ id, style });
    }
    return validateConfig(next);
}
