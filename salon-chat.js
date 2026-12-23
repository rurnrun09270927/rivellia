"use strict";
/* Rivellia サロン通信（自動スキットチャット）本体。データは salon-chat-data.js を先に読みます。
   置き場所：サイト内の「RIVELLIA WORLD TIMELINE」枠の上部に切り替えボタンを出し、
   「サロン通信」を選ぶとタイムラインの代わりにチャットが表示されます。
   話題は1日1つ。毎日18時（日本時間）に切り替わります。話題と参加者の山札は週単位で、
   日曜24時（月曜0時）を境に新しい週の山札へ更新されます。 */

/* ===== 決定的ランダム（日付から、全員に同じ結果になります） ===== */
function hashSeed(n){ let x = (n>>>0) || 1; x ^= x<<13; x ^= x>>>17; x ^= x<<5; return x>>>0; }
function rng(seed){ let a = hashSeed(seed); return function(){ a|=0; a=(a+0x6D2B79F5)|0; let t=Math.imul(a^(a>>>15),1|a); t=(t+Math.imul(t^(t>>>7),61|t))^t; return ((t^(t>>>14))>>>0)/4294967296; }; }
function shuffled(arr, seed){ const r=rng(seed); const a=arr.slice(); for(let i=a.length-1;i>0;i--){ const j=Math.floor(r()*(i+1)); const t=a[i]; a[i]=a[j]; a[j]=t; } return a; }

/* ===== 日付（サロンの1日は18時始まり） ===== */
function jstNow(){ return new Date(Date.now() + 9*3600*1000); } // UTCとして読むと日本時間になる
function salonDayOf(dateJst){ return Math.floor((dateJst.getTime() - 18*3600*1000)/86400000); } // その時刻が属する「サロンの日」（始まりの日付の日数）
function salonToday(){ return salonDayOf(jstNow()); }
function dayDate(sd){ return new Date(sd*86400000); } // サロン開始日のカレンダー日付（UTC読み＝日本時間）
function slotDateLabel(sd){
  const d = dayDate(sd);
  const wd = ["日","月","火","水","木","金","土"][d.getUTCDay()];
  return (d.getUTCMonth()+1)+"月"+d.getUTCDate()+"日（"+wd+"） 18時〜翌18時";
}
function weekInfo(sd){
  const wd = dayDate(sd).getUTCDay();       // 0=日曜
  const monIdx = (wd+6)%7;                   // 月曜=0 … 日曜=6
  return { monIdx:monIdx, weekStart: sd - monIdx };
}
function todNow(){
  const h = jstNow().getUTCHours();
  return (h>=20 || h<4) ? "night" : (h<12 ? "morning" : "day");
}

/* ===== 話題と参加者（週の山札から、その日分を引く） ===== */
function topicForDay(sd){
  const w = weekInfo(sd);
  // お客さまからのお題は週に1日だけ登場します
  const guestOffset = Math.floor(rng(77000 + w.weekStart)()*7);
  if(w.monIdx===guestOffset && typeof GUEST_TOPICS!=="undefined" && GUEST_TOPICS.length){
    const gt = GUEST_TOPICS[((Math.floor(w.weekStart/7)%GUEST_TOPICS.length)+GUEST_TOPICS.length)%GUEST_TOPICS.length];
    return { cat:gt.cat, count:3, title:gt.title, guest:gt.from };
  }
  const deck = shuffled(TOPICS.map((_,i)=>i), 4000 + w.weekStart);
  const t = TOPICS[deck[w.monIdx % deck.length]];
  const title = t.titles[((sd % t.titles.length)+t.titles.length)%t.titles.length];
  return { cat:t.cat, count:t.count, title:title };
}
function participantsForDay(sd, topic){
  const w = weekInfo(sd);
  const deck = shuffled(CAST.map(c=>c.id), 6000 + w.weekStart);
  const need = Math.min(topic.count, CAST.length);
  const start = deck.length ? (w.monIdx*2) % deck.length : 0;
  const out = [];
  for(let k=0;k<need;k++) out.push(deck[(start+k)%deck.length]);
  return out.map(id=>byId[id]);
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
  // 配列で複数登録されている場合は、同じ日の中で同じ文を繰り返さない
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
function buildSkit(sd, tod){ /* 新キャラのデビュー：指定した日は、そのキャラが登場する会話を優先して出す */ if(typeof SALON_DEBUT!=="undefined" && SALON_DEBUT && SALON_DEBUT.day===sd){ const dt = TOPICS.find(x=>x.cat===SALON_DEBUT.cat); const dscr = (typeof SCRIPTS!=="undefined" && SCRIPTS[SALON_DEBUT.cat] || [])[SALON_DEBUT.script]; if(dt && dscr){ const dtopic = { cat:dt.cat, title:dt.titles[((sd % dt.titles.length)+dt.titles.length)%dt.titles.length] }; const dbeats = dscr.map(p=>({who:byId[p[0]], text:p[1]})).filter(b=>b.who); const dseen = []; dbeats.forEach(b=>{ if(dseen.indexOf(b.who)===-1) dseen.push(b.who); }); return { topic:dtopic, members:dseen, beats:dbeats }; } }
  const topic = topicForDay(sd);
  // 会話スクリプトがある話題では、流れのある会話そのものを使う
  const scripts = (typeof SCRIPTS!=="undefined" && SCRIPTS[topic.cat]) || null;
  if(scripts && scripts.length){
     
    const sc = scripts[((sd % scripts.length)+scripts.length)%scripts.length];
    const beats = sc.map(p=>({who:byId[p[0]], text:p[1]})).filter(b=>b.who);
    const seen = []; beats.forEach(b=>{ if(seen.indexOf(b.who)===-1) seen.push(b.who); });
    return { topic:topic, members:seen, beats:beats };
  }
  const members = participantsForDay(sd, topic);
  const A = members[0], B = members[1] || members[0], C = members[2], D = members[3];
  const seed = 7000 + sd*13;
  const beats = [];
  const used = new Set();
  const push = (who, text)=>{ if(who && text) beats.push({who:who, text:text}); };
  if(topic.cat==="free"){
    // フリートーク：お題なし。登録済みの「話題への一言」から小さな話題を2つ拾い、途中で話題が移る形にする
    const cats = [];
    members.forEach(m=>{ Object.keys(m.topics||{}).forEach(cat=>{ if(cats.indexOf(cat)===-1) cats.push(cat); }); });
    const shuffledCats = shuffled(cats, seed+21);
    const mini1 = shuffledCats[0], mini2 = shuffledCats[1] || shuffledCats[0];
    const owner1 = members.find(m=>m.topics && m.topics[mini1]) || A;
    const owner2 = members.find(m=>m.topics && m.topics[mini2] && m!==owner1) || members.find(m=>m.topics && m.topics[mini2]) || B;
    push(A, pickLine(A,"greeting_"+tod,seed+1));
    push(B, pickLine(B,"question",seed+2) || pickLine(B,"aizuchi",seed+2));
    push(owner1, topicLine(owner1, mini1, seed+3, used));
    if(C) push(C, pickLine(C,"surprise",seed+4) || pickLine(C,"aizuchi",seed+4));
    push(owner2, topicLine(owner2, mini2, seed+5, used));
    push(owner1, topicLine(owner1, mini1, seed+9, used));
    push(A, pickLine(A,"joy",seed+6) || pickLine(A,"thanks",seed+6));
    if(C) push(C, pickLine(C,"tsukkomi",seed+7) || pickLine(C,"comfort",seed+7));
    push(owner2, topicLine(owner2, mini2, seed+10, used));
    push(B, pickLine(B,"question",seed+11));
    push(owner1, topicLine(owner1, mini1, seed+12, used));
    push(A, pickLine(A,"thanks",seed+13) || pickLine(A,"joy",seed+13));
    push(B, tod==="night" ? pickLine(B,"farewell",seed+8) : pickLine(B,"aizuchi",seed+8));
    return { topic:topic, members:members, beats:beats };
  }
  // 通常の話題：挨拶→それぞれの切り口→問いと答え→もう一歩深く→締め、の長い会話にする
  push(A, pickLine(A,"greeting_"+tod,seed+1));
  push(B, topicLine(B, topic.cat, seed+2, used));
  if(C) push(C, pickLine(C,"aizuchi",seed+3) || topicLine(C, topic.cat, seed+3, used));
  if(C) push(C, topicLine(C, topic.cat, seed+4, used));
  push(A, pickLine(A,"surprise",seed+5) || pickLine(A,"aizuchi",seed+5));
  push(B, pickLine(B,"question",seed+6));
  push(A, topicLine(A, topic.cat, seed+7, used));
  if(D) push(D, topicLine(D, topic.cat, seed+8, used) || pickLine(D,"aizuchi",seed+8));
  push(B, topicLine(B, topic.cat, seed+11, used));
  if(C) push(C, pickLine(C,"question",seed+12));
  push(B, topicLine(B, topic.cat, seed+13, used) || pickLine(B,"aizuchi",seed+13));
  push(A, pickLine(A,"aizuchi",seed+14) || pickLine(A,"surprise",seed+14));
  if(C) push(C, topicLine(C, topic.cat, seed+15, used));
  push(A, pickLine(A,"question",seed+16));
  if(C) push(C, topicLine(C, topic.cat, seed+17, used) || pickLine(C,"comfort",seed+17));
  push(B, pickLine(B,"joy",seed+18) || pickLine(B,"thanks",seed+18));
  push(A, topicLine(A, topic.cat, seed+19, used));
  if(C) push(C, pickLine(C,"joy",seed+20) || pickLine(C,"thanks",seed+20));
  if(D) push(D, pickLine(D,"joy",seed+21) || pickLine(D,"thanks",seed+21));
  push(A, pickLine(A,"thanks",seed+22) || pickLine(A,"joy",seed+22));
  push(B, tod==="night" ? pickLine(B,"farewell",seed+23) : pickLine(B,"aizuchi",seed+23));
  return { topic:topic, members:members, beats:beats };
}

/* ===== 再生とUI（タイムライン枠へ組み込む） ===== */
const $ = id=>document.getElementById(id);
let openState=false, timer=null, currentSlot=null, viewingSlot=null;

function clearTimers(){ if(timer){ clearTimeout(timer); timer=null; } }
function renderHead(sd, skit){
  window.__rvMembers = skit.members;
  $("rvTopic").textContent = skit.topic.title;
  const gc = $("rvGuestCredit");
  if(skit.topic.guest){ gc.style.display=""; gc.textContent = "お客さまからのお題（"+skit.topic.guest+"さんより）"; }
  else { gc.style.display="none"; gc.textContent=""; }
  $("rvSlotLabel").textContent = slotDateLabel(sd);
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
function playSkit(sd, opts){
  opts = opts || {};
  if(!opts.instant) clearTimers();
  const tod = (sd===currentSlot) ? todNow() : "night";
  const skit = buildSkit(sd, tod);
  if(!opts.keepHead) renderHead(sd, skit);
  const body = $("rvBody");
  if(!opts.append) body.innerHTML = "";
  const seg = document.createElement("div"); seg.className = "rv-segment";
  const div = document.createElement("div"); div.className = "rv-divider";
  const span = document.createElement("span");
  span.textContent = "話題：" + skit.topic.title + "（" + slotDateLabel(sd) + "）";
  div.appendChild(span); seg.appendChild(div);
  body.appendChild(seg);
  if(opts.instant){
    skit.beats.forEach(beat=>appendBeat(seg, beat));
    body.scrollTop = body.scrollHeight;
    return seg;
  }
  let i=0;
  const step = ()=>{
    if(!openState) return;
    if(i>=skit.beats.length){
      $("rvFootRight").textContent = "ひと区切りしました";
      timer = setTimeout(()=>{
        if(viewingSlot===null || viewingSlot===sd){
          seg.remove();
          playSkit(sd, {append:true});
        }
      }, 9000);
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
      timer = setTimeout(step, 2100);
    }, 1100 + Math.min(beat.text.length*26, 1400));
  };
  step();
  return seg;
}
function playToday(){
  const sd = currentSlot ?? salonToday();
  $("rvBody").innerHTML = "";
  playSkit(sd, {append:true});
}
function updateCountdown(){
  if(viewingSlot!==null){ $("rvCountdown").textContent=""; return; }
  const sd = currentSlot ?? salonToday();
  const nextMs = (sd+1)*86400000 + 18*3600*1000 - 9*3600*1000; // 次の18時（実時刻）
  const diff = Math.max(0, nextMs - Date.now());
  const h = Math.floor(diff/3600000), m = Math.floor((diff%3600000)/60000);
  $("rvCountdown").textContent = "次の話題まで "+h+"時間"+(m>0?(" "+m+"分"):"");
}
function refreshCurrent(){
  const sd = salonToday();
  if(sd!==currentSlot){
    currentSlot = sd;
    if(openState && viewingSlot===null) playSkit(sd, {append:true});
  }
  if(openState) updateCountdown();
}
function buildArchive(){
  const wrap = $("rvArchive"); wrap.innerHTML="";
  const cur = salonToday();
  for(let back=1; back<=7; back++){
    const sd = cur-back;
    const skit = buildSkit(sd, "night");
    const b = document.createElement("button");
    b.className="rv-arch-item"; b.type="button";
    b.innerHTML = '<span class="t">'+slotDateLabel(sd)+'</span><br>話題：'+skit.topic.title+'<br><span class="m">参加：'+skit.members.map(c=>c.name).join("・")+'</span>';
    b.addEventListener("click", ()=>{
      viewingSlot = sd;
      $("rvArchive").classList.remove("open");
      playSkit(sd);
    });
    wrap.appendChild(b);
  }
}

/* ===== タイムライン枠への組み込みと切り替え ===== */
function initSalonChat(){
  const viewport = document.getElementById("timelineScrollViewport");
  if(!viewport || document.getElementById("rvToggle")) return;
  const frame = viewport.parentElement;
  if(!frame || !frame.parentElement) return;
  const pager = frame.nextElementSibling;

  const bar = document.createElement("div");
  bar.id = "rvToggle";
  bar.innerHTML = '<button type="button" id="rvTabTimeline" class="on">Xタイムライン</button><button type="button" id="rvTabSalon">サロン通信</button>';
  frame.parentElement.insertBefore(bar, frame);

  const wrap = document.createElement("div");
  wrap.id = "rvEmbed";
  wrap.style.display = "none";
  wrap.innerHTML = `<div id="rvChat">
  <div id="rvWindow" class="open">
    <div class="rv-head">
      <div class="rv-head-top">
        <div class="rv-title">RIVELLIA サロン通信<span class="rv-badge" id="rvMode" style="display:none">過去の話題</span></div>
        <div class="rv-head-btns">
          <button class="rv-hbtn" id="rvBtnArchive" type="button">過去の話題</button>
          <button class="rv-hbtn" id="rvBtnNow" type="button" style="display:none">今日の話題へ</button>
        </div>
      </div>
      <div class="rv-topic">今日の話題：<b id="rvTopic"></b></div>
      <div class="rv-meta" id="rvGuestCredit" style="display:none;color:var(--gold2)"></div>
      <div class="rv-meta"><span id="rvSlotLabel"></span><span id="rvCountdown"></span></div>
    </div>
    <div id="rvArchive"></div>
    <div id="rvBody"></div>
    <div class="rv-foot"><span></span><span id="rvFootRight"></span></div>
  </div>
</div>`;
  frame.parentElement.insertBefore(wrap, frame);

  const tabT = $("rvTabTimeline"), tabS = $("rvTabSalon");
  function showSalon(){
    wrap.style.display = "";
    frame.style.display = "none";
    if(pager) pager.style.display = "none";
    tabS.classList.add("on"); tabT.classList.remove("on");
    openState = true; viewingSlot = null;
    playToday();
  }
  function showTimeline(){
    wrap.style.display = "none";
    frame.style.display = "";
    if(pager) pager.style.display = "";
    tabT.classList.add("on"); tabS.classList.remove("on");
    openState = false;
    clearTimers();
  }
  tabS.addEventListener("click", showSalon);
  tabT.addEventListener("click", showTimeline);
  $("rvBtnArchive").addEventListener("click", ()=>{
    const a=$("rvArchive");
    if(!a.classList.contains("open")) buildArchive();
    a.classList.toggle("open");
  });
  $("rvBtnNow").addEventListener("click", ()=>{
    viewingSlot=null;
    playToday();
  });

  currentSlot = salonToday();
  setInterval(refreshCurrent, 30000);
}
if(document.readyState==="loading") document.addEventListener("DOMContentLoaded", initSalonChat);
else initSalonChat();
