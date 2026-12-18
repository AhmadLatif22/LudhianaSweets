import {allowMethod,db,response} from './_lib/server.js';
const pick=(source,keys)=>Object.fromEntries(keys.map(k=>[k,source?.[k]??null]));
const validReference=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_/-]{2,79}$/.test(s.trim());
export default async function handler(req,res) {
  if (!allowMethod(req,res)) return;
  const {orderNumber,token,action,reference}=req.body || {};
  if (typeof orderNumber !== 'string' || !/^LS-[\w-]{10,32}$/.test(orderNumber) || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return response(res,400,{error:'Invalid tracking details'});
  try {
    const supabase=db();
    if(action==='submit_payment_reference'){
      if(!validReference(reference))return response(res,400,{error:'Enter a valid transaction reference (3–80 letters, numbers, hyphens or slashes).'});
      const {data,error}=await supabase.rpc('store_submit_payment_reference',{p_number:orderNumber,p_token:token,p_reference:reference.trim()});
      if(error)return response(res,503,{error:'Could not save your reference. Please try again.'});
      if(!data)return response(res,409,{error:'Order not found or no longer awaiting payment.'});
      return response(res,200,{ok:true});
    }
    if(action)return response(res,400,{error:'Unknown action'});
    const {data:order,error}=await supabase.from('orders').select('*').eq('order_number',orderNumber).eq('checkout_token',token).maybeSingle();
    if (error || !order) return response(res,404,{error:'Order not found or access link is invalid'});
    const safe=pick(order,['order_number','status','payment_status','payment_method','subtotal','shipping','total','items','created_at','updated_at','estimated_delivery','courier','tracking_number','tracking_url','coupon_code','coupon_discount','payment_reference','payment_verified_at']);
    return response(res,200,{...safe,customer:pick(order.customer,['fullName','email','phone','address','city','country','postalCode']),billing_address:pick(order.billing_address,['sameAsShipping','firstName','lastName','address','city','postalCode']),delivery_city:order.customer?.city||'',customer_name:order.customer?.fullName||''});
  } catch(e) {console.error('Tracking failure',e.message);return response(res,503,{error:'Tracking is temporarily unavailable'});}
}
