import {handleApi} from '../worker/api.js';
import {createStorageClient} from './storage-client.js';
let configured;
// Web Push keys may live in Vercel env (server-only); they are never sent to the client except the public key.
function vapidEnv(){return Object.fromEntries(['VAPID_PUBLIC_KEY','VAPID_PRIVATE_KEY','VAPID_SUBJECT'].filter(k=>typeof process.env[k]==='string'&&process.env[k]).map(k=>[k,process.env[k]]));}
export function clearRuntimeCache(){configured=undefined;}
async function environment() {
  if(!configured){
    const storage=createStorageClient(process.env.DEO_STORAGE_ORIGIN,process.env.VERCEL_STORAGE_KEY);
    configured=storage.configuration().then(values=>({...values,DB:storage.DB,BUCKET:storage.BUCKET})).catch(error=>{configured=undefined;throw error;});
  }
  return configured;
}
export async function fetchVercel(request, suppliedEnv) {
  const original=new URL(request.url);
  const routes=original.searchParams.getAll('__deo_route');
  if(routes.length){
    if(routes.length!==1 || !/^\/(?:api|internal|media|p|m|t|demo)\/[^?#\\]*$|^\/(?:healthz|readyz|signin-with-chatgpt|signout-with-chatgpt)$/.test(routes[0]))return new Response('Invalid route',{status:400});
    original.pathname=routes[0];original.searchParams.delete('__deo_route');
    request=new Request(original,request);
  }
  const path=original.pathname;
  if(path.startsWith('/_platform/'))return new Response('Not found',{status:404});
  const headers=new Headers(request.headers);
  // Vercel does not verify Sites dispatch headers. Never trust headers from visitors.
  for(const name of [...headers.keys()])if(name.toLowerCase().startsWith('oai-')||name.toLowerCase().startsWith('cf-'))headers.delete(name);
  const ip=request.headers.get('x-vercel-forwarded-for');
  if(ip)headers.set('cf-connecting-ip',ip.split(',')[0].trim());
  const safeRequest=new Request(request,{headers});
  try {
    const env=suppliedEnv||{...await environment(),...vapidEnv()};
    if(['/signin-with-chatgpt','/signout-with-chatgpt'].includes(path)){
      const origin=process.env.DEO_STORAGE_ORIGIN;
      if(!origin)return new Response('Вход через ChatGPT временно недоступен',{status:503});
      const target=new URL(path,origin);target.searchParams.set('return_to',path.startsWith('/signin')?'/app':'/');
      return Response.redirect(target,302);
    }
    if(['/demo/menu','/demo/page'].includes(path)&&['GET','HEAD'].includes(request.method)){
      const menu=path.endsWith('menu'),slug=env[menu?'PUBLIC_DEMO_MENU_SLUG':'PUBLIC_DEMO_PAGE_SLUG'];
      if(!/^[A-Za-z0-9_-]{10,40}$/.test(slug||''))return new Response('Демонстрация готовится',{status:503});
      return new Response(null,{status:302,headers:{Location:`/${menu?'m':'p'}/${slug}`,'Cache-Control':'no-store'}});
    }
    const response=await handleApi(safeRequest,env);
    return response||new Response('Страница не найдена',{status:404});
  } catch {return Response.json({detail:'Сервис временно недоступен.'},{status:503,headers:{'Cache-Control':'no-store'}});}
}
