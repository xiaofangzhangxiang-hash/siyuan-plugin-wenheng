import { ptToPx, pxToPt, displayNumber, allowedChineseSizes, sizeSummary, type FontSizeUnit } from './font-size';
import type { TypographyBridge, TypographyUI, UISnapshot, TypographyStyle, HeadingKey, TreeTarget, TreeDocument } from './types';

const HEADINGS: readonly HeadingKey[] = ['title','h1','h2','h3','h4','h5','h6'];
const CJK: readonly [string,string][] = [['Songti SC','宋体 · Songti SC'],['FangSong_GB2312','仿宋 · FangSong_GB2312'],['STKaiti','楷体 · STKaiti'],['Heiti SC','黑体 · Heiti SC'],['PingFang SC','无衬线 · PingFang SC'],['LXGW WenKai','霞鹜文楷'],['Source Han Serif SC','思源宋体'],['FZXiaoBiaoSong-B05S','小标宋 · FZXiaoBiaoSong-B05S']];
const LATIN: readonly [string,string][] = [['Georgia','Georgia'],['Times New Roman','Times New Roman'],['system-ui','系统无衬线']];
const WEIGHTS = [300,400,500,600,700,800].map(n => [String(n),String(n)] as [string,string]);
const LIMITS: Record<string, readonly [number,number,number]> = {size:[12,40,.25],chars:[16,80,1],pixels:[240,1600,8],leading:[1.2,2.8,.025],paragraph:[0,3,.05],spacing:[-1,4,.1]};
const MAX_IMPORT_BYTES = 200 * 1024;
const copy = <T>(value:T):T => JSON.parse(JSON.stringify(value)) as T;
const targetOf = (s:UISnapshot|null):string => s ? JSON.stringify([s.editorId,s.documentId]) : '';
const native = (p:TypographyStyle):boolean => p.mode==='native' && !p.custom && !p.presetId && p.name==='原生';
const escapeHTML = (value:string):string => {const entities:Record<string,string>={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};return value.replace(/[&<>"']/g,c=>entities[c]);};
const optionHTML = (values:readonly (readonly [string,string])[]):string => values.map(([value,label])=>`<option value="${escapeHTML(value)}">${escapeHTML(label)}</option>`).join('');
let sequence = 0;

/** 仅创建界面。宿主负责桥接实现、真实样式与原生右侧容器。 */
export function createTypographyUI(bridge:TypographyBridge):TypographyUI {
  const uid=`wh-ui-${++sequence}`;
  const catalogue=copy(bridge.recommendations());
  const events=new AbortController();
  let destroyed=false, detailsOpen=false, begunTarget='', boundTarget='', generation=0;
  let busy=false, busyLabel='', localError='', quickAnchor:HTMLElement|null=null;
  let quickTarget='',modalRefresh:(()=>void)|null=null;
  let quickFrame=0, refreshing=false, refreshAgain=false, scopeReady=true, scopeSearch=0;
  const units:Record<string,FontSizeUnit>={};
  let applyScope:'document'|'global'|'tree'='document',overwrite=true,treeRoot:TreeTarget|null=null,rootLoading=false,rootError='',rootVersion=0;
  let panel:HTMLElement|null=null;
  let modalEvents:AbortController|null=null;
  let modal:HTMLDialogElement|null=null, modalTarget='', modalPreset:string|undefined, modalReturn:HTMLElement|null=null;
  let unsubscribe:()=>void = ()=>{};
  const urls=new Set<string>();
  const anchorAttributes=new Map<HTMLElement,Record<string,string|null>>();
  const quick=document.createElement('div');quick.className='wh-ui wh-ui-quick';quick.hidden=true;quick.id=`${uid}-quick`;quick.setAttribute('role','group');quick.setAttribute('aria-label','快速排版');
  quick.innerHTML=`<div class="wh-ui-row"><h2>选择排版</h2><button type="button" class="wh-ui-close" data-action="close-quick" aria-label="关闭快速菜单">×</button></div><div class="wh-ui-context" data-role="quick-context"></div><div class="wh-ui-muted" data-role="quick-style"></div><section class="wh-ui-native-region"><button type="button" class="wh-ui-native-quick" data-mode="native" aria-pressed="false"><span>思源原生</span></button></section><section class="wh-ui-recommendations" aria-label="推荐版式"><h3 class="wh-ui-group-title">推荐版式</h3><div data-role="recommendations"></div></section><section class="wh-ui-personal" data-role="personal"><h3 class="wh-ui-group-title">我的版式</h3><div class="wh-ui-presets" data-role="quick-presets" role="group" aria-label="我的版式" hidden></div></section><p class="wh-ui-error" data-role="quick-error" role="alert" hidden></p><div class="wh-ui-quick-footer"><button type="button" data-action="quick-apply" class="wh-ui-primary">应用到本文档</button><div class="wh-ui-quick-bottom"><button type="button" class="wh-ui-link" data-action="quick-cancel">取消预览</button><button type="button" class="wh-ui-link" data-action="details">详细设置 ›</button></div><button type="button" class="wh-ui-link wh-ui-quick-save" data-action="save-personal">另存为我的版式</button></div>`;

  document.body.appendChild(quick);
  const get = <T extends HTMLElement=HTMLElement>(root:ParentNode,selector:string):T => root.querySelector<T>(selector)!;
  const all = <T extends HTMLElement=HTMLElement>(root:ParentNode,selector:string):T[] => Array.from(root.querySelectorAll<T>(selector));
  const listen = (node:EventTarget,type:string,fn:EventListener):void => node.addEventListener(type,fn,{signal:events.signal});
  const snapshot = ():UISnapshot|null => { const value=bridge.snapshot(); return value?copy(value):null; };
  const safeFocus = (node:HTMLElement|null):void => { if(node?.isConnected)node.focus({preventScroll:true}); };
  const errorText = (error:unknown,fallback:string):string => error instanceof Error && error.message ? error.message : fallback;
  const setError = (text:string):void => {localError=text;renderError();};
  function renderError(s:UISnapshot|null=snapshot()):void {
    const text=localError||s?.storageError||'',q=get(quick,'[data-role="quick-error"]');q.textContent=text;q.hidden=!text;if(panel){const el=get(panel,'[data-role="error"]');el.textContent=text;el.hidden=!text;}
  }
  function identity(s:UISnapshot|null):string {return s?(s.documentTitle||'未命名文档'):'请先打开文档';}
  function assertTarget(expected=boundTarget,write=true):UISnapshot|null {
    if(destroyed)return null;const s=snapshot();
    if(!s||targetOf(s)!==expected){setError('当前文档已变化，请在当前编辑器重新操作。');refresh();return null;}
    if(write&&detailsOpen&&begunTarget!==expected){setError('未能开始预览，请关闭设置后重试。');return null;}
    if(write&&s.readonly){setError('当前编辑器不可修改排版。');return null;}
    return s;
  }
  function guarded(call:()=>void):boolean {try{call();return true;}catch(error){setError(errorText(error,'操作未完成，请重试。'));return false;}}
  function closeQuick(returnFocus=true):void {
    if(quick.hidden)return;quick.hidden=true;quickTarget='';cancelAnimationFrame(quickFrame);
    quickAnchor?.setAttribute('aria-expanded','false');if(returnFocus)safeFocus(quickAnchor);
  }
  function positionQuick():void {
    if(quick.hidden||!quickAnchor)return;
    if(!quickAnchor.isConnected){closeQuick(false);return;}
    const gap=8,w=Math.min(window.innerWidth,document.documentElement.clientWidth||window.innerWidth),h=window.innerHeight;
    quick.style.maxWidth=`${Math.max(0,w-2*gap)}px`;quick.style.maxHeight=`${Math.max(0,h-2*gap)}px`;quick.style.right='auto';
    const trigger=quickAnchor.getBoundingClientRect(),box=quick.getBoundingClientRect();
    const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(n,Math.max(min,max)));
    quick.style.left=`${clamp(trigger.right-box.width,gap,w-gap-box.width)}px`;
    const below=trigger.bottom+gap,above=trigger.top-gap-box.height;
    quick.style.top=`${clamp(below+box.height<=h-gap?below:above>=gap?above:below,gap,h-gap-box.height)}px`;
  }
  function presentedStyle(s:UISnapshot):string {
    const item=!s.style.presetId&&catalogue.find(x=>x.id===s.recommendationId||x.style.name===s.style.name&&x.style.mode===s.style.mode);
    return item?item.name:s.style.name;
  }
  function buildRecommendations():void {
    const container=get(quick,'[data-role="recommendations"]');
    const grid=document.createElement('div');grid.className='wh-ui-recommendation-grid';grid.setAttribute('role','group');grid.setAttribute('aria-label','八种推荐版式');
    for(const item of catalogue){
      const button=document.createElement('button');button.type='button';button.className='wh-ui-recommendation';button.dataset.recommendation=item.id;button.setAttribute('aria-pressed','false');button.setAttribute('aria-label',item.name+'，'+item.description);
      const name=document.createElement('span');name.className='wh-ui-recommendation-name';name.textContent=item.name;
      const purpose=document.createElement('span');purpose.className='wh-ui-recommendation-purpose';purpose.textContent=item.description;
      button.append(name,purpose);grid.appendChild(button);
    }
    container.appendChild(grid);
  }
  function refreshQuick(s:UISnapshot|null):void {
    quick.dataset.theme=s?.theme||'light';get(quick,'[data-role="quick-context"]').textContent=identity(s);get(quick,'[data-role="quick-style"]').textContent=s?presentedStyle(s)+(s.pending?' · 待应用':''):'';
    get<HTMLButtonElement>(quick,'[data-mode="native"]').disabled=!s||s.readonly||busy;get(quick,'[data-mode="native"]').setAttribute('aria-pressed',String(!!s&&native(s.style)));
    for(const b of all<HTMLButtonElement>(quick,'[data-recommendation]')){
      b.disabled=!s||s.readonly||busy;
      b.setAttribute('aria-pressed',String(!!s&&!s.style.presetId&&s.recommendationId===b.dataset.recommendation));
    }
    const list=get(quick,'[data-role="quick-presets"]');
    const signature=JSON.stringify(s?.presets.map(p=>[p.id,p.style.name])||[]);
    if(list.dataset.signature!==signature){const focused=document.activeElement instanceof HTMLElement?document.activeElement.dataset.preset:undefined;list.replaceChildren();for(const p of s?.presets||[]){const b=document.createElement('button');b.type='button';b.dataset.preset=p.id;b.textContent=p.style.name;list.appendChild(b);}list.dataset.signature=signature;if(focused)safeFocus(all(list,'button').find(b=>b.dataset.preset===focused)||get(quick,'[data-recommendation]'));}
    list.hidden=!s?.presets.length;get(quick,'[data-role="personal"]').hidden=!s?.presets.length;
    for(const b of all<HTMLButtonElement>(list,'button')){b.disabled=!s||s.readonly||busy;b.setAttribute('aria-pressed',String(s?.style.presetId===b.dataset.preset));}
    get<HTMLButtonElement>(quick,'[data-action="details"]').disabled=!s||busy;
    get<HTMLButtonElement>(quick,'[data-action="save-personal"]').disabled=!s||s.readonly||busy;
    const e=get(quick,'[data-role="quick-error"]');e.textContent=localError||s?.storageError||'';e.hidden=!e.textContent;
    get<HTMLButtonElement>(quick,'[data-action="close-quick"]').disabled=busy;
    for(const b of all<HTMLButtonElement>(quick,'[data-action="quick-apply"],[data-action="quick-cancel"]'))b.disabled=!s||s.readonly||busy;
    if(!quick.hidden){positionQuick();cancelAnimationFrame(quickFrame);quickFrame=requestAnimationFrame(positionQuick);}
  }
  buildRecommendations();
  function field(name:string,label:string,min:number,max:number,step:number,unit:string):string {
    return `<div class="wh-ui-field" data-field="${name}"><label for="${uid}-${name}">${label}${unit?' / '+unit:''}</label><div class="wh-ui-stepper"><button type="button" data-step="-1" data-for="${name}" aria-label="减小${label}">−</button><input id="${uid}-${name}" data-param="${name}" type="number" min="${min}" max="${max}" step="${step}" aria-describedby="${uid}-error-${name}"><button type="button" data-step="1" data-for="${name}" aria-label="增大${label}">+</button></div><span class="wh-ui-error" id="${uid}-error-${name}" data-field-error="${name}" hidden></span></div>`;
  }
  type SizeKey='body'|HeadingKey;
  const headingNames:Record<HeadingKey,string>={title:'主标题',h1:'一级',h2:'二级',h3:'三级',h4:'四级',h5:'五级',h6:'六级'};
  const sizeIdentity=(key:SizeKey)=>key==='body'?'body':'heading';
  const unitFor=(key:SizeKey,s:UISnapshot):FontSizeUnit=>units[sizeIdentity(key)]||(s.style.mode==='official'?'cn':'px');
  function sizeField(key:SizeKey,label:string,max:number):string {
    const id=`${uid}-size-${key}`,row=key!=='body';
    return `<div class="wh-ui-field ${row?'wh-ui-row-size':'wh-ui-wide'}" data-size-field="${key}">${row?'':`<div class="wh-ui-size-label"><label for="${id}">${label}</label><select data-size-unit="body" aria-label="正文字号单位"><option value="px">px</option><option value="pt">pt</option><option value="cn">中文字号</option></select></div>`}<div class="wh-ui-stepper"><button type="button" data-size-step="-1" data-size-key="${key}" aria-label="减小${label}">−</button><input id="${id}" type="number" min="12" max="${max}" step=".25" data-size-input="${key}" aria-label="${label}" aria-describedby="${id}-error"><select data-size-named="${key}" aria-label="${label}中文字号" hidden><option value="">自定义</option>${allowedChineseSizes(max).map(([name,pt])=>`<option value="${pt}">${name}</option>`).join('')}</select><button type="button" data-size-step="1" data-size-key="${key}" aria-label="增大${label}">+</button></div><span class="wh-ui-error" id="${id}-error" data-size-error="${key}" hidden></span></div>`;
  }
  const currentSize=(s:UISnapshot,key:SizeKey)=>key==='body'?s.style.size:s.style.headings[key].size;
  function renderSize(s:UISnapshot,key:SizeKey,force:boolean):void {
    if(!panel)return;const px=currentSize(s,key),max=key==='body'?40:56,unit=unitFor(key,s);
    const input=get<HTMLInputElement>(panel,`[data-size-input="${key}"]`),named=get<HTMLSelectElement>(panel,`[data-size-named="${key}"]`);
    syncValue(get<HTMLSelectElement>(panel,`[data-size-unit="${sizeIdentity(key)}"]`),unit,force);input.hidden=unit==='cn';named.hidden=unit!=='cn';
    input.min=String(unit==='pt'?9:12);input.max=String(unit==='pt'?pxToPt(max):max);
    if(force||document.activeElement!==input){input.value=displayNumber(unit==='pt'?pxToPt(px):px);input.dataset.rendered=input.value;delete input.dataset.submitted;}
    const match=allowedChineseSizes(max).find(([,pt])=>Math.abs(ptToPx(pt)-px)<1e-9);named.options[0].textContent=match?'自定义':`自定义 ${displayNumber(px)}px`;syncValue(named,match?String(match[1]):'',force);
    for(const b of all<HTMLButtonElement>(panel,`[data-size-key="${key}"]`))b.disabled=s.readonly||native(s.style)||busy||(Number(b.dataset.sizeStep)<0?px<=12:px>=max);
  }
  function writeSize(key:SizeKey,px:number):void {if(panel){get(panel,`[data-size-error="${key}"]`).hidden=true;get(panel,`[data-size-input="${key}"]`).removeAttribute('aria-invalid');}updateStyle(p=>{if(key==='body')p.size=px;else p.headings[key].size=px;});}
  function inputSize(el:HTMLInputElement,final:boolean):void {
    const key=el.dataset.sizeInput as SizeKey,s=assertTarget();if(!s||native(s.style)||busy)return;
    if(el.value===el.dataset.rendered||el.value===el.dataset.submitted)return;
    const unit=unitFor(key,s),value=Number(el.value),px=unit==='pt'?ptToPx(value):value,max=key==='body'?40:56,error=get(panel!,`[data-size-error="${key}"]`);
    if(el.value.trim()&&Number.isFinite(px)&&px>=12&&px<=max){el.dataset.submitted=el.value;el.removeAttribute('aria-invalid');error.hidden=true;if(Math.abs(currentSize(s,key)-px)>1e-10)writeSize(key,px);return;}
    if(final){error.textContent=`字号须在 ${unit==='pt'?9:12} 至 ${unit==='pt'?pxToPt(max):max}${unit==='pt'?'pt':'px'} 之间。`;error.hidden=false;el.setAttribute('aria-invalid','true');renderSize(s,key,true);}
  }
  function stepSize(key:SizeKey,direction:number):void {
    const s=assertTarget();if(!s||native(s.style)||busy)return;const max=key==='body'?40:56,px=currentSize(s,key),unit=unitFor(key,s);let next:number;
    if(unit==='cn'){const values=allowedChineseSizes(max).map(([,pt])=>ptToPx(pt));next=direction>0?(values.find(v=>v>px+1e-9)??max):([...values].reverse().find(v=>v<px-1e-9)??12);}
    else next=unit==='pt'?ptToPx(pxToPt(px)+direction*.25):px+direction*.25;
    writeSize(key,Math.max(12,Math.min(max,next)));if(panel)renderSize(snapshot()!,key,true);
  }
  function commonValue(s:UISnapshot,key:'font'|'before'|'after'):string|number|undefined {
    const value=s.style.headings.title[key];return HEADINGS.every(k=>s.style.headings[k][key]===value)?value:undefined;
  }
  function headingMarkup():string {
    return `<fieldset class="wh-ui-fields" data-style-fields><legend class="wh-ui-sr">标题</legend><h3 class="wh-ui-subtitle">共同样式</h3><label class="wh-ui-field"><span>标题字体</span><select data-heading-common="font"><option value="">沿用版式（不同值）</option>${optionHTML(CJK)}</select><span class="wh-ui-font-status" data-role="heading-font-status" hidden></span></label><div class="wh-ui-grid wh-ui-common-spacing"><label class="wh-ui-field"><span>段前间距 / px</span><input data-heading-common="before" type="number" min="0" max="100" step="1" placeholder="不同值"></label><label class="wh-ui-field"><span>段后间距 / px</span><input data-heading-common="after" type="number" min="0" max="100" step="1" placeholder="不同值"></label></div><label class="wh-ui-field"><span>标题对齐</span><select data-heading-layout="align"><option value="left">靠左</option><option value="center">居中</option><option value="right">靠右</option></select></label><label class="wh-ui-check" data-role="layout-indent"><input type="checkbox" data-heading-layout="indent">首行缩进两字</label><div class="wh-ui-row wh-ui-matrix-title"><h3 class="wh-ui-subtitle">各级标题</h3><select data-size-unit="heading" aria-label="所有标题字号单位"><option value="px">px</option><option value="pt">pt</option><option value="cn">中文字号</option></select></div><div class="wh-ui-matrix"><div class="wh-ui-heading-row wh-ui-matrix-head"><span>层级</span><span>字号</span><span>字重</span><span>颜色</span></div>${HEADINGS.map(k=>`<div class="wh-ui-heading-row" data-heading-row="${k}"><span>${headingNames[k]}</span>${sizeField(k,headingNames[k]+'字号',56)}<select data-heading-weight="${k}" aria-label="${headingNames[k]}字重">${optionHTML(WEIGHTS)}</select><button type="button" data-heading-color="${k}" class="wh-ui-color-button" aria-label="${headingNames[k]}颜色"><span class="wh-ui-color-dot"></span><span data-color-label>主题</span></button></div>`).join('')}</div></fieldset>`;
  }
  function refreshScope(s:UISnapshot|null):void {
    if(!panel)return;syncValue(get<HTMLSelectElement>(panel,'[data-role="apply-scope"]'),applyScope,true);
    get(panel,'[data-role="tree-controls"]').hidden=applyScope!=='tree';get(panel,'[data-role="overwrite-row"]').hidden=applyScope==='document';
    get<HTMLInputElement>(panel,'[data-role="overwrite"]').checked=overwrite;
    get(panel,'[data-role="selected-root"]').textContent=rootLoading?'正在读取当前文档…':rootError||treeRoot?.title||'请选择根文档';
    get(panel,'[data-role="scope-impact"]').textContent=applyScope==='document'?'':applyScope==='tree'?`包含根文档及其子文档${overwrite?'，覆盖已有独立排版。':'，保留已有单独设置。'}`:overwrite?'覆盖所有文档和文档树的独立排版。':'保留已有文档和文档树的单独设置。';
    for(const field of all<HTMLFieldSetElement>(panel,'[data-scope-fields]'))field.disabled=!s||s.readonly||busy;
    get<HTMLSelectElement>(panel,'[data-role="preset-management"]').disabled=!s||s.readonly||busy;
    get(panel,'[data-role="personal-management"]').hidden=!s?.presets.some(p=>p.id===s.style.presetId);
    get(panel,'[data-action="apply"]').textContent=applyScope==='document'?'应用到本文档':applyScope==='global'?'应用到所有文档':'应用到文档树';
    get<HTMLButtonElement>(panel,'[data-action="apply"]').disabled=!s||s.readonly||busy||(applyScope==='tree'&&(!treeRoot||rootLoading));
  }
  async function defaultRoot():Promise<void> {
    const s=snapshot();if(!s)return;const target=targetOf(s),ticket=++rootVersion;rootLoading=true;rootError='';refresh();
    try{const found=await bridge.findDocuments('');if(destroyed||ticket!==rootVersion||targetOf(snapshot())!==target)return;treeRoot=copy(found.find(x=>x.id===s.documentId)||null);rootError=treeRoot?'':'未找到当前文档，请选择根文档。';}
    catch(error){if(destroyed||ticket!==rootVersion||targetOf(snapshot())!==target)return;rootError=errorText(error,'文档未能读取，请重新选择。');}
    if(!destroyed&&ticket===rootVersion){rootLoading=false;refresh();}
  }
  function makePanel():HTMLElement {
    const root=document.createElement('section');root.className='wh-ui wh-ui-details';root.setAttribute('aria-label','正文排版');root.tabIndex=-1;
    const section=(key:string,label:string,body:string)=>`<details class="wh-ui-section wh-ui-setting" data-section="${key}"><summary><span>${label}</span><span class="wh-ui-summary-value" data-summary="${key}"></span></summary><div class="wh-ui-setting-body">${body}</div></details>`;
    const fields=(label:string,body:string)=>`<fieldset class="wh-ui-fields" data-style-fields><legend class="wh-ui-sr">${label}</legend>${body}</fieldset>`;
    const fontField=(key:string,label:string,values:readonly (readonly [string,string])[],role:string,head=false)=>`<label class="wh-ui-field"><span>${label}</span><select ${head?'data-hparam':'data-param'}="${key}">${optionHTML(values)}</select><span class="wh-ui-font-status" data-role="${role}" hidden></span></label>`;
    root.innerHTML=`<header class="wh-ui-header"><div class="wh-ui-row"><h2>正文排版</h2><button type="button" data-action="cancel" class="wh-ui-close" aria-label="取消并关闭排版设置">×</button></div><div class="wh-ui-context" data-role="context"></div></header>
<div class="wh-ui-empty" data-role="empty" hidden>请先打开文档</div><div class="wh-ui-scroll" data-role="scroll">
<section class="wh-ui-section wh-ui-style"><label class="wh-ui-field"><span class="wh-ui-row">版式<span data-role="pending" class="wh-ui-muted"></span></span><select data-role="style-picker"></select></label><div class="wh-ui-native" data-role="native" hidden><button type="button" data-action="native-custom">基于原生创建自定义版式</button></div></section>
${section('cjk','中文',fields('中文',fontField('cjk','中文字体',CJK,'font-status')))}
${section('latin','西文',fields('西文',fontField('latin','西文字体',LATIN,'latin-font-status')))}
${section('body','正文通用',fields('正文通用',`<div class="wh-ui-grid">${sizeField('body','正文字号',40)}<label class="wh-ui-field"><span>字重</span><select data-param="weight">${optionHTML(WEIGHTS)}</select></label>${field('spacing','字符间距',-1,4,.1,'px')}</div>`))}
${section('paragraph','段落',fields('段落',`<h3 class="wh-ui-subtitle">版心</h3><div class="wh-ui-grid"><label class="wh-ui-field wh-ui-wide"><span>宽度依据</span><select data-param="widthMode"><option value="chars">目标汉字数</option><option value="pixels">固定像素</option></select></label>${field('chars','目标行长',16,80,1,'字')}${field('pixels','正文宽度',240,1600,8,'px')}</div><h3 class="wh-ui-subtitle">对齐与缩进</h3><div class="wh-ui-choice" role="group" aria-label="正文对齐"><button type="button" data-align="left">左对齐</button><button type="button" data-align="justify">两端对齐</button></div><label class="wh-ui-check"><input type="checkbox" data-param="indent">首行缩进两字</label><h3 class="wh-ui-subtitle">间距</h3><div class="wh-ui-grid">${field('leading','行距',1.2,2.8,.025,'倍')}${field('paragraph','段后间距',0,3,.05,'em')}</div>`))}
${section('heading','标题',headingMarkup())}
${section('special','表格、代码、图片',fields('特殊内容宽度',`<label class="wh-ui-field"><span>宽度策略</span><select data-param="special"><option value="wide">使用可用宽度</option><option value="text">遵循正文版心</option></select></label>`))}
${section('more','更多设置',`<div class="wh-ui-actions"><button type="button" data-action="reset">恢复所选版式</button><button type="button" data-action="inherit">跟随上级版式</button><button type="button" data-action="clear-tree">清除所选文档树的独立版式</button><button type="button" data-action="import">导入个人版式</button><button type="button" data-action="export">导出个人版式</button></div>`)}
<footer class="wh-ui-footer"><fieldset class="wh-ui-fields" data-scope-fields><legend class="wh-ui-sr">应用范围</legend><label class="wh-ui-field"><span>应用范围</span><select data-role="apply-scope"><option value="document">应用到本文档</option><option value="global">应用到所有文档</option><option value="tree">应用到文档树</option></select></label><div data-role="tree-controls" hidden><div class="wh-ui-tree-chosen" data-role="selected-root"></div><button type="button" data-action="choose-tree">选择文档树</button></div><label class="wh-ui-check" data-role="overwrite-row" hidden><input type="checkbox" data-role="overwrite" checked>覆盖范围内已有独立排版</label><p class="wh-ui-muted" data-role="scope-impact"></p></fieldset><div class="wh-ui-muted" data-role="busy" role="status" hidden></div><div class="wh-ui-error" data-role="error" role="alert" hidden></div><div class="wh-ui-muted" data-role="readonly" hidden>当前编辑器不可修改排版。</div><button type="button" class="wh-ui-primary" data-action="apply">应用</button><div class="wh-ui-actions"><button type="button" data-preset-action="create">另存为我的版式</button><label class="wh-ui-field" data-role="personal-management" hidden><span class="wh-ui-sr">管理我的版式</span><select data-role="preset-management"><option value="">管理我的版式</option><option value="update">保存修改</option><option value="rename">重命名</option><option value="copy">复制</option><option value="delete">删除</option></select></label></div><button type="button" class="wh-ui-link" data-action="cancel">取消</button></footer></div>`;
    const scroll=get(root,'[data-role="scroll"]'),style=get(root,'.wh-ui-style'),footer=get(root,'.wh-ui-footer');root.insertBefore(style,scroll);root.appendChild(footer);
    const scopeFields=get(footer,'[data-scope-fields]'),scopeSelector=get(scopeFields,':scope > .wh-ui-field'),scopeDetails=document.createElement('div');scopeDetails.className='wh-ui-scope-details';
    for(const child of Array.from(scopeFields.children))if(child!==scopeSelector&&child.tagName!=='LEGEND')scopeDetails.appendChild(child);scopeFields.appendChild(scopeDetails);
    const apply=get(footer,'[data-action="apply"]'),cancel=get(footer,'[data-action="cancel"]'),actions=document.createElement('div');actions.className='wh-ui-fixed-actions';footer.insertBefore(actions,apply);actions.append(apply,cancel);
    listen(root,'input',onInput);listen(root,'change',onChange);listen(root,'click',onPanelClick);
    listen(root,'focusout',()=>{queueMicrotask(()=>{if(!destroyed)refresh();});});
    listen(root,'keydown',(event)=>{const e=event as KeyboardEvent;if(e.key==='Escape'&&!modal){e.preventDefault();e.stopPropagation();endDetails('cancel');}});
    return root;
  }
  function syncValue(el:HTMLInputElement|HTMLSelectElement,value:string|boolean,force:boolean):void {
    if(!force&&document.activeElement===el)return;
    if(el instanceof HTMLInputElement&&el.type==='checkbox')el.checked=Boolean(value);
    else if(el.value!==String(value))el.value=String(value);
  }
  function selectValue(el:HTMLSelectElement,value:string,force:boolean):void {
    if(!Array.from(el.options).some(o=>o.value===value)){const o=document.createElement('option');o.value=value;o.textContent=value;el.appendChild(o);}
    syncValue(el,value,force);
  }
  function refreshPanel(s:UISnapshot|null,force:boolean):void {
    if(!panel)return;panel.dataset.theme=s?.theme||'light';panel.setAttribute('aria-busy',String(busy));panel.setAttribute('aria-label',`正文排版 / ${identity(s)}`);
    get(panel,'[data-role="context"]').textContent=identity(s);get(panel,'[data-role="pending"]').textContent=s?.pending?'待应用':'';
    get(panel,'[data-role="busy"]').textContent=busyLabel;get(panel,'[data-role="busy"]').hidden=!busy;
    get(panel,'[data-role="empty"]').hidden=!!s;get(panel,'[data-role="scroll"]').hidden=!s;get(panel,'.wh-ui-style').hidden=!s;get(panel,'.wh-ui-footer').hidden=!s;
    if(s){const p=s.style,isNative=native(p);renderSize(s,'body',force);for(const key of HEADINGS)renderSize(s,key,force);
      const weight=p.weight===400?'常规':p.weight===700?'粗体':String(p.weight),fontName=CJK.find(x=>x[0]===p.cjk)?.[1].split(' · ')[0]||p.cjk;
      const summaries:Record<string,string>={cjk:fontName,latin:p.latin,body:`${sizeSummary(p.size,unitFor('body',s),40)} · ${weight}`,paragraph:`${p.widthMode==='chars'?p.chars+'字':displayNumber(p.pixels)+'px'} · ${displayNumber(p.leading)}倍`,heading:({left:'靠左',center:'居中',right:'靠右'}[s.headingLayout.align]),special:p.special==='wide'?'使用可用宽度':'遵循正文版心',more:`${s.presets.length}个个人版式`};
      for(const [key,text]of Object.entries(summaries)){get(panel,`[data-summary="${key}"]`).textContent=isNative?'跟随思源':text;get(panel,`[data-section="${key}"] .wh-ui-setting-body`).hidden=isNative&&key!=='more';}
      get(panel,'[data-role="native"]').hidden=!isNative;
      for(const el of all<HTMLInputElement|HTMLSelectElement>(panel,'[data-param]')){const k=el.dataset.param as keyof TypographyStyle,value=p[k];if(k==='indent')syncValue(el,!!value,force);else if(el instanceof HTMLSelectElement)selectValue(el,String(value),force);else if(force||document.activeElement!==el){syncValue(el,typeof value==='number'?displayNumber(value):String(value),true);el.dataset.rendered=el.value;delete el.dataset.submitted;}}
      get(panel,'[data-field="chars"]').hidden=p.widthMode!=='chars';get(panel,'[data-field="pixels"]').hidden=p.widthMode!=='pixels';
      for(const key of ['font','before','after'] as const){const el=get<HTMLInputElement|HTMLSelectElement>(panel,`[data-heading-common="${key}"]`),value=commonValue(s,key);if(el instanceof HTMLSelectElement)selectValue(el,value===undefined?'':String(value),force);else if(force||document.activeElement!==el){el.value=value===undefined?'':displayNumber(Number(value));el.dataset.rendered=el.value;delete el.dataset.submitted;}}
      syncValue(get<HTMLSelectElement>(panel,'[data-heading-layout="align"]'),s.headingLayout.align,force);syncValue(get<HTMLInputElement>(panel,'[data-heading-layout="indent"]'),s.headingLayout.indent===2,force);get(panel,'[data-role="layout-indent"]').hidden=s.headingLayout.align!=='left';
      for(const key of HEADINGS){const h=p.headings[key];syncValue(get<HTMLSelectElement>(panel,`[data-heading-weight="${key}"]`),String(h.weight),force);const button=get<HTMLButtonElement>(panel,`[data-heading-color="${key}"]`);get(button,'[data-color-label]').textContent=h.color==='auto'?'主题':'自定义';get(button,'.wh-ui-color-dot').style.backgroundColor=/^#[\da-f]{6}$/i.test(h.color)?h.color:'var(--wh-ui-text)';button.disabled=s.readonly||isNative||busy;}
      for(const b of all<HTMLButtonElement>(panel,'[data-align]'))b.setAttribute('aria-pressed',String(b.dataset.align===p.align));
      for(const [role,fonts]of [['font-status',[p.cjk]],['latin-font-status',[p.latin]],['heading-font-status',HEADINGS.map(k=>p.headings[k].font)]] as const){const missing=[...new Set(fonts)].filter(font=>/未确认|未检测|不可用|未安装|缺失/.test(bridge.fontStatus(font)));const row=get(panel,`[data-role="${role}"]`);row.textContent=missing.length?`${missing.map(font=>CJK.find(x=>x[0]===font)?.[1].split(' · ')[0]||font).join('、')}：未确认可用，${role==='latin-font-status'?'使用中文字体回退':'使用系统宋体回退'}。`:'';row.hidden=!missing.length||isNative;}
      const select=get<HTMLSelectElement>(panel,'[data-role="style-picker"]'),signature=JSON.stringify(s.presets.map(x=>[x.id,x.style.name]));
      if(select.dataset.signature!==signature){select.replaceChildren();const original=document.createElement('optgroup');original.label='思源原生';original.appendChild(new Option('思源原生','native'));const built=document.createElement('optgroup');built.label='推荐版式';for(const x of catalogue)built.appendChild(new Option(x.name,'recommendation:'+x.id));const mine=document.createElement('optgroup');mine.label='我的版式';for(const x of s.presets)mine.appendChild(new Option(x.style.name,'preset:'+x.id));select.append(original,built,mine);select.dataset.signature=signature;}
      const reference=s.recommendationId||(!p.presetId?catalogue.find(x=>x.style.name===p.name&&x.style.mode===p.mode)?.id:undefined),selected=p.presetId?'preset:'+p.presetId:reference?'recommendation:'+reference:isNative?'native':'';
      let customOption=select.querySelector<HTMLOptionElement>('[data-current-style]');
      if(!selected||!Array.from(select.options).some(o=>o.value===selected)){if(!customOption){customOption=new Option(p.name,'');customOption.setAttribute('data-current-style','');customOption.disabled=true;select.appendChild(customOption);}customOption.hidden=false;customOption.textContent=p.name+(s.presetEdited?' · 已调整':'');syncValue(select,'',force);}else{if(customOption)customOption.hidden=true;for(const o of Array.from(select.options)){if(o.hasAttribute('data-current-style'))continue;const label=o.value==='native'?'思源原生':o.value.startsWith('recommendation:')?catalogue.find(x=>'recommendation:'+x.id===o.value)?.name:s.presets.find(x=>'preset:'+x.id===o.value)?.style.name;o.textContent=(label||p.name)+(o.value===selected&&s.presetEdited?' · 已调整':'');}syncValue(select,selected,force);}
    }
    for(const fs of all<HTMLFieldSetElement>(panel,'[data-style-fields]'))fs.disabled=!s||s.readonly||native(s.style)||busy;
    for(const b of all<HTMLButtonElement>(panel,'button')){const action=b.dataset.action,preset=b.dataset.presetAction;if(action==='cancel'){b.disabled=busy;continue;}if(action||preset)b.disabled=!s||s.readonly||busy;}
    get<HTMLSelectElement>(panel,'[data-role="style-picker"]').disabled=!s||s.readonly||busy;
    for(const b of all<HTMLButtonElement>(panel,'[data-step]')){const input=get<HTMLInputElement>(panel,`[data-param="${b.dataset.for}"]`);b.disabled=!s||s.readonly||native(s.style)||busy||(Number(b.dataset.step)<0?Number(input.value)<=Number(input.min):Number(input.value)>=Number(input.max));}
    get<HTMLButtonElement>(panel,'[data-action="reset"]').disabled=!s||s.readonly||busy||!s.canRestore||native(s.style);
    get<HTMLButtonElement>(panel,'[data-action="inherit"]').hidden=!s?.hasDocumentStyle;
    get<HTMLButtonElement>(panel,'[data-action="clear-tree"]').hidden=!(applyScope==='tree'&&treeRoot&&s?.treeStyleIds?.includes(treeRoot.id));
    refreshScope(s);get(panel,'[data-role="readonly"]').hidden=!s?.readonly;renderError(s);
  }
  function refresh():void {
    if(destroyed)return;if(refreshing){refreshAgain=true;return;}refreshing=true;
    try{
      let s=snapshot();const key=targetOf(s),changed=key!==boundTarget;
      if(changed){if(quickTarget&&quickTarget!==key)closeQuick(false);rootVersion++;applyScope='document';overwrite=true;treeRoot=null;rootLoading=false;rootError='';generation++;busy=false;localError='';boundTarget=key;const hadModal=!!modal;if(modal)closeModal(false);if(panel){all(panel,'[data-field-error],[data-size-error]').forEach(e=>{e.hidden=true;e.textContent='';});all(panel,'[aria-invalid]').forEach(e=>e.removeAttribute('aria-invalid'));const focused=document.activeElement;if(hadModal||(focused instanceof HTMLElement&&panel.contains(focused))){if(focused instanceof HTMLElement)focused.blur();safeFocus(get(panel,'[data-action="cancel"]'));}}}
      if(detailsOpen&&s&&begunTarget!==key){begunTarget=key;try{bridge.begin();}catch(error){begunTarget='';localError=errorText(error,'未能开始预览，请关闭设置后重试。');}s=snapshot();}
      if(!s)begunTarget='';refreshQuick(s);refreshPanel(s,changed);
      if(modal){modal.dataset.theme=s?.theme||'light';get(modal,'[data-role="modal-busy"]').textContent=busyLabel;get(modal,'[data-role="modal-busy"]').hidden=!busy;for(const el of all<HTMLInputElement|HTMLTextAreaElement|HTMLButtonElement>(modal,'input,textarea,button'))el.disabled=busy||(!el.hasAttribute('data-modal-cancel')&&!!s?.readonly);get<HTMLButtonElement>(modal,'[data-modal-submit]').disabled=busy||!!s?.readonly||!scopeReady;modalRefresh?.();}
    }finally{refreshing=false;if(refreshAgain){refreshAgain=false;queueMicrotask(refresh);}}
  }
  function updateStyle(mutate:(p:TypographyStyle)=>void):void {
    if(busy)return;const s=assertTarget();if(!s||native(s.style))return;
    const p=copy(s.style);mutate(p);p.edited=true;localError='';guarded(()=>bridge.preview(p));refresh();
  }
  function readNumber(el:HTMLInputElement,final:boolean):number|null {
    const n=Number(el.value),min=Number(el.min),max=Number(el.max),key=el.dataset.param||'';
    const valid=el.value.trim()!==''&&Number.isFinite(n)&&n>=min&&n<=max;
    const fieldError=panel?.querySelector<HTMLElement>(`[data-field-error="${key}"]`);
    if(valid){el.removeAttribute('aria-invalid');if(fieldError)fieldError.hidden=true;return n;}
    if(final){const text=`请输入 ${min} 至 ${max} 范围内的数值。`;if(fieldError){fieldError.textContent=text;fieldError.hidden=false;}else setError(text);el.setAttribute('aria-invalid','true');const s=assertTarget(boundTarget,false);if(s){const val=s.style[el.dataset.param as 'size'];el.value=displayNumber(Number(val));}}
    return null;
  }
  function applyCommon(el:HTMLInputElement|HTMLSelectElement,final:boolean):void {
    const key=el.dataset.headingCommon as 'font'|'before'|'after';
    if(key==='font'){if(CJK.some(([font])=>font===el.value))updateStyle(p=>{for(const k of HEADINGS)p.headings[k].font=el.value;});return;}
    if(!(el instanceof HTMLInputElement)||el.value===el.dataset.rendered||el.value===el.dataset.submitted)return;
    const n=Number(el.value);if(el.value.trim()&&Number.isFinite(n)&&n>=0&&n<=100){el.dataset.submitted=el.value;el.removeAttribute('aria-invalid');updateStyle(p=>{for(const k of HEADINGS)p.headings[k][key]=n;});}
    else if(final&&el.value.trim()){el.setAttribute('aria-invalid','true');setError('标题间距须在0至100px之间。');}
  }
  function applyControl(el:HTMLElement,final:boolean):void {
    if(!(el instanceof HTMLInputElement||el instanceof HTMLSelectElement)||el.matches(':disabled'))return;
    if(el.dataset.headingCommon){applyCommon(el,final);return;}
    if(el instanceof HTMLInputElement&&el.dataset.sizeInput){inputSize(el,final);return;}
    const key=el.dataset.param;if(!key)return;
    if(el instanceof HTMLInputElement&&el.type==='number'){if(el.value===el.dataset.rendered||el.value===el.dataset.submitted)return;const n=readNumber(el,final);if(n!==null){el.dataset.submitted=el.value;updateStyle(p=>{if(key==='size'||key==='chars'||key==='pixels'||key==='leading'||key==='paragraph'||key==='spacing')p[key]=n;});}return;}
    updateStyle(p=>{if(key==='indent'&&el instanceof HTMLInputElement)p.indent=el.checked?2:0;else if(key==='weight')p.weight=Number(el.value);else if(key==='cjk'||key==='latin')p[key]=el.value;else if(key==='widthMode'&&(el.value==='chars'||el.value==='pixels'))p.widthMode=el.value;else if(key==='special'&&(el.value==='wide'||el.value==='text'))p.special=el.value;});
  }
  function onInput(event:Event):void {const el=event.target;if(el instanceof HTMLInputElement&&!['checkbox','file'].includes(el.type))applyControl(el,false);}
  function onChange(event:Event):void {
    const el=event.target;if(!(el instanceof HTMLElement))return;
    if(el.dataset.sizeUnit){const value=(el as HTMLSelectElement).value;if(['px','pt','cn'].includes(value)){units[el.dataset.sizeUnit]=value as FontSizeUnit;const s=snapshot();if(s){for(const key of el.dataset.sizeUnit==='body'?['body' as const]:HEADINGS)renderSize(s,key,true);refreshPanel(s,false);}}return;}
    if(el.dataset.sizeNamed){const key=el.dataset.sizeNamed as SizeKey,value=(el as HTMLSelectElement).value,max=key==='body'?40:56;if(allowedChineseSizes(max).some(([,pt])=>String(pt)===value))writeSize(key,ptToPx(Number(value)));return;}
    if(el.dataset.headingWeight){const key=el.dataset.headingWeight as HeadingKey,value=Number((el as HTMLSelectElement).value);if(HEADINGS.includes(key)&&WEIGHTS.some(([v])=>v===String(value)))updateStyle(p=>{p.headings[key].weight=value;});return;}
    if(el.matches('[data-role="apply-scope"]')){const value=(el as HTMLSelectElement).value;if(!busy&&['document','global','tree'].includes(value)){applyScope=value as typeof applyScope;if(applyScope==='tree'&&!treeRoot&&!rootLoading)void defaultRoot();refresh();}return;}
    if(el.matches('[data-role="overwrite"]')){if(!busy)overwrite=(el as HTMLInputElement).checked;refresh();return;}
    if(el.matches('[data-role="preset-management"]')){const value=(el as HTMLSelectElement).value;(el as HTMLSelectElement).value='';if(value)handlePreset(value);return;}
    if(el.matches('[data-role="style-picker"]')){chooseStyle((el as HTMLSelectElement).value);return;}
    if(el.dataset.headingLayout){const key=el.dataset.headingLayout,value=el instanceof HTMLInputElement?(el.checked?'2':'0'):(el as HTMLSelectElement).value;const s=assertTarget();if(!s)return;const effective=copy(s.headingLayout);if(key==='align'&&['left','center','right'].includes(value)){effective.align=value as 'left'|'center'|'right';if(value!=='left')effective.indent=0;}else if(key==='indent'&&effective.align==='left'&&['0','2'].includes(value))effective.indent=Number(value) as 0|2;else return;updateStyle(p=>{p.headingLayout=effective;});return;}
    applyControl(el,true);
  }
  function closeOwnedDetails():void {detailsOpen=false;begunTarget='';if(panel)panel.hidden=true;bridge.closeDetails();safeFocus(quickAnchor);}
  function endDetails(action:'cancel'|'keep'):void {
    if(destroyed||busy)return;const s=snapshot();if(s&&targetOf(s)===boundTarget&&begunTarget===boundTarget){if(!guarded(()=>action==='cancel'?bridge.cancel():bridge.keep()))return;}
    closeOwnedDetails();
  }
  async function operation(label:string,call:()=>Promise<void>,close=false,after?:()=>void):Promise<void> {
    if(busy)return;const s=assertTarget();if(!s)return;const key=targetOf(s),ticket=++generation;busy=true;busyLabel=`${label}中…`;localError='';if(modal)get(modal,'[data-role="modal-error"]').textContent='';refresh();
    try{await call();}
    catch(error){if(destroyed||generation!==ticket||targetOf(snapshot())!==key)return;busy=false;const text=errorText(error,`${label}未完成，输入已保留，请重试。`);setError(text);if(modal)get(modal,'[data-role="modal-error"]').textContent=text;refresh();return;}
    if(destroyed||generation!==ticket||targetOf(snapshot())!==key)return;busy=false;
    // 写入兑现后，界面收尾失败不得被报告成保存失败或鼓励重复写入。
    try{if(after)after();if(close)closeOwnedDetails();bridge.notify(`${label}已完成`);refresh();}
    catch{localError=`${label}已完成，但界面未能更新。请重新打开设置核对。`;if(panel)renderError();bridge.notify(localError);}
  }
  function closeModal(returnFocus=true):void {modalRefresh=null;scopeSearch++;scopeReady=true;if(!modal)return;modalEvents?.abort();modalEvents=null;const node=modal;modal=null;modalTarget='';modalPreset=undefined;if(node.open)node.close();node.remove();if(returnFocus)safeFocus(modalReturn?.isConnected?modalReturn:panel?get(panel,'[data-action="cancel"]'):quickAnchor);modalReturn=null;
    // Native narrow-window docks collapse on a click in a body-level dialog.
    // Reveal the same panel after the host has handled that click; retain its draft and scope.
    if(returnFocus&&detailsOpen&&panel){const target=boundTarget;requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(destroyed||modal||!detailsOpen||boundTarget!==target||!panel?.isConnected)return;
      const box=panel.getBoundingClientRect();if(box.right>window.innerWidth+1||box.left<0||box.bottom<0||box.top>window.innerHeight)guarded(()=>bridge.openDetails());
    }));}
  }
  function openModal(title:string,body:string,label:string,submit:()=>void,danger=false):void {
    closeModal(false);scopeReady=true;modalTarget=boundTarget;modalPreset=snapshot()?.style.presetId;modalReturn=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const d=document.createElement('dialog');modal=d;d.className='wh-ui wh-ui-dialog';d.dataset.theme=snapshot()?.theme||'light';d.setAttribute('aria-labelledby',`${uid}-dialog-title`);
    d.innerHTML=`<h2 id="${uid}-dialog-title">${escapeHTML(title)}</h2>${body}<div class="wh-ui-muted" data-role="modal-busy" role="status" hidden></div><div class="wh-ui-error" data-role="modal-error" role="alert"></div><div class="wh-ui-dialog-actions"><button type="button" data-modal-cancel>取消</button><button type="button" data-modal-submit class="${danger?'wh-ui-danger':'wh-ui-primary'}">${escapeHTML(label)}</button></div>`;
    document.body.appendChild(d);modalEvents=new AbortController();const on=(node:EventTarget,type:string,fn:EventListener)=>node.addEventListener(type,fn,{signal:modalEvents!.signal});on(d,'cancel',e=>{e.preventDefault();if(!busy)closeModal();});on(d,'keydown',event=>{const e=event as KeyboardEvent;if(e.key==='Escape'){e.stopPropagation();e.preventDefault();if(!busy)closeModal();}if(e.key==='Enter'&&e.target instanceof HTMLInputElement&&e.target.type==='text'){e.preventDefault();get<HTMLButtonElement>(d,'[data-modal-submit]').click();}});
    on(get(d,'[data-modal-cancel]'),'click',()=>{if(!busy)closeModal();});on(get(d,'[data-modal-submit]'),'click',()=>{if(busy||!scopeReady)return;if(!assertTarget(modalTarget)||snapshot()?.style.presetId!==modalPreset){closeModal();setError('当前版式已变化，请重新操作。');return;}submit();});
    d.showModal();safeFocus(d.querySelector<HTMLElement>('input,textarea,button'));
  }
  function treePicker():void {
    const s=assertTarget();if(!s||busy)return;let selected:TreeTarget|null=copy(treeRoot);
    openModal('选择文档树',`<label class="wh-ui-field"><span>搜索文档</span><input type="search" data-tree-query></label><div class="wh-ui-tree-chosen" data-tree-chosen></div><div data-tree-search-status role="status"></div><div class="wh-ui-tree-results" data-tree-search-results hidden></div><div class="wh-ui-tree-browser" data-tree-browser></div>`,'选择',()=>{
      if(!selected)return;rootVersion++;rootLoading=false;rootError='';treeRoot=copy(selected);closeModal();refresh();
    });
    const d=modal!,target=modalTarget,signal=modalEvents!.signal;
    const query=get<HTMLInputElement>(d,'[data-tree-query]'),chosen=get(d,'[data-tree-chosen]'),browser=get(d,'[data-tree-browser]'),results=get(d,'[data-tree-search-results]'),status=get(d,'[data-tree-search-status]');
    let searchVersion=0,timer:ReturnType<typeof setTimeout>|undefined;
    signal.addEventListener('abort',()=>{searchVersion++;clearTimeout(timer);},{once:true});
    const valid=()=>!destroyed&&modal===d&&!signal.aborted&&targetOf(snapshot())===target;
    const paint=()=>{if(!valid())return;for(const b of all(d,'[data-tree-target]')){const active=b.dataset.treeTarget===selected?.id;b.setAttribute('aria-pressed',String(active));b.closest<HTMLElement>('.wh-ui-tree-row')?.setAttribute('data-selected',String(active));}chosen.textContent=selected?`${selected.title} · 包含根文档及其子文档`: '请选择根文档';scopeReady=!!selected;refresh();};
    const select=(item:TreeTarget)=>{if(!valid()||busy)return;selected=copy(item);paint();};
    const button=(label:string,action:()=>void):HTMLButtonElement=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',action,{signal});return b;};
    function selectable(item:TreeTarget,label:string):HTMLButtonElement {
      const b=button(label,()=>select(item));b.dataset.treeTarget=item.id;b.className='wh-ui-tree-name';b.setAttribute('aria-pressed',String(item.id===selected?.id));b.setAttribute('aria-label',`选择 ${item.title}`);return b;
    }
    function branch(label:string,parent:HTMLElement,notebook:string,path:string,rootItem?:TreeDocument):void {
      const node=document.createElement('div');node.className='wh-ui-tree-node';const row=document.createElement('div');row.className='wh-ui-tree-row';const children=document.createElement('div');children.className='wh-ui-tree-children';children.hidden=true;
      const toggle=button('▸',()=>{children.hidden=!children.hidden;toggle.textContent=children.hidden?'▸':'▾';toggle.setAttribute('aria-expanded',String(!children.hidden));if(!children.hidden&&!loaded&&!loading)void load();});toggle.className='wh-ui-tree-toggle';toggle.setAttribute('aria-label',`展开或收起 ${label}`);toggle.setAttribute('aria-expanded','false');row.appendChild(toggle);
      if(rootItem)row.appendChild(selectable(rootItem,label));else{const name=document.createElement('span');name.textContent=label;row.appendChild(name);}node.append(row,children);parent.appendChild(node);
      let loading=false,loaded=false,request=0;
      const load=async()=>{
        if(!valid()||loading)return;const ticket=++request;loading=true;children.replaceChildren();const info=document.createElement('div');info.setAttribute('role','status');info.textContent='正在读取…';children.appendChild(info);
        try{const found=await bridge.listDocuments(notebook,path);if(!valid()||ticket!==request)return;children.replaceChildren();for(const item of found){if(item.hasChildren)branch(item.label,children,notebook,item.path,item);else{const row=document.createElement('div');row.className='wh-ui-tree-row wh-ui-tree-leaf';row.setAttribute('data-selected',String(item.id===selected?.id));const spacer=document.createElement('span');spacer.className='wh-ui-tree-spacer';spacer.setAttribute('aria-hidden','true');row.append(spacer,selectable(item,item.label));children.appendChild(row);}}if(!found.length){info.textContent='没有子文档';children.appendChild(info);}loaded=true;paint();}
        catch(error){if(!valid()||ticket!==request)return;info.textContent=errorText(error,'子文档未能读取，请重试。');children.replaceChildren(info,button('重试',()=>{void load();}));}
        finally{loading=false;}
      };

    }
    const notebooks=async()=>{
      if(!valid())return;browser.replaceChildren();const info=document.createElement('div');info.setAttribute('role','status');info.textContent='正在读取笔记本…';browser.appendChild(info);
      try{const list=await bridge.listNotebooks();if(!valid())return;browser.replaceChildren();for(const book of list)branch(book.name,browser,book.id,'/');paint();if(!list.length){info.textContent='没有打开的笔记本';browser.appendChild(info);}}
      catch(error){if(!valid())return;info.textContent=errorText(error,'笔记本未能读取，请重试。');browser.replaceChildren(info,button('重试',()=>{void notebooks();}));}
    };
    const search=async(defaultOnly=false)=>{
      const ticket=++searchVersion,text=query.value.trim();status.replaceChildren();if(!defaultOnly){status.textContent='正在查找…';results.hidden=false;browser.hidden=true;results.replaceChildren();}
      try{const found=await bridge.findDocuments(text);if(!valid()||ticket!==searchVersion)return;
        if(defaultOnly){if(!selected)selected=copy(found.find(x=>x.id===s.documentId)||null);}
        else{results.replaceChildren();for(const item of found)results.appendChild(selectable(item,item.title));status.textContent=found.length?'':'未找到文档，请换个关键词。';}
        paint();
      }catch(error){if(!valid()||ticket!==searchVersion)return;status.textContent=errorText(error,'文档未能读取，请重试。');status.appendChild(button('重试',()=>{void search(defaultOnly);}));paint();}
    };
    query.addEventListener('input',()=>{clearTimeout(timer);searchVersion++;results.replaceChildren();status.replaceChildren();if(!query.value.trim()){results.hidden=true;browser.hidden=false;return;}results.hidden=false;browser.hidden=true;status.textContent='正在查找…';timer=setTimeout(()=>{void search();},200);},{signal});
    paint();void notebooks();if(!selected)void search(true);
  }
  function namedPreset(action:'create'|'copy'|'rename',personal=false):void {
    const s=assertTarget();if(!s)return;const initial=action==='rename'?s.style.name:action==='copy'?`${s.style.name} 副本`:`我的${presentedStyle(s)}`;
    openModal(personal||action==='create'?'另存为我的版式':action==='rename'?'重命名版式':action==='copy'?'复制版式':'创建自定义版式',`<label class="wh-ui-field"><span>版式名称 · 最多32字</span><input type="text" maxlength="32" data-role="preset-name" value="${escapeHTML(initial.slice(0,32))}"></label>`,'保存版式',()=>{const name=get<HTMLInputElement>(modal!,'[data-role="preset-name"]').value.trim();if(!name){get(modal!,'[data-role="modal-error"]').textContent='请填写版式名称。';return;}void operation('版式保存',()=>bridge.preset(action,name),false,()=>closeModal());});
  }
  function importDialog():void {
    openModal('导入版式配置',`<label class="wh-ui-field"><span>选择 JSON 文件 · 最多200 KB</span><input type="file" accept=".json,application/json" data-role="import-file"></label><label class="wh-ui-field"><span>或粘贴版式 JSON</span><textarea data-role="import-text" rows="8" spellcheck="false"></textarea></label><p class="wh-ui-muted">仅导入版式，不包含正文或字体。校验失败可修改后重试。</p>`,'导入',()=>{const text=get<HTMLTextAreaElement>(modal!,'[data-role="import-text"]').value;if(!text.trim()||new TextEncoder().encode(text).byteLength>MAX_IMPORT_BYTES){get(modal!,'[data-role="modal-error"]').textContent='请提供不超过200 KB的版式 JSON。';return;}void operation('导入版式',()=>bridge.importPresets(text),false,()=>closeModal());});
    const d=modal!,target=modalTarget;get(d,'[data-role="import-file"]').addEventListener('change',()=>{const file=get<HTMLInputElement>(d,'[data-role="import-file"]').files?.[0];if(!file)return;if(file.size>MAX_IMPORT_BYTES){get(d,'[data-role="modal-error"]').textContent='文件超过200 KB，请选择更小的配置文件。';return;}void file.text().then(text=>{if(!destroyed&&modal===d&&targetOf(snapshot())===target)get<HTMLTextAreaElement>(d,'[data-role="import-text"]').value=text;},()=>{if(modal===d)get(d,'[data-role="modal-error"]').textContent='文件未能读取，请重新选择或粘贴JSON。';});},{signal:modalEvents!.signal});
  }
  function exportConfig():void {
    if(!assertTarget())return;guarded(()=>{const text=bridge.exportPresets(),url=URL.createObjectURL(new Blob([text],{type:'application/json'}));urls.add(url);const a=document.createElement('a');a.href=url;a.download='wenheng-layouts.json';panel!.appendChild(a);a.click();a.remove();window.setTimeout(()=>{URL.revokeObjectURL(url);urls.delete(url);},0);});
  }
  function chooseStyle(value:string):void {
    const s=assertTarget();if(!s||busy)return;if(value!=='native'&&!catalogue.some(x=>'recommendation:'+x.id===value)&&!s.presets.some(x=>'preset:'+x.id===value))return;const target=targetOf(s);
    const choose=()=>{if(!assertTarget(target))return;const official=value==='recommendation:official';if(official){units.body='cn';units.heading='cn';}
      guarded(()=>{bridge.begin();begunTarget=target;if(value==='native')bridge.quick('native');else if(value.startsWith('recommendation:'))bridge.applyRecommendation(value.slice(15));else if(value.startsWith('preset:'))bridge.applyPreset(value.slice(7));});refresh();};
    if(s.pending&&s.presetEdited)openModal('切换版式？','<p>切换后将放弃尚未应用的参数调整。</p>','切换版式',()=>{closeModal();choose();});else choose();
  }
  function applySelected():void {
    if(!assertTarget()||busy||applyScope==='tree'&&(!treeRoot||rootLoading))return;
    const scope=applyScope,root=copy(treeRoot),replace=overwrite;
    if(scope==='document'){void operation('本文档排版应用',()=>bridge.save('document'));return;}
    const text=scope==='global'?replace?'覆盖所有文档和文档树的独立排版，个人版式保留。':'设置全局默认，保留已有文档和文档树的独立排版。':`应用到 ${root!.title} 及其子文档。${replace?'覆盖该范围已有独立排版。':'保留该范围已有独立排版。'}`;
    openModal('确认应用范围',`<p>${escapeHTML(text)}</p>`,'确认应用',()=>{void operation('排版应用',()=>scope==='global'?bridge.save('global',replace):bridge.saveTree(root!.id,replace),false,()=>closeModal());});
  }
  function clearAssociation(kind:'document'|'tree'):void {
    const s=assertTarget();if(!s||busy)return;const root=copy(treeRoot);
    if(kind==='document'&&!s.hasDocumentStyle||kind==='tree'&&(!root||!s.treeStyleIds?.includes(root.id)))return;
    openModal(kind==='document'?'跟随上级版式':'清除树根独立版式',`<p>${escapeHTML(kind==='document'?`仅移除 ${s.documentTitle||'本文档'} 的独立排版，随后跟随上级版式。`:`仅清除 ${root!.title} 的树根排版关联，后代独立设置及个人版式保留。`)}</p>`,'确认',()=>{void operation('排版关联清除',()=>kind==='document'?bridge.clearDocument():bridge.clearTree(root!.id),false,()=>closeModal());},true);
  }
  function colorDialog(key:HeadingKey):void {
    const s=assertTarget();if(!s||native(s.style)||busy)return;const h=s.style.headings[key];
    openModal(headingNames[key]+'颜色','<label class="wh-ui-check"><input type="checkbox" data-color-auto>跟随主题</label><label class="wh-ui-field"><span>自定义颜色</span><input type="color" data-color-value></label>','确认',()=>{
      const value=get<HTMLInputElement>(modal!,'[data-color-auto]').checked?'auto':get<HTMLInputElement>(modal!,'[data-color-value]').value;
      if(value!=='auto'&&!/^#[\da-f]{6}$/i.test(value)){get(modal!,'[data-role="modal-error"]').textContent='请选择有效的颜色。';return;}
      updateStyle(p=>{p.headings[key].color=value;});if(!localError)closeModal();
    });
    const d=modal!,auto=get<HTMLInputElement>(d,'[data-color-auto]'),color=get<HTMLInputElement>(d,'[data-color-value]');auto.checked=h.color==='auto';color.value=/^#[\da-f]{6}$/i.test(h.color)?h.color:(s.theme==='dark'?'#d6d9e0':'#30333b');
    modalRefresh=()=>{color.disabled=busy||!!snapshot()?.readonly||auto.checked;};auto.addEventListener('change',()=>modalRefresh?.(),{signal:modalEvents!.signal});modalRefresh();
  }
  function handlePreset(preset:string):void {if(busy||!assertTarget())return;const s=snapshot();if(['update','rename','delete'].includes(preset)&&!s?.presets.some(x=>x.id===s.style.presetId))return;if(['create','copy','rename'].includes(preset))namedPreset(preset as 'create'|'copy'|'rename');else if(preset==='update')void operation('版式保存',()=>bridge.preset('update'));else if(preset==='delete')openModal('删除自定义版式','<p>删除列表中的版式。已保存的文档与全局版式保留当前外观。</p>','删除版式',()=>{void operation('删除版式',()=>bridge.preset('delete'),false,()=>closeModal());},true);}
  function onPanelClick(event:Event):void {
    const node=(event.target as HTMLElement).closest<HTMLElement>('button');if(!node||!panel?.contains(node)||(node as HTMLButtonElement).disabled)return;
    if(node.dataset.sizeStep){stepSize(node.dataset.sizeKey as SizeKey,Number(node.dataset.sizeStep));return;}
    if(node.dataset.headingColor){colorDialog(node.dataset.headingColor as HeadingKey);return;}
    if(node.dataset.step){const input=get<HTMLInputElement>(panel,`[data-param="${node.dataset.for}"]`);const limits=LIMITS[node.dataset.for!];if(!limits)return;const value=Number(input.value);if(!Number.isFinite(value)||!input.value){applyControl(input,true);return;}input.value=String(Number(Math.max(limits[0],Math.min(limits[1],value+Number(node.dataset.step)*limits[2])).toFixed(3)));applyControl(input,true);return;}
    if(node.dataset.align){updateStyle(p=>{p.align=node.dataset.align==='left'?'left':'justify';});return;}
    const preset=node.dataset.presetAction;if(preset){handlePreset(preset);return;}
    switch(node.dataset.action){
      case 'cancel':endDetails('cancel');break;
      case 'apply':applySelected();break;
      case 'inherit':clearAssociation('document');break;
      case 'clear-tree':clearAssociation('tree');break;
      case 'choose-tree':treePicker();break;
      case 'native-custom':if(assertTarget()&&!busy)guarded(()=>bridge.nativeCustom());refresh();break;
      case 'reset':if(assertTarget()?.canRestore&&!busy)guarded(()=>bridge.resetMode());refresh();break;
      case 'import':importDialog();break;
      case 'export':exportConfig();break;
    }
  }
  listen(quick,'click',event=>{
    const button=(event.target as HTMLElement).closest<HTMLButtonElement>('button');if(!button||button.disabled||busy)return;const s=snapshot();if(!s||targetOf(s)!==quickTarget){closeQuick(false);return;}
    if(button.dataset.action==='close-quick'){closeQuick();return;}
    if(button.dataset.action==='quick-apply'){void operation('本文档排版应用',()=>bridge.save('document'),false,()=>closeQuick());return;}
    if(button.dataset.action==='quick-cancel'){if(guarded(()=>bridge.cancel())){begunTarget='';closeQuick();refresh();}return;}
    if(button.dataset.action==='save-personal'){closeQuick();namedPreset('create',true);return;}
    if(button.dataset.action==='details'){closeQuick(false);guarded(()=>bridge.openDetails());return;}
    if(s.readonly)return;chooseStyle(button.dataset.mode==='native'?'native':button.dataset.recommendation?'recommendation:'+button.dataset.recommendation:button.dataset.preset?'preset:'+button.dataset.preset:'');
  });
  listen(quick,'keydown',event=>{const e=event as KeyboardEvent;if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeQuick();}if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)){const buttons=all<HTMLButtonElement>(quick,'button:not(:disabled)'),index=buttons.indexOf(document.activeElement as HTMLButtonElement);if(buttons.length){e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?buttons.length-1:(index+(e.key==='ArrowLeft'||e.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length;safeFocus(buttons[next]);buttons[next].scrollIntoView({block:'nearest'});}}});
  listen(document,'pointerdown',event=>{if(!modal&&!quick.hidden&&!quick.contains(event.target as Node)&&!quickAnchor?.contains(event.target as Node))closeQuick(false);});
  // The host turns a dock into a floating panel in narrow windows. Reveal the
  // same open panel after that layout change, retaining its draft and scope.
  listen(window,'resize',()=>{positionQuick();if(detailsOpen&&panel&&!modal){const target=boundTarget;requestAnimationFrame(()=>requestAnimationFrame(()=>{if(destroyed||!detailsOpen||modal||boundTarget!==target||!panel?.isConnected)return;const box=panel.getBoundingClientRect();if(box.right>window.innerWidth+1||box.left<0||box.bottom<0||box.top>window.innerHeight)guarded(()=>bridge.openDetails());}));}});
  unsubscribe=bridge.subscribe(refresh);
  return {
    openQuick(anchor:HTMLElement):void {if(destroyed)return;if(!quick.hidden&&quickAnchor===anchor){closeQuick();return;}closeQuick(false);quickAnchor=anchor;if(!anchorAttributes.has(anchor))anchorAttributes.set(anchor,Object.fromEntries(['aria-haspopup','aria-controls','aria-expanded'].map(k=>[k,anchor.getAttribute(k)])));anchor.setAttribute('aria-haspopup','true');anchor.setAttribute('aria-controls',quick.id);anchor.setAttribute('aria-expanded','true');refresh();const s=snapshot();if(!s){anchor.setAttribute('aria-expanded','false');return;}const key=targetOf(s);if(!guarded(()=>bridge.begin())){anchor.setAttribute('aria-expanded','false');return;}if(targetOf(snapshot())!==key){anchor.setAttribute('aria-expanded','false');return;}begunTarget=key;quickTarget=key;quick.hidden=false;quick.scrollTop=0;refresh();positionQuick();quickFrame=requestAnimationFrame(positionQuick);safeFocus(quick.querySelector<HTMLButtonElement>('button:not(:disabled)'));},
    mountDetails(host:HTMLElement):void {if(destroyed)return;closeQuick(false);if(!panel)panel=makePanel();if(panel.parentElement!==host)host.appendChild(panel);if(!detailsOpen)begunTarget='';detailsOpen=true;panel.hidden=false;localError='';refresh();safeFocus(get(panel,'[data-action="cancel"]'));},
    destroy():void {if(destroyed)return;destroyed=true;rootVersion++;generation++;unsubscribe();events.abort();cancelAnimationFrame(quickFrame);closeQuick(false);closeModal(false);panel?.remove();quick.remove();for(const url of urls)URL.revokeObjectURL(url);urls.clear();for(const [anchor,attrs] of anchorAttributes)if(anchor.getAttribute('aria-controls')===quick.id)for(const [key,value] of Object.entries(attrs)){if(value===null)anchor.removeAttribute(key);else anchor.setAttribute(key,value);}anchorAttributes.clear();panel=null;}
  };
}
