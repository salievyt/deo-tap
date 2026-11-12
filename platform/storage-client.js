// Only server code imports this adapter. No storage key is shipped to the client.
export function createStorageClient(origin, key, transport=fetch) {
  const url=new URL(origin);
  if(url.protocol!=='https:'||url.origin!==origin||!/^[A-Za-z0-9_-]{43}$/.test(key||''))throw new Error('Storage transport is not configured');
  async function call(path, body, raw=false) {
    const result=await transport(origin+'/_platform/storage/'+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+key,'Content-Type':raw?'application/octet-stream':'application/json'},body:raw?body:JSON.stringify(body)});
    if(!result.ok)throw new Error('Storage unavailable');return result.json();
  }
  class Statement {
    constructor(sql,params=[]){this.sql=sql;this.params=params;}
    bind(...params){return new Statement(this.sql,params);}
    first(){return call('query',{method:'first',sql:this.sql,params:this.params});}
    all(){return call('query',{method:'all',sql:this.sql,params:this.params});}
    run(){return call('query',{method:'run',sql:this.sql,params:this.params});}
  }
  return {
    configuration:()=>call('config',{}),
    DB:{prepare:sql=>new Statement(sql),batch:statements=>call('query',{method:'batch',statements:statements.map(({sql,params})=>({sql,params}))})},
    BUCKET:{
      put:(key,bytes)=>call('photo?key='+encodeURIComponent(key),bytes,true),
      async get(key){
        if(!/^photos\/[A-Za-z0-9_-]{32}\.(jpg|png|webp)$/.test(key))return null;
        const response=await transport(origin+'/media/'+key,{redirect:'error',signal:AbortSignal.timeout(15000)});
        if(response.status===404)return null;if(!response.ok)throw new Error('Image unavailable');return {body:response.body};
      },
    },
  };
}
