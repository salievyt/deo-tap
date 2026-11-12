import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {handleStorageGateway} from './data-gateway.js';
import {createStorageClient} from './storage-client.js';
import {fetchVercel} from './vercel-handler.js';
class D1 {
 constructor(){this.db=new DatabaseSync(':memory:');this.db.exec('PRAGMA foreign_keys=ON');for(const f of readdirSync(new URL('../drizzle/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())this.db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));}
 prepare(sql){const db=this.db;return {sql,params:[],bind(...p){this.params=p;return this;},async first(){return db.prepare(sql).get(...this.params)||null;},async all(){return {results:db.prepare(sql).all(...this.params),success:true};},async run(){const st=db.prepare(sql);const results=st.columns().length?st.all(...this.params):[];const result=st.columns().length?{}:st.run(...this.params);return {results,success:true,meta:{changes:result.changes??db.prepare('SELECT changes() AS n').get().n}};}};}
 async batch(statements){this.db.exec('BEGIN');try{const r=[];for(const s of statements)r.push(await s.run());this.db.exec('COMMIT');return r;}catch(e){this.db.exec('ROLLBACK');throw e;}}
}
function setup(){const key='a'.repeat(43),objects=new Map(),db=new D1();const env={DB:db,VERCEL_STORAGE_KEY:key,AUTH_SECRET:'b'.repeat(43),AUTH_ORIGIN:'https://tap.deo-core.codes',UNRELATED_SECRET:'must-not-be-exported',BUCKET:{async put(k,b){objects.set(k,b);}}};const transport=(u,init)=>handleStorageGateway(new Request(u,init),env);return {key,env,db,objects,transport,client:createStorageClient('https://storage.test',key,transport)};}
test('gateway denies missing or wrong secrets, methods and schema operations',async()=>{
 const {env,key}=setup();
 for(const token of ['', 'Bearer '+'z'.repeat(43)])assert.equal((await handleStorageGateway(new Request('https://storage.test/_platform/storage/config',{method:'POST',headers:{Authorization:token}}),env)).status,404);
 assert.equal((await handleStorageGateway(new Request('https://storage.test/_platform/storage/config',{headers:{Authorization:'Bearer '+key}}),env)).status,405);
 const result=await handleStorageGateway(new Request('https://storage.test/_platform/storage/query',{method:'POST',headers:{Authorization:'Bearer '+key},body:JSON.stringify({method:'run',sql:'DROP TABLE users',params:[]})}),env);
 assert.equal(result.status,400);
 assert.equal(await handleStorageGateway(new Request('https://storage.test/app'),env),null);
});
test('remote D1 preserves reads, writes and atomic batches against the original schema',async()=>{
 const {client}=setup(),db=client.DB;
 await db.prepare('INSERT INTO users(id,email,created_at) VALUES (?,?,?)').bind('one','one@example.net','2026-11-12').run();
 assert.equal((await db.prepare('SELECT email FROM users WHERE id=?').bind('one').first()).email,'one@example.net');
 assert.equal((await db.prepare('SELECT id FROM users').all()).results.length,1);
 await assert.rejects(db.batch([db.prepare('INSERT INTO users(id,email,created_at) VALUES (?,?,?)').bind('two','two@example.net','now'),db.prepare('INSERT INTO users(id,email,created_at) VALUES (?,?,?)').bind('one','duplicate@example.net','now')]));
 assert.equal(await db.prepare('SELECT id FROM users WHERE id=?').bind('two').first(),null);
 const config=await client.configuration();assert.equal(config.AUTH_SECRET,'b'.repeat(43));assert.equal(config.UNRELATED_SECRET,undefined);assert.equal(config.VERCEL_STORAGE_KEY,undefined);
});
test('image upload reaches R2 with bounded keys and bytes',async()=>{
 const {client,objects}=setup(),key='photos/'+'a'.repeat(32)+'.jpg';
 await client.BUCKET.put(key,new Uint8Array([255,216,255,0]));assert.equal(objects.get(key).length,4);
 await assert.rejects(client.BUCKET.put('../secret',new Uint8Array([0])));
 await assert.rejects(client.BUCKET.put(key,new Uint8Array(2*1024*1024+1)));
});
test('Vercel ignores spoofed Sites identity and preserves public menu data through remote storage',async()=>{
 const {client,env,db}=setup();
 const nodeEnv={...env,DB:client.DB};
 const spoof=await fetchVercel(new Request('https://tap.deo-core.codes/api/v1/organizations',{headers:{'oai-authenticated-user-id':'owner','oai-authenticated-user-email':'salievyt@gmail.com'}}),nodeEnv);
 assert.equal(spoof.status,401);
 db.db.prepare('INSERT INTO organizations(id,name,created_at,updated_at) VALUES (1,?,?,?)').run('Cafe','now','now');
 db.db.prepare('INSERT INTO users(id,email,created_at) VALUES (?,?,?)').run('cafe-owner','owner@example.net','2026-11-12');
 db.db.prepare("INSERT INTO memberships(organization_id,user_id,role) VALUES (1,?,'owner')").run('cafe-owner');
 db.db.prepare("INSERT INTO subscriptions(user_id,plan,status,expires_at,created_at,updated_at) VALUES (?,'business','active','2099-01-01T00:00:00Z','now','now')").run('cafe-owner');
 const content=JSON.stringify({title:'Existing menu',description:'',categories:[{title:'Coffee',items:[{title:'Cappuccino',description:'',price_cents:18000,image_url:'',available:true}]}]});
 db.db.prepare('INSERT INTO menus(id,organization_id,slug,draft_json,published_json,created_at,updated_at) VALUES (1,1,?,?,?,?,?)').run('existing-menu-code',content,content,'now','now');
 const result=await fetchVercel(new Request('https://tap.deo-core.codes/m/existing-menu-code'),nodeEnv);
 assert.equal(result.status,200);assert.match(await result.text(),/Existing menu/);
 assert.equal((await client.DB.prepare('SELECT views FROM menu_views WHERE menu_id=1').first()).views,1);
 assert.equal((await fetchVercel(new Request('https://tap.deo-core.codes/_platform/storage/config'),nodeEnv)).status,404);
});

test('Vercel rewrite restores routes and rejects ambiguous routing parameters',async()=>{
 const {env,client}=setup(),nodeEnv={...env,DB:client.DB};
 const r=await fetchVercel(new Request('https://tap.deo-core.codes/api/server?__deo_route=/readyz'),nodeEnv);
 assert.equal(r.status,200);
 const bad=await fetchVercel(new Request('https://tap.deo-core.codes/api/server?__deo_route=/readyz&__deo_route=/healthz'),nodeEnv);
 assert.equal(bad.status,400);
 const post=await fetchVercel(new Request('https://tap.deo-core.codes/api/server?__deo_route=/api/v1/organizations',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"name":"Untrusted"}'}),nodeEnv);
 assert.equal(post.status,401);
});
