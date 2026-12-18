import {response,db} from './_lib/server.js';
export default async function handler(req,res) {
  if(req.method!=='GET')return response(res,405,{error:'Method not allowed'});
  let easypaisa=false;
  try{const {data,error}=await db().rpc('store_prepaid_available');easypaisa=!error&&data===true;}catch{}
  return response(res,200,{cod:true,easypaisa,card:false,jazzcash:false});
}
