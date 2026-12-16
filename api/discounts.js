import {db,requireAdmin,response} from './_lib/server.js';
export default async function handler(req,res){
 try{
 const admin=await requireAdmin(req); if(!admin)return response(res,403,{error:'Administrator required'});
 const s=admin.supabase;
 if(req.method==='GET'){
 const [p,g,c]=await Promise.all([s.from('products').select('id,name,discount_kind,discount_value,discount_active'),s.from('storewide_discount').select('*').single(),s.from('store_coupons').select('*').order('code')]);
 for(const x of [p,g,c])if(x.error)throw x.error;
 return response(res,200,{products:p.data,global:g.data,coupons:c.data});
 }
 if(req.method!=='POST')return response(res,405,{error:'Method not allowed'});
 const {scope,id,code,kind,value,active}=req.body||{};
 if(!['fixed','percent'].includes(kind)||!Number.isSafeInteger(value)||value<0||value>5000000||(kind==='percent'&&value>100)||typeof active!=='boolean')return response(res,400,{error:'Invalid discount'});
 let q;
 if(scope==='product'&&typeof id==='string')q=s.from('products').update({discount_kind:kind,discount_value:value,discount_active:active}).eq('id',id).select().single();
 else if(scope==='global')q=s.from('storewide_discount').upsert({id:true,kind,value,active});
 else if(scope==='coupon'&&typeof code==='string'&&/^[A-Z0-9_-]{1,40}$/.test(code)&&value>0)q=s.from('store_coupons').upsert({code,kind,value,active});
 else return response(res,400,{error:'Invalid discount scope or code'});
 const {error}=await q;if(error)throw error;return response(res,200,{ok:true});
 }catch(e){console.error(e.message);return response(res,500,{error:/42P01|42703|PGRST20[045]/.test(e.code||'') ? 'Discount database setup is incomplete. Run sql/discounts-checkout.sql in Supabase, then reload.' : 'Discount settings unavailable. Check the server configuration and logs.'});}
}
