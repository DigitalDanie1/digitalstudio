/* FIELDNOTE - 사이드바 '플랫폼' 항목 순서 바꾸기 (drop-in).
   마우스: 항목을 위아래로 끌기. 터치: 꾹 누른 뒤 끌기. 순서는 이 브라우저 localStorage 'fieldnote-nav-order' 에 저장.
   '플랫폼' 글자 옆 ↺ = 원래 순서로. */
(function(){
  const KEY='fieldnote-nav-order';
  const css=document.createElement('style');
  css.textContent=`
#sidebar nav .pf-nav{touch-action:pan-y;user-select:none;-webkit-user-select:none}
#sidebar nav .pf-nav.nav-dragging{opacity:.92;background:color-mix(in srgb,var(--pc) 22%,#14171c);box-shadow:0 6px 18px rgba(0,0,0,.45),inset 3px 0 0 var(--pc);position:relative;z-index:2;cursor:grabbing}
#sidebar nav.nav-sorting .pf-nav{transition:transform .12s}
body.nav-sorting-body,body.nav-sorting-body *{cursor:grabbing!important}
#sidebar .nav-label .nav-order-reset{margin-left:6px;border:0;background:none;color:#626c78;font-size:12px;cursor:pointer;padding:0 4px;visibility:hidden;letter-spacing:0}
#sidebar .nav-label:hover .nav-order-reset.on{visibility:visible}
#sidebar .nav-label .nav-order-reset:hover{color:#eceef2}
@media (hover:none){#sidebar .nav-label .nav-order-reset.on{visibility:visible}}`;
  document.head.appendChild(css);

  const keyOf=b=>b.dataset.view||(b.dataset.fxvSide?'effects':b.dataset.stkSide?'stickman':b.dataset.ytfSide?'ytformula':b.textContent.trim());
  const nav=()=>document.querySelector('#sidebar nav');
  const items=()=>[...document.querySelectorAll('#sidebar nav .pf-nav')];
  const load=()=>{try{const a=JSON.parse(localStorage.getItem(KEY)||'null');return Array.isArray(a)?a:null}catch(e){return null}};
  const save=()=>{localStorage.setItem(KEY,JSON.stringify(items().map(keyOf)));syncReset()};

  function apply(){
    const order=load(),list=items();if(!order||list.length<2)return;
    const rank=new Map(order.map((k,i)=>[k,i]));
    const known=list.filter(b=>rank.has(keyOf(b))).sort((a,b)=>rank.get(keyOf(a))-rank.get(keyOf(b)));
    let q=0;const want=list.map(b=>rank.has(keyOf(b))?known[q++]:b);
    if(want.every((b,i)=>b===list[i]))return;
    const first=list[0].previousElementSibling;
    let prev=first;want.forEach(b=>{if(prev.nextElementSibling!==b)prev.after(b);prev=b});
  }

  function syncReset(){
    const label=[...document.querySelectorAll('#sidebar .nav-label')].find(l=>l.textContent.includes('플랫폼'));
    if(!label)return;
    let r=label.querySelector('.nav-order-reset');
    if(!r){
      r=document.createElement('button');r.type='button';r.className='nav-order-reset';r.textContent='↺';r.title='원래 순서로';
      r.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();localStorage.removeItem(KEY);location.reload()});
      label.appendChild(r);label.title='항목을 끌어서 순서를 바꿀 수 있어요';
    }
    r.classList.toggle('on',!!load());
  }

  /* ---- drag ---- */
  let drag=null,suppressClick=false;
  window.addEventListener('click',e=>{if(suppressClick){suppressClick=false;e.preventDefault();e.stopPropagation()}},true);

  document.addEventListener('pointerdown',e=>{
    const b=e.target.closest('#sidebar nav .pf-nav');
    if(!b||e.button!==0)return;
    drag={b,id:e.pointerId,y0:e.clientY,on:false,touch:e.pointerType!=='mouse',timer:0};
    if(drag.touch)drag.timer=setTimeout(()=>{if(drag&&!drag.on)start()},350);
  });

  function start(){
    drag.on=true;drag.b.classList.add('nav-dragging');nav().classList.add('nav-sorting');document.body.classList.add('nav-sorting-body');
    try{drag.b.setPointerCapture(drag.id)}catch(e){}
    if(navigator.vibrate&&drag.touch)navigator.vibrate(10);
  }

  document.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return;
    if(!drag.on){
      if(drag.touch){if(Math.abs(e.clientY-drag.y0)>8){clearTimeout(drag.timer);drag=null}return}
      if(Math.abs(e.clientY-drag.y0)<5)return;
      start();
    }
    e.preventDefault();
    const b=drag.b,others=items().filter(x=>x!==b);
    for(const o of others){
      const r=o.getBoundingClientRect(),mid=r.top+r.height/2;
      if(e.clientY<mid&&o.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING){o.before(b);break}
      if(e.clientY>mid&&o.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_PRECEDING){
        const next=others.find(x=>x.getBoundingClientRect().top>r.top&&e.clientY>x.getBoundingClientRect().top+x.offsetHeight/2);
        if(!next){o.after(b);break}
      }
    }
  },{passive:false});

  document.addEventListener('touchmove',e=>{if(drag&&drag.on)e.preventDefault()},{passive:false});

  function end(e){
    if(!drag||(e&&e.pointerId!==drag.id))return;
    clearTimeout(drag.timer);
    if(drag.on){
      drag.b.classList.remove('nav-dragging');nav().classList.remove('nav-sorting');document.body.classList.remove('nav-sorting-body');
      suppressClick=true;setTimeout(()=>{suppressClick=false},400);
      save();
    }
    drag=null;
  }
  document.addEventListener('pointerup',end);
  document.addEventListener('pointercancel',end);
  document.addEventListener('contextmenu',e=>{if(drag&&drag.touch)e.preventDefault()});

  /* 다른 스크립트가 항목을 나중에 붙여도 저장된 순서 유지 */
  let pending=false;
  new MutationObserver(()=>{if(pending||(drag&&drag.on))return;pending=true;requestAnimationFrame(()=>{pending=false;apply();syncReset()})})
    .observe(document.getElementById('sidebar')||document.body,{childList:true,subtree:true});
  apply();syncReset();
})();
