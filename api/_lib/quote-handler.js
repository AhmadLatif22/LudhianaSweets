import {cleanItems} from './validation.js';

// Error codes distinguish a coupon rejection from failure to verify any prices.
// The actual PostgreSQL details are logged server-side, never sent to customers.
export function createQuoteHandler({db,allowMethod,response,logger=console}) {
  const fail=(res,status,code,error)=>response(res,status,{code,error});
  const unavailable=res=>fail(res,503,'PRICING_UNAVAILABLE','Prices could not be verified. Please try again.');
  return async function handler(req,res){
    if(!allowMethod(req,res))return;
    let items,code,method;
    try {
      const body=typeof req.body==='string'?JSON.parse(req.body):req.body;
      items=cleanItems(body?.items);
      method=body?.paymentMethod??'cod';
      if(!['cod','easypaisa'].includes(method))return fail(res,400,'INVALID_PAYMENT_METHOD','Select an available payment method.');
      if(body?.couponCode!=null&&typeof body.couponCode!=='string')
        return fail(res,400,'INVALID_COUPON','Enter a valid coupon code.');
      code=(body?.couponCode||'').trim().toUpperCase();
      if(code&&!/^[A-Z0-9_-]{1,40}$/.test(code))
        return fail(res,400,'INVALID_COUPON','Enter a valid coupon code.');
    } catch(error) {
      return fail(res,400,'INVALID_CART','One or more cart items are invalid. Remove and re-add the item, then try again.');
    }
    try {
      const {data,error}=await db().rpc('store_quote',{p_items:items,p_coupon:code||null,...(method==='cod'?{}:{p_payment_method:method})});
      if(error){
        const message=error.message||'';
        if(/INVALID_COUPON/.test(message))return fail(res,400,'INVALID_COUPON','This coupon is invalid or inactive.');
        if(/OUT_OF_STOCK|PRODUCT_NOT_FOUND/.test(message))
          return fail(res,409,'ITEM_UNAVAILABLE','An item is unavailable or exceeds current stock. Adjust your cart.');
        if(/INVALID_CART|INVALID_ITEM|INVALID_QUANTITY|ORDER_TOO_LARGE/.test(message))
          return fail(res,400,'INVALID_CART','Review the items and quantities in your cart.');
        logger.error('Cart pricing RPC failed:',error.code,message);
        if(['PGRST202','42883','42P01','42703','42501','PGRST204'].includes(error.code))
          return fail(res,503,'PRICING_SETUP_REQUIRED','Checkout pricing is temporarily unavailable. Please try again later.');
        return unavailable(res);
      }
      if(!data||!Array.isArray(data.items)||!Number.isSafeInteger(data.total)||data.total<0||(method==='easypaisa'&&(data.shipping!==0||data.paymentMethod!==method))){
        logger.error('Cart pricing returned an unexpected response');
        return unavailable(res);
      }
      return response(res,200,{...data,paymentMethod:method});
    } catch(error) {
      logger.error('Cart pricing request failed:',error.message);
      if(/database is not configured/.test(error.message))
        return fail(res,503,'PRICING_SETUP_REQUIRED','Checkout pricing is temporarily unavailable. Please try again later.');
      return unavailable(res);
    }
  };
}

