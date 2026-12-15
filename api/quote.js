import {db,allowMethod,response,cleanItems} from './_lib/server.js';
export default async function handler(req,res){
 if(!allowMethod(req,res))return;
 try{
 const items=cleanItems(req.body?.items), code=String(req.body?.couponCode||'').trim().toUpperCase();
 if(code&&!/^[A-Z0-9_-]{1,40}$/.test(code))return response(res,400,{error:'Invalid coupon'});
 const {data,error}=await db().rpc('store_quote',{p_items:items,p_coupon:code||null});
 if(error)return response(res,400,{error:/INVALID_COUPON/.test(error.message)?'Coupon invalid or inactive.':'Unable to price cart. Check stock and try again.'});
 return response(res,200,data);
 }catch(e){return response(res,400,{error:'Unable to price cart'});}
}