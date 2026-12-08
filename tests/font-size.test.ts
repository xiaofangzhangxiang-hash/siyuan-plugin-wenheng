import {test} from 'node:test';import assert from 'node:assert/strict';
import {CHINESE_SIZES,ptToPx,pxToPt,allowedChineseSizes,chineseSizeName,displayNumber,sizeSummary} from '../src/font-size.ts';
test('Chinese size table and exact pt/px units retain rational official values',()=>{
 assert.deepEqual(CHINESE_SIZES.map(x=>x[1]),[9,10.5,12,14,15,16,18,22,24,26,36,42]);
 assert.equal(ptToPx(16),64/3);assert.equal(ptToPx(22),88/3);assert.equal(pxToPt(64/3),16);assert.equal(pxToPt(88/3),22);
 assert.equal(chineseSizeName(64/3,40),'三号');assert.equal(chineseSizeName(88/3,56),'二号');
 assert.equal(chineseSizeName(18,40),undefined);assert.equal(chineseSizeName(21.333,40),undefined);
 assert.deepEqual(allowedChineseSizes(40).map(x=>x[0]),['小五','五号','小四','四号','小三','三号','小二','二号','小一','一号']);
 assert.equal(allowedChineseSizes(56).at(-1)?.[0],'初号');
});
test('unit presentation is read-only and custom sizes never snap to a traditional label',()=>{
 for(const n of [18,64/3,88/3,17.123456789]){
  let raw=n;for(let i=0;i<100;i++){displayNumber(raw);sizeSummary(raw,'px',40);sizeSummary(raw,'pt',40);sizeSummary(raw,'cn',40)}assert.equal(raw,n);
 }
 assert.equal(sizeSummary(18,'cn',40),'自定义 18px');assert.equal(sizeSummary(64/3,'pt',40),'16pt');
});
