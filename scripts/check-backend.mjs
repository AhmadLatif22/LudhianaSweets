// Run locally, never in a browser. No secrets or order/customer data printed.
// All requests are read-only, including store_quote (which does not reserve stock).
import {existsSync} from 'node:fs';
import {db} from '../api/_lib/server.js';

if(existsSync('.env.local'))process.loadEnvFile('.env.local');
const missing=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'].filter(name=>!process.env[name]);
for(const name of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'])console.log(name+': '+(process.env[name]?'SET':'MISSING'));
if(missing.length){
  console.error('Add the missing variable(s) to .env.local and restart npx vercel dev.');
  process.exit(1);
}
let supabase;
try{supabase=db();}catch{console.error('Invalid server database configuration. Check the project URL and server-only key.');process.exit(1);}
let failures=0;
async function check(label,build){
  try{
    const {data,error}=await build().abortSignal(AbortSignal.timeout(10000));
    if(error){failures++;console.error(label+': FAILED ('+(error.code||'request failed')+')');return null;}
    console.log(label+': OK');return data;
  }catch{failures++;console.error(label+': FAILED (network or timeout)');return null;}
}
await check('Admin allowlist',()=>supabase.from('store_admins').select('user_id',{head:true}).limit(1));
await check('Admin order service',()=>supabase.from('orders').select('id',{head:true}).limit(1));
await check('Individual discount columns',()=>supabase.from('products').select('id,discount_kind,discount_value,discount_active',{head:true}).limit(1));
await check('Storewide discounts',()=>supabase.from('storewide_discount').select('id,active,kind,value',{head:true}).limit(1));
await check('Coupon table',()=>supabase.from('store_coupons').select('code',{head:true}).limit(1));
const sample=await check('Product inventory',()=>supabase.from('product_prices').select('product_id,weight').gt('stock',0).gte('price',0).limit(1));
if(sample?.length){
  const row=sample[0];
  const quote=await check('Checkout quote without coupon',()=>supabase.rpc('store_quote',{p_items:[{productId:row.product_id,weight:row.weight,quantity:1}],p_coupon:null}));
  if(quote&&(!Array.isArray(quote.items)||!Number.isSafeInteger(quote.total))){failures++;console.error('Checkout quote returned an unexpected result.');}
}else if(sample){console.log('No in-stock products: quote test skipped.');}
if(failures){
  console.error('Backend check failed. Verify project URL/key, then run sql/checkout-diagnostics.sql in Supabase if a schema check failed.');
  process.exitCode=1;
}else console.log('Backend checks completed successfully.');
