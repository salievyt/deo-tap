// Private storage transport for the same application running on Vercel.
// This endpoint never accepts browser cookies or a caller-selected identity.
const prefix = '/_platform/storage';
const encoder = new TextEncoder();
const configKeys = ['AUTH_SECRET','AUTH_ORIGIN','GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','TELEGRAM_CLIENT_ID','TELEGRAM_CLIENT_SECRET','RESEND_API_KEY','MAIL_FROM','DEO_SERVICE_API_KEY','PUBLIC_BASE_URL','PUBLIC_DEMO_MENU_SLUG','PUBLIC_DEMO_PAGE_SLUG','VAPID_PUBLIC_KEY','VAPID_PRIVATE_KEY','VAPID_SUBJECT'];
const reply = (body, status=200) => Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
async function authorized(request, secret) {
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if(!/^[A-Za-z0-9_-]{43}$/.test(secret||'') || !token) return false;
  const [a,b]=await Promise.all([secret,token].map(s=>crypto.subtle.digest('SHA-256',encoder.encode(s))));
  const x=new Uint8Array(a),y=new Uint8Array(b);let difference=0;
  for(let i=0;i<32;i++)difference|=x[i]^y[i];
  return difference===0;
}
async function bounded(request, maximum) {
  if(Number(request.headers.get('content-length')||0)>maximum)throw new Error('size');
  const reader=request.body?.getReader();if(!reader)return new Uint8Array();
  const chunks=[];let length=0;
  while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>maximum){await reader.cancel();throw new Error('size');}chunks.push(value);}
  const bytes=new Uint8Array(length);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}return bytes;
}
function statement(db, data) {
  if(!data || typeof data.sql!=='string' || data.sql.length>64000 || !/^\s*(SELECT|INSERT|UPDATE|DELETE|WITH)\b/i.test(data.sql) || !Array.isArray(data.params) || data.params.length>1000 || data.params.some(v=>!(v===null||typeof v==='string'||typeof v==='number')))throw new Error('statement');
  return db.prepare(data.sql).bind(...data.params);
}
export async function handleStorageGateway(request, env) {
  const path=new URL(request.url).pathname;
  if(!path.startsWith(prefix+'/'))return null;
  if(!await authorized(request,env.VERCEL_STORAGE_KEY))return reply({detail:'Not found'},404);
  if(request.method!=='POST')return reply({detail:'Method not allowed'},405);
  try {
    if(path===prefix+'/config')return reply(Object.fromEntries(configKeys.filter(k=>typeof env[k]==='string').map(k=>[k,env[k]])));
    if(path===prefix+'/query'){
      const bytes=await bounded(request,1024*1024);const data=JSON.parse(new TextDecoder().decode(bytes));
      if(data.method==='batch'){
        if(!Array.isArray(data.statements)||!data.statements.length||data.statements.length>50)throw new Error('batch');
        return reply(await env.DB.batch(data.statements.map(s=>statement(env.DB,s))));
      }
      if(!['first','all','run'].includes(data.method))throw new Error('method');
      return reply(await statement(env.DB,data)[data.method]());
    }
    if(path===prefix+'/photo'){
      const key=new URL(request.url).searchParams.get('key');
      const match=/^photos\/[A-Za-z0-9_-]{32}\.(jpg|png|webp)$/.exec(key||'');
      if(!match || !env.BUCKET)return reply({detail:'Invalid image'},400);
      const bytes=await bounded(request,2*1024*1024);
      await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:{jpg:'image/jpeg',png:'image/png',webp:'image/webp'}[match[1]]}});
      return reply({ok:true});
    }
    return reply({detail:'Not found'},404);
  } catch {return reply({detail:'Storage operation failed'},400);}
}
