import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Exercise the actual public script used by both runtimes without a browser dependency.
test('cart totals use cents, quantities decrease to removal, and WhatsApp text is encoded', () => {
  const source=readFileSync(new URL('./api.js',import.meta.url),'utf8');
  const literal=source.match(/const storeCartScript = (".*");/)[1];
  const code=JSON.parse(literal).slice(8,-9);
  const node=()=>({children:[],dataset:{},append(child){this.children.push(child)},replaceChildren(){this.children=[]},setAttribute(){},addEventListener(_,fn){this.click=fn}});
  const checkout=node(), list=node(), total=node(), product=node();
  checkout.dataset.phone='996700123456';
  product.dataset={title:'Товар & <тест>', cents:'19929'};
  const nodes={'store-checkout':checkout,'store-cart':list,'store-total':total};
  runInNewContext(code,{document:{title:'Магазин',getElementById:id=>nodes[id],querySelectorAll:()=>[product],createElement:node},location:{href:'https://deo.test/m/store'}});
  assert.equal(checkout.hidden,true);
  product.click();product.click();
  assert.equal(total.textContent,'Итого: 398.58 сом');
  assert.equal(checkout.hidden,false);
  const link=new URL(checkout.href);
  assert.equal(link.hostname,'wa.me');
  assert.match(link.searchParams.get('text'),/Товар & <тест> × 2 — 398.58 сом/);
  list.children[0].children[0].onclick();
  assert.equal(total.textContent,'Итого: 199.29 сом');
  list.children[0].children[0].onclick();
  assert.equal(checkout.hidden,true);
  assert.equal(list.children.length,0);
});
