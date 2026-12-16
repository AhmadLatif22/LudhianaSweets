import {db,allowMethod,response,cleanItems} from './_lib/server.js';
export default async function handler(req,res){
 if(!allowMethod(req,res))return;
 try{
 const items=cleanItems(req.body?.items), code=String(req.body?.couponCode||'').trim().toUpperCase();
 if(code&&!/^[A-Z0-9_-]{1,40}$/.test(code))return response(res,400,{error:'Invalid coupon'});
 const {data,error}=await db().rpc('store_quote',{p_items:items,p_coupon:code||null});
 if(error){
   const message=error.message||'';
   if(/INVALID_COUPON/.test(message))return response(res,400,{error:'This coupon is invalid or inactive.'});
   if(/OUT_OF_STOCK|PRODUCT_NOT_FOUND/.test(message))return response(res,409,{error:'An item is unavailable or exceeds current stock. Adjust your cart.'});
   console.error('Cart pricing:',message);
   return response(res,503,{error:'Cart pricing is unavailable. Please try again later.'});
 }
 return response(res,200,data);
 }catch(e){return response(res,400,{error:'Unable to price cart'});}
}
