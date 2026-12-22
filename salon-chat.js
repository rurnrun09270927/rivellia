
"use strict";
/* Rivellia サロン通信（自動スキットチャット）本体。データは salon-chat-data.js を先に読みます。 */
/* チャット窓の部品をページの右下へ差し込む */
(function(){
  var host = document.createElement("div");
  host.innerHTML = `<div id="rvChat">
  <div id="rvTeaser"><div class="who" id="rvTeaserWho"></div><div id="rvTeaserText"></div></div>
  <div id="rvWindow">
    <div class="rv-head">
      <div class="rv-head-top">
        <div class="rv-title">RIVELLIA サロン通信<span class="rv-badge" id="rvMode" style="display:none">過去の話題</span></div>
        <div class="rv-head-btns">
          <button class="rv-hbtn" id="rvBtnArchive" type="button">過去の話題</button>
          <button class="rv-hbtn" id="rvBtnNow" type="button" style="display:none">今の話題へ</button>
          <button class="rv-hbtn" id="rvBtnClose" type="button">閉じる</button>
        </div>
      </div>
      <div class="rv-topic">話題：<b id="rvTopic"></b></div>
      <div class="rv-meta" id="rvGuestCredit" style="display:none;color:var(--gold2)"></div>
      <div class="rv-meta"><span id="rvSlotLabel"></span><span id="rvCountdown"></span></div>
    </div>
    <div id="rvArchive"></div>
    <div id="rvBody"></div>
    <div id="rvGuestBar">
      <div class="row">
        <input id="rvGuestName" type="text" maxlength="20" placeholder="お客さまのお名前（任意）">
        <button class="rv-gbtn" id="rvBtnJoin" type="button">サロンに入る</button>
      </div>
      <div class="row">
        <input id="rvQuestion" type="text" maxlength="100" placeholder="サイトやイベントへの質問をどうぞ">
        <button class="rv-gbtn" id="rvBtnAsk" type="button">質問する</button>
      </div>
      <div class="rv-gnote">お名前と質問は、この端末の中だけのものです。外へは送信されません。</div>
    </div>
    <div class="rv-foot"><span>キャラ同士が勝手にお話ししています</span><span id="rvFootRight"></span></div>
  </div>
  <button id="rvFab" type="button" aria-label="サロン通信を開く"><span class="initial">ル</span><span class="label">SALON</span><span class="dot" id="rvDot"></span></button>
</div>`;
  document.body.appendChild(host.firstElementChild);
})();

/* ===== 決定的ランダム（日付と時間帯から、全員に同じ結果になります） ===== */
function hashSeed(n){ let x = (n>>>0) || 1; x ^= x<<13; x ^= x>>>17; x ^= x<<5; return x>>>0; }
function rng(seed){ let a = hashSeed(seed); return function(){ a|=0; a=(a+0x6D2B79F5)|0; let t=Math.imul(a^(a>>>15),1|a); t=(t+Math.imul(t^(t>>>7),61|t))^t; return ((t^(t>>>14))>>>0)/4294967296; }; }
function shuffled(arr, seed){ const r=rng(seed); const a=arr.slice(); for(let i=a.length-1;i>0;i--){ const j=Math.floor(r()*(i+1)); const t=a[i]; a[i]=a[j]; a[j]=t; } return a; }

const SLOT_MS = 4*3600*1000;
function jstNow(){ return new Date(Date.now() + 9*3600*1000); } // UTCとして読む
function globalSlotOf(dateJst){ const day = Math.floor(dateJst.getTime()/86400000); return day*6 + Math.floor(dateJst.getUTCHours()/4); }
function slotDateLabel(gs){
  const day = Math.floor(gs/6), s = gs%6;
  const d = new Date(day*86400000);
  const wd = ["日","月","火","水","木","金","土"][d.getUTCDay()];
  return (d.getUTCMonth()+1)+"月"+d.getUTCDate()+"日（"+wd+"） "+(s*4)+"〜"+(s*4+4)+"時";
}
/* 話題：18枠（TOPICS×一部繰り返しではなく、山札1周=TOPICS数）で1周。周ごとにタイトルが変わります */
const CYCLE = TOPICS.length;
function topicForSlot(gs){
  const day = Math.floor(gs/6);
  const guestSlot = day*6 + Math.floor(rng(31000+day)()*6);
  if(gs===guestSlot && GUEST_TOPICS.length){
    const gt = GUEST_TOPICS[((day%GUEST_TOPICS.length)+GUEST_TOPICS.length)%GUEST_TOPICS.length];
    return { cat:gt.cat, count:3, title:gt.title, cycle:-1, guest:gt.from };
  }
  const cycle = Math.floor(gs/CYCLE), pos = ((gs%CYCLE)+CYCLE)%CYCLE;
  const deck = shuffled(TOPICS.map((_,i)=>i), 1000+cycle);
  const hour = (((gs%6)+6)%6)*4;
  let tIdx = deck[pos];
  for(let k=0;k<CYCLE;k++){ const cand = TOPICS[deck[(pos+k)%CYCLE]]; if(!cand.hours || cand.hours.indexOf(hour)!==-1){ tIdx = deck[(pos+k)%CYCLE]; break; } }
  const t = TOPICS[tIdx];
  const r = rng(5000+tIdx*131);
  // 周が変わるたびに必ず別の題名へ進む（前の周と同じ題名を繰り返さない）
  const title = t.titles[(Math.floor(r()*t.titles.length)+cycle)%t.titles.length];
  return { cat:t.cat, count:t.count, title:title, cycle:cycle };
}
/* 参加者：話題の山札と同じ周期でアンカーし、山札（シャッフルした全員）から順に必要人数ずつ使います */
function participantsForSlot(gs){
  const anchor = gs - (((gs%CYCLE)+CYCLE)%CYCLE);
  let deck = [], deckNo = 0;
  const nextDeck = ()=>{ deck = shuffled(CAST.map(c=>c.id), 9000+anchor+deckNo*77); deckNo++; };
  nextDeck();
  let result = [];
  for(let s=anchor; s<=gs; s++){
    const need = Math.min(topicForSlot(s).count, CAST.length); // 登録人数より多くは出さない（同じ人の重複防止）
    result = [];
    for(let k=0;k<need;k++){
      if(deck.length===0) nextDeck();
      let idx = deck.findIndex(id=>result.indexOf(id)===-1);
      if(idx===-1){ nextDeck(); idx = deck.findIndex(id=>result.indexOf(id)===-1); }
      result.push(deck.splice(idx,1)[0]); // 同じ回に同じ人が重ならないようにする
    }
  }
  return result.map(id=>byId[id]);
}

/* ===== スキットの組み立て（登録セリフをそのまま使います） ===== */
function pickLine(cast, scene, seed){
  let arr = (cast.lines && cast.lines[scene]) || [];
  if(!arr.length && scene.indexOf("greeting_")===0) arr = (cast.lines && cast.lines["greeting"]) || [];
  if(!arr.length) return null;
  return arr[Math.floor(rng(seed)()*arr.length) % arr.length];
}
function topicLine(cast, cat, seed, used){
  // 本人が登録した一言だけを使う。空欄の話題では、そのキャラは無理にしゃべらない
  // （こちらで勝手にセリフを作らない、という決めごとのため）
  // 配列で複数登録されている場合は、同じ回の中で同じ文を繰り返さない
  const v = cast.topics && cast.topics[cat];
  if(!v) return null;
  if(!Array.isArray(v)) return v;
  const order = shuffled(v.map((_,i)=>i), seed);
  for(const i of order){
    const t = v[i];
    if(!used || !used.has(t)){ if(used) used.add(t); return t; }
  }
  return v[0];
}
function todOf(gs){ const h=(((gs%6)+6)%6)*4; return (h===20||h===0)?"night":(h===12||h===16)?"day":"morning"; }
function buildSkit(gs){
  const topic = topicForSlot(gs);
  const members = participantsForSlot(gs);
  const A = members[0], B = members[1] || members[0], C = members[2], D = members[3];
  const seed = 7000+gs;
  const beats = [];
  const used = new Set();
  const push = (who, text)=>{ if(who && text) beats.push({who:who, text:text}); };
  if(topic.cat==="free"){
    // フリートーク：お題なし。登録済みの「話題への一言」の中から小さな話題を2つ拾い、途中で話題が移る形にする
    const cats = [];
    members.forEach(m=>{ Object.keys(m.topics||{}).forEach(cat=>{ if(cats.indexOf(cat)===-1) cats.push(cat); }); });
    const shuffledCats = shuffled(cats, seed+21);
    const mini1 = shuffledCats[0], mini2 = shuffledCats[1] || shuffledCats[0];
    const owner1 = members.find(m=>m.topics && m.topics[mini1]) || A;
    const owner2 = members.find(m=>m.topics && m.topics[mini2] && m!==owner1) || members.find(m=>m.topics && m.topics[mini2]) || B;
    push(A, pickLine(A,"greeting_"+todOf(gs),seed+1));
    push(B, pickLine(B,"question",seed+2) || pickLine(B,"aizuchi",seed+2));
    push(owner1, topicLine(owner1, mini1, seed+3, used));
    if(C) push(C, pickLine(C,"surprise",seed+4) || pickLine(C,"aizuchi",seed+4));
    push(owner2, topicLine(owner2, mini2, seed+5, used));
    push(A, pickLine(A,"joy",seed+6) || pickLine(A,"thanks",seed+6));
    if(C) push(C, pickLine(C,"tsukkomi",seed+7) || pickLine(C,"comfort",seed+7));
    push(B, todOf(gs)==="night" ? pickLine(B,"farewell",seed+8) : pickLine(B,"aizuchi",seed+8));
    return { topic:topic, members:members, beats:beats };
  }
  push(A, pickLine(A,"greeting_"+todOf(gs),seed+1));
  push(B, topicLine(B, topic.cat, seed+2, used));
  if(C) push(C, pickLine(C,"aizuchi",seed+3) || topicLine(C, topic.cat, seed+3, used));
  if(C) push(C, topicLine(C, topic.cat, seed+4, used));
  push(A, pickLine(A,"surprise",seed+5) || pickLine(A,"aizuchi",seed+5));
  push(B, pickLine(B,"question",seed+6));
  push(A, topicLine(A, topic.cat, seed+7, used));
  push(B, topicLine(B, topic.cat, seed+11, used));
  if(C) push(C, topicLine(C, topic.cat, seed+12, used) || pickLine(C,"question",seed+12));
  if(D) push(D, pickLine(D,"joy",seed+8) || topicLine(D, topic.cat, seed+8, used));
  if(C) push(C, pickLine(C,"joy",seed+9) || pickLine(C,"thanks",seed+9));
  push(B, todOf(gs)==="night" ? pickLine(B,"farewell",seed+10) : pickLine(B,"aizuchi",seed+10));
  return { topic:topic, members:members, beats:beats };
}

/* ===== 再生とUI ===== */
const $ = id=>document.getElementById(id);
let openState=false, timer=null, currentSlot=null, viewingSlot=null, teaserTimer=null;

function clearTimers(){ if(timer){ clearTimeout(timer); timer=null; } }
function renderHead(gs, skit){
  window.__rvMembers = skit.members;
  $("rvTopic").textContent = skit.topic.title;
  const gc = $("rvGuestCredit");
  if(skit.topic.guest){ gc.style.display=""; gc.textContent = "お客さまからのお題（"+skit.topic.guest+"さんより）"; }
  else { gc.style.display="none"; gc.textContent=""; }
  $("rvSlotLabel").textContent = slotDateLabel(gs);
  const isPast = viewingSlot!==null && viewingSlot!==currentSlot;
  $("rvMode").style.display = isPast ? "" : "none";
  $("rvBtnNow").style.display = isPast ? "" : "none";
}
function avInner(c){ if(c.image){ const t=c.thumb||{x:50,y:50,s:100}; return '<img src="'+c.image+'" alt="" style="object-position:'+t.x+'% '+t.y+'%;transform:scale('+((t.s||100)/100)+');transform-origin:'+t.x+'% '+t.y+'%">'; } return c.initial; }
function appendBeat(seg, beat){
  const m = document.createElement("div"); m.className="rv-msg";
  m.innerHTML = '<span class="rv-av" style="background:'+beat.who.color+'">'+avInner(beat.who)+'</span><div class="rv-bub"><div class="rv-name">'+beat.who.name+'</div><div class="rv-text"></div></div>';
  m.querySelector(".rv-text").textContent = beat.text;
  seg.appendChild(m);
}
function playSkit(gs, opts){
  opts = opts || {};
  if(!opts.instant) clearTimers();
  const skit = buildSkit(gs);
  if(!opts.keepHead) renderHead(gs, skit);
  const body = $("rvBody");
  if(!opts.append) body.innerHTML = "";
  const seg = document.createElement("div"); seg.className = "rv-segment";
  const div = document.createElement("div"); div.className = "rv-divider";
  const span = document.createElement("span");
  span.textContent = "話題：" + skit.topic.title + "（" + slotDateLabel(gs) + "）";
  div.appendChild(span); seg.appendChild(div);
  body.appendChild(seg);
  if(opts.instant){
    skit.beats.forEach(beat=>appendBeat(seg, beat));
    return seg;
  }
  let i=0;
  const step = ()=>{
    if(!openState) return;
    if(i>=skit.beats.length){
      $("rvFootRight").textContent = "ひと区切りしました";
      timer = setTimeout(()=>{
        if(viewingSlot===null || viewingSlot===gs){
          seg.remove(); // 今日の前の話題は残したまま、今の回だけ繰り返す
          playSkit(gs, {append:true});
        }
      }, 7000);
      return;
    }
    const beat = skit.beats[i]; i++;
    const ty = document.createElement("div");
    ty.className="rv-typing";
    ty.innerHTML = beat.who.name+' が入力中 <span class="rv-dots"><i></i><i></i><i></i></span>';
    seg.appendChild(ty); body.scrollTop = body.scrollHeight;
    timer = setTimeout(()=>{
      ty.remove();
      appendBeat(seg, beat);
      body.scrollTop = body.scrollHeight;
      $("rvFootRight").textContent = "";
      timer = setTimeout(step, 1900);
    }, 1000 + Math.min(beat.text.length*22, 1100));
  };
  step();
  return seg;
}
/* 今日の分はチャット内に残す：開いたときに今日の前の話題を上に並べ、今の話題から流す */
function playToday(){
  const gs = currentSlot ?? globalSlotOf(jstNow());
  const body = $("rvBody");
  body.innerHTML = "";
  const dayStart = Math.floor(gs/6)*6;
  for(let s=dayStart; s<gs; s++) playSkit(s, {append:true, instant:true, keepHead:true});
  const seg = playSkit(gs, {append:true});
  body.scrollTop = Math.max(0, seg.offsetTop - 12);
}
function updateCountdown(){
  if(viewingSlot!==null){ $("rvCountdown").textContent=""; return; }
  const now = Date.now();
  const next = (Math.floor(now/SLOT_MS)+1)*SLOT_MS;
  const diff = next-now;
  const h = Math.floor(diff/3600000), m = Math.floor((diff%3600000)/60000);
  $("rvCountdown").textContent = "次の話題まで "+h+"時間"+(m>0?(" "+m+"分"):"");
}
function refreshCurrent(){
  const gs = globalSlotOf(jstNow());
  if(gs!==currentSlot){
    const newDay = Math.floor(gs/6) !== Math.floor((currentSlot ?? gs)/6);
    currentSlot=gs;
    if(openState && viewingSlot===null){
      if(newDay) playToday();
      else playSkit(gs, {append:true}); // 前の話題は消さず、区切りを入れて続ける
    }
  }
  updateCountdown();
}
function buildArchive(){
  const wrap = $("rvArchive"); wrap.innerHTML="";
  const cur = globalSlotOf(jstNow());
  for(let back=1; back<=42; back++){
    const gs = cur-back;
    const skit = buildSkit(gs);
    const b = document.createElement("button");
    b.className="rv-arch-item"; b.type="button";
    b.innerHTML = '<span class="t">'+slotDateLabel(gs)+'</span><br>話題：'+skit.topic.title+'<br><span class="m">参加：'+skit.members.map(c=>c.name).join("・")+'</span>';
    b.addEventListener("click", ()=>{
      viewingSlot = gs;
      $("rvArchive").classList.remove("open");
      playSkit(gs);
    });
    wrap.appendChild(b);
  }
}
$("rvFab").addEventListener("click", ()=>{
  openState = !openState;
  $("rvWindow").classList.toggle("open", openState);
  $("rvTeaser").style.display="none"; $("rvDot").style.display="none";
  if(openState){ viewingSlot=null; playToday(); }
  else clearTimers();
});
$("rvBtnClose").addEventListener("click", ()=>{ $("rvFab").click(); });
$("rvBtnArchive").addEventListener("click", ()=>{
  const a=$("rvArchive");
  if(!a.classList.contains("open")) buildArchive();
  a.classList.toggle("open");
});
$("rvBtnNow").addEventListener("click", ()=>{
  viewingSlot=null;
  playToday();
});
/* ===== お客さま参加（この端末の中だけ・送信なし） ===== */
let guestName = "", guestReplyIdx = 0;
function guestDisplayName(){ return guestName || "お客さま"; }
function appendGuestBeat(text){
  const body = $("rvBody");
  const m = document.createElement("div"); m.className="rv-msg guest";
  m.innerHTML = '<span class="rv-av" style="background:#5a5348">客</span><div class="rv-bub"><div class="rv-name"></div><div class="rv-text"></div></div>';
  m.querySelector(".rv-name").textContent = guestDisplayName();
  m.querySelector(".rv-text").textContent = text;
  body.appendChild(m); body.scrollTop = body.scrollHeight;
}
function appendSystemNote(text){
  const body = $("rvBody");
  const d = document.createElement("div"); d.className="rv-divider";
  const s = document.createElement("span"); s.textContent = text; d.appendChild(s);
  body.appendChild(d); body.scrollTop = body.scrollHeight;
}
function castReply(scene, seed){
  const members = window.__rvMembers && window.__rvMembers.length ? window.__rvMembers : CAST;
  const order = members.slice(guestReplyIdx % members.length).concat(members.slice(0, guestReplyIdx % members.length));
  guestReplyIdx++;
  const fallbacks = { guest_clap:["guest_clap","thanks"], guest_praise:["guest_praise","shy","thanks"], guest_gift:["guest_gift","joy","thanks"], guest_call:["guest_call","greeting"] };
  const scenes = fallbacks[scene] || [scene];
  for(const who of order){
    for(const sc of scenes){
      const line = pickLine(who, sc, seed + who.id.length);
      if(line){
        const body = $("rvBody");
        const ty = document.createElement("div"); ty.className="rv-typing";
        ty.innerHTML = who.name+' が入力中 <span class="rv-dots"><i></i><i></i><i></i></span>';
        body.appendChild(ty); body.scrollTop = body.scrollHeight;
        setTimeout(()=>{ ty.remove(); appendBeat(body, {who:who, text:line}); body.scrollTop = body.scrollHeight; }, 1100);
        return;
      }
    }
  }
}
$("rvBtnJoin").addEventListener("click", ()=>{
  guestName = $("rvGuestName").value.trim();
  appendSystemNote(guestDisplayName()+"さんがサロンに来ました");
  castReply("guest_call", Date.now() % 100000);
});
function askQuestion(){
  const inp = $("rvQuestion"); const q = inp.value.trim(); if(!q) return; inp.value = "";
  appendGuestBeat(q);
  let best = null, bestLen = 0;
  FAQ.forEach(e=>{ e.keys.forEach(k=>{ if(q.indexOf(k)!==-1 && k.length>bestLen){ best = e; bestLen = k.length; } }); });
  const answer = best ? best.answer : FAQ_FALLBACK;
  const who = (best && best.by && byId[best.by]) || CAST[0];
  const body = $("rvBody");
  const ty = document.createElement("div"); ty.className = "rv-typing";
  ty.innerHTML = who.name + ' が入力中 <span class="rv-dots"><i></i><i></i><i></i></span>';
  body.appendChild(ty); body.scrollTop = body.scrollHeight;
  setTimeout(()=>{ ty.remove(); appendBeat(body, {who:who, text:answer}); body.scrollTop = body.scrollHeight; }, 1100);
}
$("rvBtnAsk").addEventListener("click", askQuestion);
$("rvQuestion").addEventListener("keydown", e=>{ if(e.key==="Enter") askQuestion(); });
$("rvTeaser").addEventListener("click", ()=>{ if(!openState) $("rvFab").click(); });

function scheduleTeaser(){
  const show = ()=>{
    if(openState) return;
    const gs = globalSlotOf(jstNow());
    const skit = buildSkit(gs);
    const first = skit.beats[0];
    if(first){
      $("rvTeaserWho").textContent = first.who.name+"（"+first.who.faction+"）";
      $("rvTeaserText").textContent = first.text;
      $("rvTeaser").style.display="block";
      $("rvDot").style.display="block";
      setTimeout(()=>{ $("rvTeaser").style.display="none"; }, 9000);
    }
  };
  teaserTimer = setTimeout(show, 3500);
}
currentSlot = globalSlotOf(jstNow());
refreshCurrent();
setInterval(refreshCurrent, 30000);
scheduleTeaser();
