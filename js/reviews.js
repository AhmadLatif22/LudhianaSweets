/* Public reviews are published on submission. Only store admins may delete them.
   Photo uploads are disabled; existing safe photo URLs can still be displayed. */
const reviewEscape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function starsMarkup(rating){const n=Math.max(0,Math.min(5,Math.round(Number(rating)||0)));return '★'.repeat(n)+'☆'.repeat(5-n);}
function reviewPhotoURL(value){
  if (!value) return "";
  try { const url = new URL(value, document.baseURI); return ['https:', 'http:'].includes(url.protocol) ? url.href : ""; }
  catch { return ""; }
}
function renderStarPickerHTML(id, initial=5){return `<div class="review-star-picker" id="${reviewEscape(id)}" role="group" aria-label="Rate from one to five stars">${[1,2,3,4,5].map(x=>`<button type="button" data-rating="${x}" aria-label="${x} stars" aria-pressed="${x===initial}">${x<=initial?'★':'☆'}</button>`).join('')}</div>`;}
function setStarPicker(id,rating){const el=document.getElementById(id);if(!el)return;el.querySelectorAll('[data-rating]').forEach(b=>{const n=Number(b.dataset.rating);b.textContent=n<=rating?'★':'☆';b.setAttribute('aria-pressed',String(n===rating));});}
function attachStarPicker(id,callback){const el=document.getElementById(id);if(!el)return;el.addEventListener('click',e=>{const btn=e.target.closest('[data-rating]');if(!btn)return;const rating=Number(btn.dataset.rating);setStarPicker(id,rating);callback(rating);});}

const REVIEW_FIELDS = 'id,product_id,name,rating,comment,photo_url,created_at';
async function loadReviewRows({productId, includeHidden=false}={}){
  if(!isDatabaseConnected())throw Error('Reviews are unavailable');
  const rows=[], pageSize=250;
  // A stable ordering and pagination ensure every review is included, not just the first page.
  for(let offset=0;;offset+=pageSize){
    let query=supabaseClient.from('reviews').select(includeHidden ? REVIEW_FIELDS+',source,approved' : REVIEW_FIELDS);
    if(!includeHidden)query=query.eq('approved',true);
    if(productId!=null)query=query.eq('product_id',productId);
    const {data,error}=await query.order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+pageSize-1);
    if(error)throw Error(error.message);
    rows.push(...(data||[]));
    if(!data||data.length<pageSize)break;
  }
  return rows;
}
function loadReviewsForProduct(productId){return loadReviewRows({productId});}
async function submitReview({productId,name,rating,comment,photoFile}){
  if(!isDatabaseConnected())return {ok:false,reason:'offline'};
  if(photoFile)return {ok:false,reason:'Photo uploads are temporarily unavailable'};
  if(typeof name!=='string'||name.trim().length<2||name.trim().length>100||typeof comment!=='string'||comment.trim().length<10||comment.trim().length>2000||!Number.isInteger(rating)||rating<1||rating>5)return {ok:false,reason:'Enter a name and a review of at least 10 characters'};
  try {
    const {data,error}=await supabaseClient.from('reviews').insert({product_id:productId,name:name.trim(),comment:comment.trim(),rating,approved:true,source:'customer'}).select(REVIEW_FIELDS).single();
    return error?{ok:false,reason:error.message}:{ok:true,review:data};
  } catch { return {ok:false,reason:'offline'}; }
}
function subscribeToReviews(callback){
  if(!isDatabaseConnected())return null;
  // Subscribe without a product filter so DELETE events can trigger reloads too.
  return supabaseClient.channel('store-reviews').on('postgres_changes',{event:'*',schema:'public',table:'reviews'},callback).subscribe();
}
