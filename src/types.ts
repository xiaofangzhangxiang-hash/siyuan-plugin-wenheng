import type {Recommendation} from "./recommendations.ts";
export type Mode = 'native' | 'book' | 'official' | 'daily' | 'academic';
export type HeadingKey = 'title'|'h1'|'h2'|'h3'|'h4'|'h5'|'h6';
export interface HeadingStyle {font:string;size:number;weight:number;color:string;before:number;after:number;align?:'left'|'center';indent?:0|2}
export interface HeadingLayout {align:'left'|'center'|'right';indent:0|2}
export interface TypographyStyle {mode:Mode;name:string;cjk:string;latin:string;size:number;weight:number;widthMode:'chars'|'pixels';chars:number;pixels:number;leading:number;spacing:number;paragraph:number;indent:number;align:'left'|'justify';special:'wide'|'text';edited:boolean;custom?:boolean;presetId?:string;headingLayout?:HeadingLayout;headings:Record<HeadingKey,HeadingStyle>}
export interface CustomPreset {id:string;style:TypographyStyle}
export interface Config {version:1;global:TypographyStyle|null;docs:Record<string,TypographyStyle>;presets:CustomPreset[];trees?:Record<string,TypographyStyle>}
export type Source = '临时预览'|'文档独立设置'|'文档树设置'|'全局默认'|'原生';
export interface TreeTarget {id:string;title:string;path:string;notebook:string;ancestors:string[]}
export interface TreeNotebook {id:string;name:string}
export interface TreeDocument extends TreeTarget {label:string;hasChildren:boolean}
export interface UISnapshot {editorId:string;documentId:string;documentTitle:string;style:TypographyStyle;source:Source;presets:CustomPreset[];theme:'light'|'dark';readonly:boolean;recommendationId?:string;storageError?:string;headingLayout:HeadingLayout;treeRootId?:string;pending?:boolean;presetEdited?:boolean;hasDocumentStyle?:boolean;treeStyleIds?:string[];canRestore?:boolean}
export interface TypographyBridge {
 snapshot():UISnapshot|null;
 subscribe(listener:()=>void):()=>void;
 recommendations():Recommendation[];
 applyRecommendation(id:string):void;
 quick(mode:Mode):void;
 applyPreset(id:string):void;
 begin():void;
 preview(style:TypographyStyle):void;
 cancel():void;
 keep():void;
 save(scope:'document'|'global',overwrite?:boolean):Promise<void>;
 findDocuments(query:string):Promise<TreeTarget[]>;
 listNotebooks():Promise<TreeNotebook[]>;
 listDocuments(notebook:string,path?:string):Promise<TreeDocument[]>;
 saveTree(rootId:string,overwrite?:boolean):Promise<void>;
 clearTree(rootId:string):Promise<void>;
 clearDocument():Promise<void>;
 preset(action:'create'|'copy'|'rename'|'update'|'delete',name?:string):Promise<void>;
 nativeCustom():void;
 resetMode():void;
 exportPresets():string;
 importPresets(json:string):Promise<void>;
 fontStatus(font:string):string;
 openDetails():void;
 closeDetails():void;
 notify(message:string):void;
}
export interface TypographyUI {openQuick(anchor:HTMLElement):void;mountDetails(host:HTMLElement):void;destroy():void}
