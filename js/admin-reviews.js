/* Reviews are publicly visible on submission. The admin can delete them. */
A.start({ page: "reviews", title: "Reviews" }, async (main) => {
  const { esc, num, icon, date } = A;
  const S = { q: "", product: "", rating: "", sel: new Set() };
  let reviews = [], loading = false, deleting = false, needsRefresh = false;

  main.innerHTML = `<div class="page-head"><div><h1>Reviews</h1><p>Customer reviews publish instantly on product pages and the homepage. Delete inappropriate reviews here.</p></div><div class="head-actions"><button class="btn" id="refresh">Refresh</button></div></div>
    <div class="grid g3 mb" id="kpis"></div>
    <div class="toolbar"><div class="search">${icon("search")}<input class="input" id="q" placeholder="Search reviews" aria-label="Search reviews" /></div><select class="select" id="prod" aria-label="Product"><option value="">All products</option></select>
      <select class="select" id="rate" aria-label="Rating"><option value="">All ratings</option>${[5,4,3,2,1].map(n=>`<option value="${n}">${n} star${n>1?"s":""}</option>`).join("")}</select></div>
    <div id="bulk"></div><div id="list"><div class="card"><div class="card-b"><div class="skel"></div></div></div></div>`;

  const pname = id => A.catalog.byId(id)?.name || "Deleted product";
  const stars = n => `<span class="stars" aria-label="${Number(n)} out of 5">${starsMarkup(n)}</span>`;
  function render() {
    const average = reviews.length ? reviews.reduce((sum,r)=>sum+Number(r.rating),0)/reviews.length : 0;
    A.$("#kpis").innerHTML = `<div class="card kpi"><div class="k-l">Total reviews</div><div class="k-v">${num(reviews.length)}</div></div>
      <div class="card kpi"><div class="k-l">Average rating</div><div class="k-v">${reviews.length ? average.toFixed(1) : "—"}</div><div class="k-d">${reviews.length ? stars(average) : "No reviews yet"}</div></div>
      <div class="card kpi"><div class="k-l">Products reviewed</div><div class="k-v">${num(new Set(reviews.map(r=>r.product_id)).size)}</div></div>`;
    A.$("#prod").innerHTML = '<option value="">All products</option>' + A.catalog.list.map(p=>`<option value="${esc(p.id)}" ${p.id===S.product?"selected":""}>${esc(p.name)}</option>`).join("");
    const q = S.q.toLowerCase().trim();
    const rows = reviews.filter(r=>(!S.product||r.product_id===S.product)&&(!S.rating||Number(r.rating)===+S.rating)&&(!q||`${r.name} ${r.comment} ${pname(r.product_id)}`.toLowerCase().includes(q)));
    const el = A.$("#list");
    const existing = new Set(rows.map(r=>r.id));
    for (const id of S.sel) if (!existing.has(id)) S.sel.delete(id);
    if (!rows.length) {
      el.innerHTML = `<div class="card"><div class="empty">${icon("star")}<h3>No reviews found</h3><p>${reviews.length ? "Try a different filter." : "New customer reviews will appear here automatically."}</p></div></div>`;
      bulk(); return;
    }
    el.innerHTML = `<div class="card">${rows.map(r=>{
      const photo = reviewPhotoURL(r.photo_url);
      return `<div class="rv"><input type="checkbox" class="cb" data-sel="${esc(r.id)}" aria-label="Select review by ${esc(r.name)}" ${S.sel.has(r.id)?"checked":""} style="margin-top:6px" />
        <div class="avatar">${esc(A.initials(r.name))}</div><div class="body"><div><b>${esc(r.name)}</b> <span class="muted">on</span> <b>${esc(pname(r.product_id))}</b></div>
        <div>${stars(r.rating)}</div><p style="overflow-wrap:anywhere;white-space:pre-line;">${esc(r.comment||"")}</p>${photo?`<a href="${esc(photo)}" target="_blank" rel="noopener"><img class="thumb" style="width:72px;height:72px" src="${esc(photo)}" alt="Customer photo" /></a>`:""}
        <div class="meta">${r.source==="admin"?"Previously added by staff":"Customer submission"} · ${esc(date(r.created_at))}</div></div>
        <div class="acts"><button class="btn sm danger" data-del="${esc(r.id)}" ${deleting?"disabled":""}>Delete</button></div></div>`;
    }).join("")}</div>`;
    A.$$("[data-sel]",el).forEach(c=>c.onchange=()=>{c.checked?S.sel.add(c.dataset.sel):S.sel.delete(c.dataset.sel);bulk();});
    A.$$("[data-del]",el).forEach(b=>b.onclick=()=>remove([b.dataset.del]));
    bulk();
  }
  function bulk() {
    const n=S.sel.size, box=A.$("#bulk");
    box.innerHTML=n?`<div class="bulkbar"><span>${n} selected</span><button class="btn sm danger" id="bDel" ${deleting?"disabled":""}>Delete</button><span class="spacer"></span><button class="btn sm" id="bClr">Clear</button></div>`:"";
    if(!n)return;
    A.$("#bDel").onclick=()=>remove([...S.sel]);
    A.$("#bClr").onclick=()=>{S.sel.clear();render();};
  }
  async function refresh() {
    if(loading||deleting){needsRefresh=true;return;}
    loading=true;A.$("#refresh").disabled=true;
    try {
      const [rows]=await Promise.all([loadReviewRows({includeHidden:true}),A.catalog.load()]);
      reviews=[...new Map(rows.map(r=>[r.id,r])).values()];render();
    } catch(e) {
      if(!reviews.length) A.errorPanel(A.$("#list"),e,refresh);
      else A.toast("Unable to refresh reviews: "+e.message,"error");
    } finally {
      loading=false;A.$("#refresh").disabled=false;
      if(needsRefresh&&!deleting){needsRefresh=false;refresh();}
    }
  }
  async function remove(ids) {
    if(deleting || !ids.length)return;
    if(!(await A.confirmBox({title:`Delete ${ids.length} review${ids.length>1?"s":""}?`,message:"This permanently removes the selected feedback from the homepage and product pages.",confirm:"Delete",danger:true})))return;
    if(deleting)return;
    deleting=true;render();
    try {
      // Chunk bulk deletes so the request URL stays manageable.
      for(let i=0;i<ids.length;i+=100){
        const batch=ids.slice(i,i+100);
        const {data,error}=await supabaseClient.from("reviews").delete().in("id",batch).select("id");
        if(error)throw Error(error.message);
        if((data||[]).length!==batch.length)throw Error("Some reviews were already removed or could not be deleted.");
      }
      A.toast(`Deleted ${ids.length} review${ids.length>1?"s":""}`);
    } catch(e){A.toast("Could not delete all selected reviews: "+e.message,"error");}
    finally{deleting=false;S.sel.clear();needsRefresh=false;await refresh();}
  }

  A.$("#refresh").onclick=refresh;
  A.$("#q").oninput=A.debounce(e=>{S.q=e.target.value;render();});
  A.$("#prod").onchange=e=>{S.product=e.target.value;render();};
  A.$("#rate").onchange=e=>{S.rating=e.target.value;render();};
  subscribeToReviews(refresh);
  await refresh();
  setInterval(()=>{if(!document.hidden)refresh();},30000);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh();});
});
