// js/rooms.js  联机房间：2 到 10 个真人，每人选一个角色，再加人机凑人数。各打各的，或者分成 2 到 5 队（每队最多 10 个角色，全场最多 20 个）。
// 选了谁只有自己和服务器知道，开打那一刻才公开。房间可以公开（别人能搜到、能快速匹配进来）或只凭房间码进。
// 两种打法：自动对战（选完看结果）和自己操控（每个人操控自己的角色，人机归电脑）。
// 服务器不算战斗：它发同一个随机种子，操控模式再按每秒 15 拍把所有人的操作发给每台设备，各算各的，算出来是同一场。
// 操控模式能直连就直连（js/direct.js），由房主的设备定节拍；连不上就由服务器定。
const ROOMS={
  url:'https://ctd-rooms.larryzhong.workers.dev',
  ws:null, n:0, room:null, pick:null, msg:'', list:null, timer:null, autoEnd:0, wantPub:true, wantMode:'auto', q:'', busy:false,
  cus:'bal', from:null, fairNo:0, fairPct:'', fairTxt:'',      // 房间里自制角色的规则：bal 强制平衡、off 不能用、free 不限制；from 是平衡前的原版编号
  // 正在打的这一局（挂在 ONLINE.drv 上，引擎按这几个名字来问）
  INTRO:5, num:0, live:null, turns:[], step:0, sender:null, lastIn:'', sent:false,
  want:0, hold:new Map(), log:[], z:0,                          // want：等第几拍；hold：先到了的后面几拍；log：收过的拍子，服务器接管时可能要问；z：我的第几次操作
  aim:null, fill:0,                                             // aim：正在给哪一队挑人机（各打各的是 0），null 就是在挑自己的角色
  ver(){ return '9.'+ONLINE.ver()+'.'+statKey()+'.'+TEAMBAL.ver; },          // 版本和数值不一样的人不会进到同一间房
  men(){ return this.live.men===undefined ? this.live.ids.length : this.live.men; },      // 前几个是真人，后面的是人机
  no(i){ return this.live.order ? this.live.order[i-1] : i; },                              // 场上第几个真人 → 他在房间里是几号
  teams(){ return Array.isArray(this.live.teams) ? this.live.teams : null; },      // 引擎来问：每个角色在哪一队；各打各的是 null
  // 这间房能选的人：房主禁用的不算，自己平时禁用的不影响
  pool(){ return activeRoster(new Set(this.room && this.room.ban || [])).filter(c=>!c.remote && (!c.custom || this.cus!=='off')); },
  $(id){ return document.getElementById(id); },
  say(zh,en){ this.msg=L(zh,en); this.draw(); },
  async api(path, body){ const r=await fetch(this.url+path, body ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)} : {}); const j=await r.json().catch(()=>({})); if(!r.ok) throw new Error(j.error||('HTTP '+r.status)); return j; },
  async open(){ this.$('roompanel').style.display='flex'; this.draw(); this.refresh(); },
  close(){ this.leave(); this.$('roompanel').style.display='none'; },
  async refresh(){ if(this.ws) return; try{ this.list=(await this.api('/rooms?ver='+encodeURIComponent(this.ver()))).rooms; }catch(e){ this.list=null; this.msg=L('连不上房间服务器，检查一下网络','Cannot reach the room server; check your connection'); } this.draw(); },
  async go(path){ if(this.busy) return; this.busy=true; this.say('正在连接…','Connecting…');
    try{ const r=await this.api(path, {ver:this.ver(), mode:this.wantMode, pub:this.wantPub}); this.join(r.code); }
    catch(e){ this.busy=false; if(e.message==='slow down') this.say('开得太频繁了，过几分钟再试','Too many rooms opened; try again in a few minutes'); else this.say('连不上房间服务器，检查一下网络','Cannot reach the room server; check your connection'); } },
  join(code){ code=String(code||'').trim().toUpperCase(); if(!/^[A-Z0-9]{5}$/.test(code)){ this.busy=false; this.say('房间码是 5 位字母、数字','A room code is 5 letters or digits'); return; }
    this.drop(); this.busy=true; const ws=new WebSocket(this.url.replace(/^http/,'ws')+'/ws/'+code+'?ver='+encodeURIComponent(this.ver())); this.ws=ws; this.pick=null; this.room=null; this.msg='';
    ws.onmessage=e=>{ if(this.ws!==ws) return; let m=null; try{ m=JSON.parse(e.data); }catch(_){} if(m) this.got(m); };
    ws.onclose=()=>{ if(this.ws!==ws) return; const was=this.room; this.drop(); if(this.live) this.cut(); if(!this.msg) this.msg = was ? L('和房间断开了','Disconnected from the room') : L('没连上房间','Could not join the room'); this.draw(); this.refresh(); };
    this.draw(); },
  tx(m){ if(this.ws && this.ws.readyState===1) this.ws.send(JSON.stringify(m)); },
  drop(){ const w=this.ws; this.ws=null; this.busy=false; if(w){ w.onclose=null; try{ w.close(); }catch(e){} } this.room=null; this.aim=null; DIRECT.reset(); this.unpick(); this.cus='bal'; this.autoEnd=0; clearInterval(this.timer); this.timer=null; },
  // 地图选项：自制地图连同整份数据一起发，别人那边才有
  mapOpt(m){ return {t:'opt', map:m.id, mapDef:m.def||null}; },
  // 收回选的人；正在算的强制平衡也作废（fairNo 变了，它自己会停）
  unpick(){ this.pick=null; this.from=null; this.fairNo++; this.fairPct=''; this.fairTxt=''; },
  leave(){ this.drop(); this.msg=''; },
  got(m){
    if(m.k!==undefined){                                         // 一拍。直连和服务器各来一份，按编号去重、排好顺序
      if(!this.live || m.k<this.want || (m.r!==undefined && m.r!==this.live.seed)) return; this.hold.set(m.k,m);
      while(this.hold.has(this.want)){ const t=this.hold.get(this.want); this.hold.delete(this.want++); this.turns.push(t); this.log.push(t); } return; }
    if(m.t==='sig'){ DIRECT.sig(m.from,m.d); return; } if(m.t==='in'){ DIRECT.input(m.p,m); return; } if(m.t==='gone'){ DIRECT.gone(m.p); return; }
    if(m.t==='late'){ DIRECT.stop(); this.tx({t:'late', b:this.log.concat([...this.hold.values()]).filter(b=>b.k>=m.k)}); return; }
    if(m.t==='you'){ this.n=m.n; this.busy=false; }
    else if(m.t==='no'){ const T={ gone:['没有这个房间，可能已经关了','No such room; it may have closed'], ver:['对方的游戏版本或数值和你不一样，进不去。两边都刷新一下页面','That room runs a different game version. Refresh both pages'], playing:['这间房正在打，等这局结束再进','That room is mid-match; join when it ends'], full:['房间满了','The room is full'] }[m.why]||['进不去','Could not join']; this.drop(); this.say(T[0],T[1]); this.refresh(); }
    else if(m.t==='closed'){ this.drop(); this.say('房间太久没动静，已经关闭','The room closed after being idle'); }
    else if(m.t==='room'){ const old=this.cus; this.cus=['bal','off','free'].includes(m.cus)?m.cus:'bal'; this.room=m;
      if(old!==this.cus && this.isCus(this.from||this.pick)){ this.unpick(); this.tx({t:'unpick'}); this.msg=L('房主改了自制角色的规则，重新选一个','The host changed the custom hero rule; pick again'); }
      this.autoEnd=m.auto ? Date.now()+m.auto : 0;            // 我刚选的人可能还在路上，所以这里不能看到"没选好"就清掉；清空只在一局结束时做
      if(m.mapDef && typeof MAPMAKER!=='undefined') MAPMAKER.adopt(m.mapDef);
      if(m.map && curMap && curMap.id!==m.map && !this.live){ const x=MAPS.find(a=>a.id===m.map); if(x){ applyMap(x); renderMaps(); } }
      if(!m.map && m.host===this.n && curMap) this.tx(this.mapOpt(curMap));
      if(m.ban===null && m.host===this.n) this.tx({t:'opt', ban:[...heroBan]});          // 刚开的房间：先用房主自己的禁用名单
      if(this.pick && (m.ban||[]).includes(this.pick)){ this.msg=L('房主把「'+nm(this.pick)+'」加进了禁令，重新选一个','The host barred '+nm(this.pick)+'; pick again'); this.unpick(); }
      if(this.aim!==null && !this.canBot(this.aim)) this.aim=null;
      DIRECT.sync(m,this.n);
      clearInterval(this.timer); this.timer = this.autoEnd ? setInterval(()=>this.clock(), 500) : null; this.draw(); }
    else if(m.t==='start') this.run(m);
    else if(m.t==='end'){ this.unpick(); DIRECT.stop(); DIRECT.again(); if(!m.same) this.msg=L('注意：有设备算出来的结果不一样','Warning: some devices computed a different result'); this.draw(); }
  },
  // 点了一个角色：平时是选自己的，正在挑人机时就是加一个人机
  choose(id){ const c=ROSTER.find(x=>x.id===id); if(!c || !this.room || this.room.phase!=='wait' || (this.room.ban||[]).includes(id)) return; this.msg=''; const bot=this.aim!==null;
    if(!c.custom){ if(bot){ this.addBots([{team:this.aim,id}]); return; } this.unpick(); this.pick=id; this.tx({t:'pick', id, def:null}); this.draw(); return; }
    if(this.cus==='off') return; const def=CUSTOM.defsFor([id])[0]; if(!def) return;
    if(this.cus==='free'){ if(bot){ this.addBots([{team:this.aim,id,def}]); return; } this.unpick(); this.pick=id; this.tx({t:'pick', id, def}); this.draw(); return; }
    this.balance(id, def, bot ? this.aim : null); },
  addBots(list){ if(list.length) this.tx({t:'bot', list}); },
  // 现在各队几个（真人加人机）、还能不能往这一队加人机
  size(t){ const R=this.room; return R.seats.filter(s=>!R.teams || s.team===t).length+(R.bots||[]).filter(b=>!R.teams || b.team===t).length; },
  total(){ return this.room.seats.length+(this.room.bots||[]).length; },
  canBot(t){ const R=this.room; if(!R || !R.bots || R.phase!=='wait') return false; const host=R.host===this.n, me=R.seats.find(s=>s.n===this.n)||{};
    return R.teams ? t>=1 && t<=R.teams && (host || me.team===t) && this.size(t)<10 && this.total()<20 : t===0 && host && this.total()<10; },
  // 房主一键补齐：每队（或全场）用随机人机补到 n 个，尽量不重复
  fillTo(n){ const R=this.room, have=new Set(R.bots.map(b=>b.id).concat(this.pick)), P=activeRoster(new Set(R.ban||[])).filter(c=>!c.remote && !c.custom).map(c=>c.id); let bag=[]; const out=[];
    const draw=()=>{ if(!bag.length){ bag=P.filter(id=>!have.has(id)); if(!bag.length) bag=P.slice(); } const id=bag.splice(Math.floor(Math.random()*bag.length),1)[0]; have.add(id); return id; };
    for(const t of R.teams ? Array.from({length:R.teams},(_,i)=>i+1) : [0]) for(let k=this.size(t);k<n;k++) out.push({team:t,id:draw()}); this.addBots(out); },
  isCus(id){ const c=id && ROSTER.find(x=>x.id===id); return !!(c && c.custom); },
  // 强制平衡：先算好平衡过的版本，再把那一版交上去；原版不动
  // bot 不是 null 就是给那一队加人机，不动自己选好的
  async balance(id, def, bot){ if(this.fairPct) return; if(bot===null){ if(this.pick) this.tx({t:'unpick'}); this.unpick(); this.from=id; } const no=this.fairNo; this.fairPct='0%'; this.draw();
    let r=null, err=false; try{ r=await CUSTOM.fair(def, (s,p)=>{ if(no!==this.fairNo) return; this.fairPct=L('第 '+s+' 轮 ','round '+s+' ')+p+'%'; const e=this.$('fairpct'); if(e) e.textContent=this.fairNote(); }, ()=>no!==this.fairNo || !!this.live); }catch(e){ err=true; }
    if(no!==this.fairNo) return; this.fairPct='';
    if(this.live || !this.room){ this.from=null; return; }
    { const x=MAPS.find(a=>a.id===this.room.map); if(x && curMap!==x){ applyMap(x); renderMaps(); } }          // 算的时候借用了竞技场
    if(!r || err){ if(bot===null) this.from=null; this.say('这个角色没平衡成，再选一次试试','Balancing failed; pick it again'); return; }
    if(!r.def){ if(bot===null) this.from=null; this.say('「'+def.name+'」太强了：血量和伤害压到底，胜率还有 '+Math.round(r.wr*100)+'%，上不了场。先去改低它的数值','"'+def.name+'" is too strong: even at the lowest HP and damage it wins '+Math.round(r.wr*100)+'%. Lower its numbers first'); return; }
    CUSTOM.adopt([r.def]); if(bot!==null){ this.addBots([{team:bot, id:r.def.id, def:r.def, fair:true}]); this.draw(); return; }
    this.pick=r.def.id; this.fairTxt=L('已强制平衡：血量 ×'+r.hp+(r.atk<1?'，伤害 ×'+r.atk:''),'Balanced: HP ×'+r.hp+(r.atk<1?', damage ×'+r.atk:'')); this.tx({t:'pick', id:r.def.id, def:r.def, fair:true}); this.draw(); },
  fairNote(){ return L('正在强制平衡（和全部内置角色对打）：','Balancing against every built-in hero: ')+this.fairPct; },
  cusName(v){ return v==='off' ? L('自制角色：不能用','Custom heroes: not allowed') : v==='free' ? L('自制角色：不限制','Custom heroes: no limits') : L('自制角色：强制平衡','Custom heroes: auto-balanced'); },

  /* ---------- 开打 ---------- */
  ids(){ return this.live.ids; },
  run(m){
    if(typeof CUSTOM!=='undefined' && m.defs && m.defs.length) CUSTOM.adopt(m.defs);
    if(!Array.isArray(m.ids) || !m.ids.every(id=>ROSTER.some(c=>c.id===id))){ this.tx({t:'out'}); this.say('有人用了你这边没有的角色，这局看不了','Someone picked a hero this device does not have'); return; }
    if(m.mapDef && typeof MAPMAKER!=='undefined') MAPMAKER.adopt(m.mapDef);
    const map=MAPS.find(x=>x.id===m.map); if(map) applyMap(map); else { this.tx({t:'out'}); this.say('这局用的地图你这边打不开','This device cannot open the map of this match'); return; }
    if(typeof BANS!=='undefined') BANS.close();
    this.live=m; this.num=m.num; this.turns=[]; this.want=0; this.hold=new Map(); this.log=[]; this.z=0; this.aim=null; this.step=0; this.lastIn='0,0'; this.sent=false; this.msg='';
    this.fairNo++; this.fairPct=''; if(!this.num){ this.pick=null; this.from=null; }          // 还在算平衡就开打了：停下，这局看着
    controlMode=false; pvpMode=false; ONLINE.drv=this; ONLINE.sim=true; ONLINE.acc=0; ONLINE.seed=m.seed; ONLINE.lock = m.mode==='ctrl'; ONLINE.castLocal=false; keyState={};
    ONLINE.in={}; for(let i=1;i<=10;i++) ONLINE.in[i]={x:0,y:0};
    this.$('roompanel').style.display='none'; DIRECT.start(m);
    if(ONLINE.lock){ setSpeed(1); startBattle(); if(this.num) this.sender=setInterval(()=>this.push(), 66); this.$('speedhint').textContent = this.num ? (m.teams ? teamNm(m.teams[this.num-1])+' · ' : '')+L('你是 '+this.no(this.num)+' 号 · WASD 或方向键移动 · J 放技能','You are player '+this.no(this.num)+' · WASD or arrows · J for skill') : L('你没选人，这局观战','You did not pick, so you are watching'); }
    else startMatch();
    this.$('rechoose').textContent=L('回房间','Back to room');
  },
  // 操作有变化才发，不动就不发，省流量
  push(){ if(!running || introT>0) return; const v=ONLINE.sample(), k=v[0]+','+v[1]; if(k===this.lastIn && !v[2]) return; this.lastIn=k; const m={t:'i', x:v[0], y:v[1], c:v[2], z:++this.z}, q=this.live.seq;
    if(q===this.n) DIRECT.input(this.num,m); else if(q) DIRECT.send(q, JSON.stringify(m)); this.tx(m); },
  // 引擎每算一步前来问：这一步能不能算。每 4 步是一拍，一拍开头要等服务器把大家的操作发来
  ready(){
    if(this.step%4===0){ const t=this.turns.shift(); if(!t) return false;
      if(t.i) for(const [p,x,y,c] of t.i){ const o=ONLINE.in[p]; if(!o) continue; o.x=x/100; o.y=y/100; if(c && players[p]) players[p].castQueued=true; }
      if(t.g) for(const p of t.g) if(players[p]){ players[p].player=false; players[p].castQueued=false; } }           // 走了的人交给电脑
    this.step++; return true; },
  rate(){ const n=this.turns.length; return n>45 ? 12 : n>8 ? 3 : n>3 ? 1.35 : 1; },       // 落后了就快进追上
  done(){ if(!this.live || this.sent) return; this.sent=true; clearInterval(this.sender);
    let h=Math.round(battleT*1000); for(const f of fighters) h=(h*31+Math.round(f.hp*10)+Math.round(f.x)+Math.round(f.y))>>>0;
    ONLINE.sim=false; ONLINE.useNative(); ONLINE.lock=false; this.tx({t:'res', h}); },
  // 离开战斗画面（打完回房间，或中途退出）：引擎的 backToSelect 会走到这里
  quit(){ DIRECT.stop(); const mid=this.live && !this.sent; clearInterval(this.sender); ONLINE.sim=false; ONLINE.useNative(); ONLINE.lock=false; ONLINE.drv=null; this.live=null; if(mid) this.tx({t:'out'});
    this.$('rechoose').textContent=L('换人','Reselect'); this.$('rematch').style.display=''; this.$('roompanel').style.display='flex'; this.draw(); if(!this.ws) this.refresh(); },
  // 打到一半断线：自动对战不靠网络，接着看；操控模式没法继续
  cut(){ if(this.live && ONLINE.lock && !this.sent){ this.sent=true; backToSelect(); this.msg=L('和房间断开了，这局中止','Disconnected; the match was stopped'); } },

  /* ---------- 界面 ---------- */
  clock(){ const e=this.$('roomclock'); if(e) e.textContent=(this.room && this.room.teams ? L('都选好了，','Everyone is ready: starting in ') : L('有 2 人以上选好了，','Enough players are ready: starting in '))+Math.max(0,Math.ceil((this.autoEnd-Date.now())/1000))+L(' 秒后自动开始','s'); },
  draw(){
    const b=this.$('roombox'); if(!b || this.$('roompanel').style.display==='none') return; const keep=b.querySelector('.heroes'), sc=keep?keep.scrollTop:0; b.innerHTML='';
    const el=(tag,o,...kids)=>{ const e=document.createElement(tag); for(const k in (o||{})){ if(k==='css') e.style.cssText=o[k]; else e[k]=o[k]; } for(const c of kids) if(c) e.append(c); return e; };
    const btn=(t,fn,o)=>el('button',Object.assign({textContent:t,onclick:fn},o||{})), row=(...k)=>el('div',{className:'rrow'},...k), note=t=>el('div',{className:'note',textContent:t});
    const modeName=m=>m==='ctrl' ? L('自己操控','Players control') : L('自动对战','Auto-battle');
    const teamsName=k=>k ? L('分 '+k+' 队',k+' teams') : L('各打各的','Free for all');
    const tag=(t,hot)=>el('span',{className:'tag'+(hot?' hot':''),textContent:t});
    // 禁令标签：列前三个名字，点一下看全部
    const banTag=ids=>{ if(!Array.isArray(ids) || !ids.length) return null; const all=BANS.names(ids), few=ids.length>3 ? BANS.names(ids.slice(0,3))+L(' 等 '+ids.length+' 个',' +'+(ids.length-3)) : all; let open=false; const pre=L('禁令：','Barred: ');
      const t=tag(pre+few,true); t.title=all; if(few!==all){ t.style.cursor='pointer'; t.onclick=()=>{ open=!open; t.textContent=pre+(open?all:few); }; } return t; };
    const modeSel=(v,fn,off)=>{ const s=el('select',{disabled:!!off,onchange:()=>fn(s.value)}); for(const m of ['auto','ctrl']) s.append(el('option',{value:m,textContent:modeName(m),selected:v===m})); return s; };
    const check=(t,v,fn,off)=>{ const c=el('input',{type:'checkbox',checked:v,disabled:!!off,onchange:()=>fn(c.checked)}); return el('label',{css:'display:flex;gap:6px;align-items:center;font-size:13px'},c,t); };
    b.append(el('div',{css:'display:flex;justify-content:space-between;align-items:center'}, el('h2',{textContent:this.room?L('联机房间','Online room'):L('联机','Online')}), btn(this.room?L('离开房间','Leave room'):L('关闭','Close'),()=>{ if(this.ws){ this.leave(); this.draw(); this.refresh(); } else this.close(); })));
    if(this.msg) b.append(el('div',{className:'note',id:'roommsg',css:'color:var(--gold);margin:6px 0',textContent:this.msg}));
    if(!this.room){
      const sec=t=>el('div',{css:'font-weight:700;margin-top:14px;padding-top:12px;border-top:1px solid var(--line)',textContent:t});
      b.append(sec(L('开一局','Start a match'))); b.append(note(L('2 到 10 个人，每人选一个角色，人不够可以加人机。各打各的，站到最后的赢；开了房间也可以分队，像 5v5、10v10、3v3v3、2v2v2v2。别人看不到你选了谁，开打才公开。','2 to 10 players pick one hero each; add bots to fill up. Fight alone until one is left, or split into teams in the room: 5v5, 10v10, 3v3v3, 2v2v2v2. Picks stay hidden until the match starts.')));
      b.append(row(el('span',{textContent:L('打法','Mode')}), modeSel(this.wantMode,v=>{ this.wantMode=v; }), btn(L('快速匹配','Quick match'),()=>this.go('/quick'),{className:'primary',disabled:this.busy})));
      b.append(row(btn(L('创建房间','Create room'),()=>this.go('/create'),{disabled:this.busy}), check(L('公开（别人能看到并加入）','Public (others can see and join it)'),this.wantPub,v=>{ this.wantPub=v; })));
      b.append(sec(L('加入别人的房间','Join a room')));
      const inp=el('input',{type:'text',maxLength:5,placeholder:L('房间码','Code'),css:'width:96px;text-transform:uppercase;letter-spacing:2px'}); inp.onkeydown=e=>{ e.stopPropagation(); if(e.key==='Enter') this.join(inp.value); };
      b.append(row(inp, btn(L('用房间码加入','Join by code'),()=>this.join(inp.value),{disabled:this.busy})));
      b.append(row(el('b',{textContent:L('公开房间','Public rooms')}), btn(L('刷新','Refresh'),()=>{ this.msg=''; this.refresh(); })));
      if(this.list && !this.list.length) b.append(note(L('现在没有公开房间在等人。点快速匹配会新开一间等人来。','No public room is waiting. Quick match opens one for you.')));
      for(const r of this.list||[]){ const m=MAPS.find(x=>x.id===r.map); b.append(el('div',{className:'open'}, el('span',{textContent:r.code+'　'+r.n+'/'+r.max+(r.bots?L(' +'+r.bots+' 人机',' +'+r.bots+' bots'):'')+'　'+modeName(r.mode)+(m?'　'+mName(m):r.mapName?'　'+r.mapName:'')}), el('span',{className:'tags'}, tag(this.cusName(r.cus), r.cus==='free'), banTag(r.ban), r.teams?tag(teamsName(r.teams)):null), btn(L('加入','Join'),()=>this.join(r.code)))); }
      return; }
    const R=this.room, host=R.host===this.n, ok=R.seats.filter(s=>s.ok).length;
    b.append(row(el('span',{className:'code',textContent:R.code}), btn(L('复制房间码','Copy code'),e=>{ navigator.clipboard && navigator.clipboard.writeText(R.code).then(()=>{ e.target.textContent=L('已复制','Copied'); },()=>{}); }), el('span',{className:'note',textContent:R.pub?L('公开','Public'):L('不公开，凭房间码进','Private: code only')})));
    const seat=s=>el('span',{className:'seat',css:'border-left-color:'+TEAM_COL[R.teams?s.team:s.n],textContent:L(s.n+' 号','Player '+s.n)+(s.n===this.n?L('（你）',' (you)'):'')+(s.n===R.host?L(' 房主',' host'):'')+'　'+(s.ok?L('已选好','ready'):L('选人中','picking'))});
    const me=R.seats.find(s=>s.n===this.n)||{};
    const B=R.bots||[], wait=R.phase==='wait', botOn=t=>this.canBot(t) && this.aim!==t ? btn(L('+ 人机','+ Bot'),()=>{ this.aim=t; this.msg=''; this.draw(); }) : null;
    // 人机：自己加的看得到是谁，别人加的只写人机。自己加的能去掉，房主都能去掉
    const bot=x=>{ const c=x.id && ROSTER.find(h=>h.id===x.id), can=wait && (host||x.by===this.n), e=el('span',{className:'seat bot',css:'border-left-color:'+(R.teams?TEAM_COL[x.team]:'var(--line)')}, (c?L('人机 · ','Bot · ')+cShort(c):L('人机','Bot'))); if(can) e.append(el('button',{className:'x',textContent:'×',title:L('去掉','Remove'),onclick:()=>this.tx({t:'unbot',k:x.k})})); return e; };
    if(R.teams) for(let t=1;t<=R.teams;t++){ const mem=R.seats.filter(s=>s.team===t), n=this.size(t), mine=host ? 0 : B.filter(x=>x.by===this.n).length;
      b.append(el('div',{className:'crew',css:'border-left-color:'+TEAM_COL[t]}, el('b',{textContent:teamNm(t)+' '+n}), el('div',{className:'seats'},...mem.map(seat),...B.filter(x=>x.team===t).map(bot)), botOn(t), me.team===t ? null : btn(L('加入','Join'),()=>this.tx({t:'team',v:t}),{disabled:!wait || n+1+mine>10}))); }
    else b.append(el('div',{className:'seats'}, ...R.seats.map(seat), ...B.map(bot), botOn(0)));
    if(host && B && R.bots){ const cap=R.teams ? Math.min(10,Math.floor(20/R.teams)) : 10, f=el('select',{id:'roomfill',disabled:!wait,onchange:()=>{ const n=+f.value; if(n) this.fillTo(n); }}); f.append(el('option',{value:0,textContent:R.teams?L('人机补齐：每队…','Fill with bots: each team…'):L('人机补齐：全场…','Fill with bots: total…')}));
      for(let n=R.teams?1:2;n<=cap;n++) f.append(el('option',{value:n,textContent:R.teams?L('每队 '+n+' 个（'+Array(R.teams).fill(n).join('v')+'）',Array(R.teams).fill(n).join('v')):L('全场 '+n+' 个',n+' in total')})); b.append(row(f, B.length ? btn(L('去掉全部人机','Remove all bots'),()=>this.tx({t:'unbot'}),{disabled:!wait}) : null)); }
    if(R.phase==='play') b.append(note(L('房间里还有人没打完，等一下就能选下一局','Someone is still in the last match; the next one opens in a moment')));
    else if(this.autoEnd){ b.append(el('div',{id:'roomclock',className:'note',css:'color:var(--accent);margin-top:8px'})); }
    const cusSel=el('select',{id:'roomcus',disabled:!host,onchange:()=>{ this.tx({t:'opt',cus:cusSel.value}); }}); for(const v of ['bal','off','free']) cusSel.append(el('option',{value:v,textContent:this.cusName(v),selected:v===this.cus}));
    const maps=el('select',{disabled:!host,onchange:()=>this.tx(this.mapOpt(MAPS.find(x=>x.id===maps.value)))}); for(const m of MAPS) if(!m.remote || m.id===R.map) maps.append(el('option',{value:m.id,textContent:mName(m),selected:m.id===R.map}));
    const tms = R.teams===undefined ? null : el('select',{id:'roomteams',disabled:!host||R.phase!=='wait',onchange:()=>this.tx({t:'opt',teams:+tms.value})}); if(tms) for(const k of [0,2,3,4,5]) tms.append(el('option',{value:k,textContent:teamsName(k),selected:k===R.teams}));
    const go=ok+B.length, sides=new Set(R.seats.filter(s=>s.ok).concat(B).map(s=>s.team)).size, short=R.teams>0 && sides<2;          // 分队时至少两队有角色能上
    b.append(row(maps, tms, modeSel(R.mode,v=>this.tx({t:'opt',mode:v}),!host), check(L('公开','Public'),R.pub,v=>this.tx({t:'opt',pub:v}),!host), cusSel,
      host ? btn(L('开始（'+go+' 个角色）','Start ('+go+' heroes)'),()=>this.tx({t:'start'}),{className:'primary',disabled:go<2||short||R.phase!=='wait'}) : el('span',{className:'note',textContent:L('这些由房主定','The host sets these')})));
    if(R.teams && go>=2 && short) b.append(note(L('至少要两队有角色才能开始','At least two teams need a hero')));
    if(R.mode==='ctrl' && R.direct!==undefined && R.seats.length>1) b.append(note(R.direct ? L('连接：直连','Connection: direct') : L('连接：服务器','Connection: server')));
    if(R.ban && (R.ban.length || host)) b.append(row(el('span',{className:'note',id:'roomban',css:'flex:1 1 200px',textContent:R.ban.length ? L('禁令（'+R.ban.length+' 个角色不许上场）：','Barred in this room ('+R.ban.length+'): ')+BANS.names(R.ban) : L('没有禁令，谁都能上','Nobody is barred in this room')}),
      host ? btn(L('设置禁令','Bar heroes'),()=>BANS.open({ids:R.ban, title:L('这间房的禁令','Barred in this room'), note:L('点一下禁止上场，再点一下解除。只影响这间房，别人进房之前就看得到。','Click to bar a hero, click again to allow. Applies to this room only; others can see it before they join.'), save:ids=>this.tx({t:'opt',ban:ids})}),{disabled:R.phase!=='wait'}) : null));
    const aim=this.aim; if(aim!==null) b.append(row(el('b',{css:'color:'+(aim?TEAM_COL[aim]:'var(--accent)'),textContent:aim?L('给'+teamNm(aim)+'加人机','Add bots to '+teamNm(aim)):L('加人机','Add bots')}), el('span',{className:'note',id:'fairpct',textContent:this.fairPct?this.fairNote():L('点一个加一个','Click a hero to add it')}), btn(L('随机一个','Random'),()=>{ const p=this.pool().filter(c=>!c.custom); this.choose(p[Math.floor(Math.random()*p.length)].id); }), btn(L('选好了','Done'),()=>{ this.aim=null; this.draw(); },{className:'primary'})));
    else {
    const mine=ROSTER.find(c=>c.id===this.pick); b.append(row(el('b',{textContent:mine?L('你选了 '+cName(mine),'You picked '+cName(mine)):L('选一个角色','Pick a hero')}), el('span',{className:'note',id:'fairpct',textContent:this.fairPct?this.fairNote():mine?(this.fairTxt?this.fairTxt+L('。','. '):'')+L('别人看不到。开打前可以换','Hidden from others. You can change it until the start'):''}),
      btn(L('随机','Random'),()=>{ const p=this.pool(); this.choose(p[Math.floor(Math.random()*p.length)].id); }))); }
    const grid=el('div',{className:'heroes'}), fill=()=>{ grid.innerHTML=''; const q=this.q.trim().toLowerCase(); for(const c of this.pool().filter(c=>heroMatch(c,q)).sort((x,y)=>heroSortKey(x).localeCompare(heroSortKey(y)))){ const d=el('div',{className:'hero'+(this.aim===null && c.id===(this.from||this.pick)?' on':''),title:cDesc(c),onclick:()=>this.choose(c.id)}, heroAvatar(c,38), el('span',{textContent:cShort(c)})); d.dataset.id=c.id; grid.append(d); } };
    const s=el('input',{type:'text',value:this.q,placeholder:L('搜索名字或书名','Search name or source'),css:'width:100%;margin-bottom:8px',oninput:()=>{ this.q=s.value; fill(); }}); s.onkeydown=e=>e.stopPropagation();
    fill(); b.append(s,grid); grid.scrollTop=sc; if(this.autoEnd) this.clock();
  }
};
document.getElementById('rooms').onclick=()=>ROOMS.open();
