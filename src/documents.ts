import type {TreeTarget,TreeNotebook,TreeDocument} from './types.ts';
const ID=/^\d{14}-[a-z0-9]{7}$/;
export function ancestorsFromPath(path:string):string[]{
  const parts=path.split('/').filter(Boolean).map(x=>x.replace(/\.sy$/,''));
  if(!parts.length||parts.some(x=>!ID.test(x)))throw Error('文档位置未能确认，请重新打开文档');
  return parts;
}
export class DocumentService {
  constructor(private request=async(path:string,body:unknown):Promise<any>=>{
    const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
    if(!r.ok)throw Error('文档列表未能读取，请重试');const v=await r.json();if(v.code!==0)throw Error('文档列表未能读取，请重试');return v.data;
  }){}
  async notebooks():Promise<TreeNotebook[]>{
    const data=await this.request('/api/notebook/lsNotebooks',{});
    if(!Array.isArray(data?.notebooks))throw Error('笔记本列表未能读取，请重试');
    return data.notebooks.filter((x:any)=>ID.test(x.id)&&!x.closed&&(!x.encrypted||x.unlocked)).map((x:any)=>({id:x.id,name:String(x.name||'未命名笔记本')}));
  }
  async children(notebook:string,path='/'):Promise<TreeDocument[]>{
    if(!ID.test(notebook))throw Error('请选择有效的笔记本');
    if(path!=='/'&&!/^\/(?:\d{14}-[a-z0-9]{7}\/)*\d{14}-[a-z0-9]{7}\.sy$/.test(path))throw Error('文档位置未能确认');
    const notebooks=await this.notebooks(),book=notebooks.find(x=>x.id===notebook);
    if(!book)throw Error('笔记本不可用，请重新选择');
    const parent=path==='/'?[]:ancestorsFromPath(path);
    const [data,hpath]=await Promise.all([this.request('/api/filetree/listDocsByPath',{notebook,path}),path==='/'?Promise.resolve(''):this.request('/api/filetree/getHPathByPath',{notebook,path})]);
    if(!Array.isArray(data?.files)||typeof hpath!=='string')throw Error('文档列表未能读取，请重试');
    return data.files.map((row:any)=>{
      const ancestors=ancestorsFromPath(row.path);
      if(ancestors.at(-1)!==row.id||ancestors.length!==parent.length+1||parent.some((x,i)=>x!==ancestors[i]))throw Error('文档位置已变化，请重试');
      const label=String(row.name||'未命名文档');
      return {id:row.id,label,title:`${book.name}${hpath}/${label}`,path:row.path,notebook,ancestors,hasChildren:Number(row.subFileCount)>0};
    });
  }
  async resolve(id:string):Promise<TreeTarget>{
    if(!ID.test(id))throw Error('请选择有效的文档');
    const data=await this.request('/api/filetree/getPathByID',{id});
    if(!ID.test(data?.notebook)||typeof data?.path!=='string')throw Error('文档位置未能确认');
    const ancestors=ancestorsFromPath(data.path);if(ancestors.at(-1)!==id)throw Error('文档位置已变化，请重新选择');
    const [notebooks,hpath]=await Promise.all([this.notebooks(),this.request('/api/filetree/getHPathByPath',{notebook:data.notebook,path:data.path})]);
    const book=notebooks.find(x=>x.id===data.notebook);
    if(!book||typeof hpath!=='string')throw Error('文档位置未能确认，请重新选择');
    return {id,title:book.name+hpath,path:data.path,notebook:data.notebook,ancestors};
  }
  async search(query:string):Promise<TreeTarget[]>{
    const data=await this.request('/api/filetree/searchDocs',{k:query.trim().slice(0,100)});
    if(!Array.isArray(data))throw Error('文档列表未能读取，请重试');
    const books=await this.notebooks();
    return data.slice(0,64).flatMap(row=>{
      try{const ancestors=ancestorsFromPath(row.path);const id=ancestors.at(-1)!;
        const notebook=String(row.box||row.notebook||''),book=books.find(x=>x.id===notebook);if(!book)return [];
        const readable=String(row.hPath||row.name||id).replace(/^\//,'');
        return [{id,title:readable.startsWith(book.name+'/')?readable:book.name+'/'+readable,path:row.path,notebook,ancestors}];
      }catch{return []}
    });
  }
  async subtreeIds(rootId:string):Promise<string[]>{
    const root=await this.resolve(rootId),prefix=root.path.slice(0,-3)+'/';
    // IDs and path components were validated above. Native read-only metadata, never body text.
    const data=await this.request('/api/query/sql',{stmt:`SELECT id FROM blocks WHERE type='d' AND box='${root.notebook}' AND (id='${root.id}' OR path LIKE '${prefix}%') LIMIT 10001`});
    if(!Array.isArray(data)||data.length>10000)throw Error('文档树范围过大，请选择较小的子树');
    const ids=data.map(x=>x.id);if(ids.some(x=>!ID.test(x))||!ids.includes(rootId))throw Error('文档树已变化，请重新选择');
    return ids;
  }
}
