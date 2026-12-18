import {requireAdmin,response,adminBackendFailure} from './_lib/server.js';
import {sendOrderEmail,sendShippedEmail} from './_lib/notifications.js';
async function sendPaidConfirmation(order) {
  // Use only the persisted payment state; a submitted screenshot or reference is not proof of payment.
  if(!order||order.payment_method!=='easypaisa'||order.payment_status!=='paid'||!['confirmed','processing','out_for_delivery','delivered'].includes(order.status))return false;
  try{
    const result=await sendOrderEmail(order,'Order confirmed — '+order.order_number,'Thank you! Your EasyPaisa payment has been verified and your order is confirmed. No payment is due on delivery.');
    return result?.customerAccepted===true;
  }catch(e){console.error('Payment confirmation email failed:',e.message);return false;}
}
const ALLOWED = new Set(['confirmed','processing','out_for_delivery','delivered','cancelled']);
export default async function handler(req,res) {
  if (!['GET','PATCH'].includes(req.method)) return response(res,405,{error:'Method not allowed'});
  try {
    const auth=await requireAdmin(req);
    if (!auth) return response(res,403,{error:'Admin access required'});
    const db=auth.supabase;
    if (req.method === 'GET') {
      const {data,error}=await db.from('orders').select('*').order('created_at',{ascending:false}).limit(300);
      if (error) throw error;
      return response(res,200,{orders:(data || []).map(({checkout_token,idempotency_key,...row})=>row)});
    }
    const {orderNumber,status,courier,trackingNumber,trackingUrl,action,notify}=req.body || {};
    if(action==='verify_prepaid'){
      const reference=req.body?.reference;
      if(typeof orderNumber!=='string'||typeof reference!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_/-]{2,79}$/.test(reference.trim()))return response(res,400,{error:'Enter a valid transaction reference.'});
      const {data,error}=await db.rpc('store_verify_prepaid',{p_number:orderNumber,p_reference:reference.trim()});
      if(error)return response(res,409,{error:error.code==='23505'?'This transaction reference has already been verified for another order.':'Payment could not be verified. Check the order and try again.'});
      if(!data)return response(res,409,{error:'Only pending unpaid EasyPaisa orders can be verified.'});
      const {data:order}=await db.from('orders').select('*').eq('order_number',orderNumber).single();
      const emailAccepted=await sendPaidConfirmation(order);
      return response(res,200,{ok:true,emailAccepted});
    }
    if(action==='resend_prepaid_confirmation'){
      if(typeof orderNumber!=='string')return response(res,400,{error:'Invalid order number'});
      const {data:order,error}=await db.from('orders').select('*').eq('order_number',orderNumber).single();
      if(error||!order||order.payment_method!=='easypaisa'||order.payment_status!=='paid'||!order.payment_verified_at||!['confirmed','processing','out_for_delivery','delivered'].includes(order.status))return response(res,409,{error:'Only verified paid EasyPaisa orders can receive this confirmation.'});
      const emailAccepted=await sendPaidConfirmation(order);
      if(!emailAccepted)return response(res,503,{error:'The email provider could not accept the confirmation. Check your email configuration and try again.'});
      return response(res,200,{ok:true,emailAccepted:true});
    }
    if (action==='collect_cod') {
      if(typeof orderNumber!=='string')return response(res,400,{error:'Invalid order number'});
      const {data,error}=await db.rpc('store_collect_cod',{p_number:orderNumber});
      if(error)return response(res,409,{error:error.message});
      if(!data)return response(res,409,{error:'Only delivered COD orders with outstanding payment can be marked collected.'});
      return response(res,200,{ok:true});
    }
    if (typeof orderNumber !== 'string' || !ALLOWED.has(status)) return response(res,400,{error:'Invalid order or status'});
    if (status === 'out_for_delivery' && (!courier?.trim() || !trackingNumber?.trim())) return response(res,400,{error:'Courier and tracking number are required before dispatch'});
    if (trackingUrl && !/^https:\/\//.test(trackingUrl)) return response(res,400,{error:'Tracking URL must start with https://'});
    if ([courier,trackingNumber].some(v=>v!=null&&(typeof v!=='string'||v.trim().length>80))||(trackingUrl!=null&&(typeof trackingUrl!=='string'||trackingUrl.length>400))) return response(res,400,{error:'Courier, tracking number or link is too long'});
    const {data:before}=await db.from('orders').select('status').eq('order_number',orderNumber).maybeSingle();
    const {data:changed,error}=await db.rpc('store_transition_order',{
      p_number:orderNumber,p_status:status,p_courier:(courier||'').trim()||null,
      p_tracking_number:(trackingNumber||'').trim()||null,p_tracking_url:(trackingUrl||'').trim()||null
    });
    if (error) return response(res,409,{error:error.message});
    if (!changed) return response(res,404,{error:'Order not found or status changed concurrently'});
    // Shipping an order emails the customer; editing an already shipped order re-sends only when asked.
    const newlyChanged = before && before.status !== status;
    const shippingEdited = before && before.status === status && status === 'out_for_delivery' && notify === true;
    if (newlyChanged || shippingEdited) {
      const {data:order}=await db.from('orders').select('*').eq('order_number',orderNumber).single();
      if(order) {
        try {
          if (status === 'out_for_delivery') await sendShippedEmail(order);
          else await sendOrderEmail(order,`Ludhiana Sweets: ${status.replace(/_/g,' ')} — ${orderNumber}`,`Your order status is now ${status.replace(/_/g,' ')}.`);
        } catch(err){console.error('Order update email failed:',err.message);}
      }
    }
    return response(res,200,{ok:true});
  } catch(e) {console.error('Admin orders:',e.message);return response(res,503,adminBackendFailure(e,'Order service'));}
}


