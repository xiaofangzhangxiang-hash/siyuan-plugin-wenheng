import {builtin, clone, HEADINGS} from './model.ts';
import type {TypographyStyle} from './types.ts';

/** Code-owned catalogue. Never injected into user presets or persisted separately. */
export interface Recommendation {
  id: string;
  name: string;
  description: string;
  group: '阅读' | '写作与资料';
  style: TypographyStyle;
}

function variant(base:'book'|'daily', name:string, changes:Partial<TypographyStyle>, sizes:number[], font?:string):TypographyStyle {
  const p={...builtin(base),...changes,name,custom:true,edited:false};
  HEADINGS.forEach((key,i)=>Object.assign(p.headings[key],{size:sizes[i],...(font?{font}:{}),weight:i<3?600:500,color:'auto',before:i?32:0,after:i?14:24}));
  p.pixels=p.size*p.chars;
  return p;
}
const CATALOGUE:readonly Recommendation[] = [
  {id:'book',name:'经典书籍',description:'窄版心、宋体、舒适行距，适合连续阅读电子书',group:'阅读',style:builtin('book')},
  {id:'book-relaxed',name:'宽松阅读',description:'更大的文字和更宽松的段落节奏',group:'阅读',style:variant('book','宽松阅读',{size:20,chars:30,leading:1.95,paragraph:.6},[34,29,26,23,22,21,20])},
  {id:'fangsong',name:'仿宋阅读',description:'仿宋字体与较宽版心，适合中文长文阅读',group:'阅读',style:variant('daily','仿宋阅读',{cjk:'FangSong_GB2312',size:16,chars:48,leading:1.65,paragraph:.75,indent:2,align:'left'},[30,25,22,20,18,16,16],'Heiti SC')},
  {id:'official',name:'公文写作',description:'仿宋正文与公文标题层级，适合日常公文起草',group:'写作与资料',style:builtin('official')},
  {id:'daily',name:'日常笔记',description:'简洁紧凑，适合知识管理和工作记录',group:'写作与资料',style:builtin('daily')},
  {id:'academic',name:'学术阅读',description:'中英文衬线字体，适合论文及研究资料',group:'写作与资料',style:builtin('academic')},
  {id:'wide',name:'宽版资料',description:'较宽版心，适合资料查阅和长篇工作文档',group:'写作与资料',style:variant('daily','宽版资料',{chars:64},[32,27,23,21,19,18,17])},
  {id:'large',name:'大字阅读',description:'较大字号、较短行长，适合偏好大字的用户',group:'阅读',style:variant('book','大字阅读',{size:24,chars:28,leading:1.8},[38,34,30,28,26,25,24])},
];

export const recommendations = ():Recommendation[] => clone(CATALOGUE) as Recommendation[];
export function recommendation(id:string):TypographyStyle {
  const item=CATALOGUE.find(x=>x.id===id);
  if(!item)throw Error('推荐版式不存在，请重新选择');
  return clone(item.style);
}
/** Personal presets retain their ownership even if their parameters match. */
export function matchingRecommendation(style:TypographyStyle):string|undefined {
  if(style.presetId)return;
  const ordered=(v:unknown):unknown=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,ordered(x)])):v;
  const signature=(s:TypographyStyle)=>{const {edited,...v}=clone(s);return JSON.stringify(ordered(v));};
  const key=signature(style);
  return CATALOGUE.find(x=>signature(x.style)===key)?.id;
}
