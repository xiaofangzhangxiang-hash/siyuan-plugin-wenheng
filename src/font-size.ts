/** UI-only units; persisted values remain CSS px. */
export type FontSizeUnit = 'px'|'pt'|'cn';
export const CHINESE_SIZES = [
  ['小五',9],['五号',10.5],['小四',12],['四号',14],['小三',15],['三号',16],
  ['小二',18],['二号',22],['小一',24],['一号',26],['小初',36],['初号',42]
] as const;
export const ptToPx=(pt:number):number=>pt*4/3;
export const pxToPt=(px:number):number=>px*3/4;
export const displayNumber=(n:number):string=>String(Number(n.toFixed(2)));
export const allowedChineseSizes=(maxPx:number)=>CHINESE_SIZES.filter(([,pt])=>ptToPx(pt)>=12&&ptToPx(pt)<=maxPx);
export const chineseSizeName=(px:number,maxPx:number):string|undefined=>allowedChineseSizes(maxPx).find(([,pt])=>Math.abs(ptToPx(pt)-px)<1e-9)?.[0];
export const sizeSummary=(px:number,unit:FontSizeUnit,maxPx:number):string=>unit==='cn'?(chineseSizeName(px,maxPx)||`自定义 ${displayNumber(px)}px`):`${displayNumber(unit==='pt'?pxToPt(px):px)}${unit}`;
