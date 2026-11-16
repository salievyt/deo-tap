import { handleApi } from './api.js';
import {handleStorageGateway} from '../platform/data-gateway.js';

const assets = __STATIC_ASSETS__;
function security(response) {
  response.headers.set('X-Content-Type-Options','nosniff');
  if (!response.headers.has('Referrer-Policy')) response.headers.set('Referrer-Policy','strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  if (!response.headers.has('X-Frame-Options')) response.headers.set('X-Frame-Options','SAMEORIGIN');
  return response;
}
export default {
  async fetch(request, env, ctx) {
    try {
      const route = new URL(request.url).pathname;
      const storageResponse=await handleStorageGateway(request,env);
      if(storageResponse)return security(storageResponse);
      if (['/demo/menu', '/demo/page'].includes(route) && ['GET', 'HEAD'].includes(request.method)) {
        const slug = route.endsWith('menu') ? env.PUBLIC_DEMO_MENU_SLUG : env.PUBLIC_DEMO_PAGE_SLUG;
        if (typeof slug !== 'string' || !/^[A-Za-z0-9_-]{10,40}$/.test(slug)) return security(new Response('Демонстрация готовится',{status:503,headers:{'Cache-Control':'no-store'}}));
        return security(new Response(null,{status:302,headers:{Location:`/${route.endsWith('menu')?'m':'p'}/${slug}`,'Cache-Control':'no-store'}}));
      }
      const response = await handleApi(request, env, ctx);
      if (response) return security(response);
      const url = new URL(request.url);
      if (!['GET','HEAD'].includes(request.method)) return security(new Response('Method not allowed',{status:405,headers:{Allow:'GET, HEAD'}}));
      let asset = assets[url.pathname];
      if (!asset && (url.pathname === '/' || url.pathname === '/privacy' || url.pathname === '/app' || url.pathname.startsWith('/app/') || url.pathname === '/staff' || url.pathname === '/wiki' || url.pathname.startsWith('/wiki/') || /^\/(g|invite)\/[A-Za-z0-9_-]+$/.test(url.pathname))) asset = assets['/index.html'];
      if (!asset) return security(new Response('Страница не найдена',{status:404}));
      const bytes = Uint8Array.from(atob(asset.data), c => c.charCodeAt(0));
      const isHtml = asset.type.startsWith('text/html');
      return security(new Response(request.method === 'HEAD' ? null : bytes, {headers:{'Content-Type':asset.type,'Cache-Control':isHtml?'no-cache':(url.pathname.startsWith('/assets/')?'public, max-age=31536000, immutable':'public, max-age=3600')}}));
    } catch(error) {
      console.error('request_failed', {path:new URL(request.url).pathname, message:error?.message});
      return security(new Response('Сервис временно недоступен. Попробуйте ещё раз.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}}));
    }
  }
};
