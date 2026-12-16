const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {test} = require('node:test');
const context=vm.createContext({console,formatPKR:n=>'Rs '+n});
vm.runInContext(fs.readFileSync('js/products-data.js','utf8'),context);
const run=(source)=>vm.runInContext(source,context);
test('percent rounding, fixed caps and disabled discounts',()=>{
 assert.equal(run('discountAmount(999,{active:true,kind:"percent",value:10})'),100);
 assert.equal(run('discountAmount(500,{active:true,kind:"fixed",value:600})'),500);
 assert.equal(run('discountAmount(500,{active:false,kind:"fixed",value:600})'),0);
});
test('larger automatic discount wins, per variant',()=>{
 const row={id:'test',prices:[],product_prices:[{id:'v',weight:'500g',price:1000,stock:20}],discount_kind:'fixed',discount_value:50,discount_active:true};
 context.row=row;
 run('storewidePromotion={active:true,kind:"percent",value:10}');
 assert.equal(run('normalizeProduct(row).prices[0].price'),900);
 assert.equal(run('normalizeProduct(row).prices[0].originalPrice'),1000);
 row.discount_value=200;
 assert.equal(run('normalizeProduct(row).prices[0].price'),800);
 assert.match(run('priceMarkup(normalizeProduct(row).prices[0])'),/Save Rs 200/);
});
test('checkout passes authoritative totals and code rather than browser estimate',()=>{
 const checkout=fs.readFileSync('js/checkout.js','utf8');
 assert.match(checkout,/expectedTotal:quoted.total,couponCode:quoted.couponCode/);
 assert.match(checkout,/if\(sending\|\|!currentQuote/);
 assert.match(fs.readFileSync('js/cart.js','utf8'),/requestCartQuote/);
});
test('checkout and quote share a pricing function and migration is transactional',()=>{
 const sql=fs.readFileSync('sql/discounts-checkout.sql','utf8');
 assert.match(sql,/store_price_cart\(p_items,p_coupon,false\)/);
 assert.match(sql,/store_price_cart\(p_items,p_coupon,true\)/);
 assert.match(sql,/pg_catalog\.substr\(/);
 assert.doesNotMatch(sql,/pg_catalog\.substring\(/);
 assert.match(sql,/commit;\s*$/);
});
