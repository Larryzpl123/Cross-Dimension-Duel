// js/player.js  音乐播放器（可选模块）：放玩家自己电脑里的歌。默认开着，设置里关掉就不加载这个文件；删掉它，游戏照常能玩。
// 歌留在玩家自己的设备上，浏览器直接读，不上传也不复制。放自己的歌时，游戏自带的背景音乐让位；暂停或者换回「游戏音乐」它再回来。
// Chrome / Edge 选过的文件夹会记住（IndexedDB 里存文件夹的句柄），下次打开接着放；其他浏览器不让网页记，每次重新选。
// 录视频时：勾着「录进视频」就录自己的歌，从开录那一刻放到的地方接着往下；不勾就还是配游戏自带的音乐（js/bgm.js）。
(function(){
  const EXT=/\.(mp3|mp4|m4a|aac|wav|ogg|oga|opus|flac|webm)$/i, MAX=10000, SHOW=300, SKEY='ctdz_player_set', NKEY='ctdz_player_now', LKEY='ctdz_player_loud';
  const read=(k,d)=>{ try{ const o=JSON.parse(localStorage.getItem(k)); return o && typeof o==='object' && !Array.isArray(o) ? o : d; }catch(e){ return d; } }, save=(k,v)=>{ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} };
  const T=(zh,en)=>LANG==='en'?en:zh, el=(tag,p,...kids)=>{ const n=document.createElement(tag); for(const k in p||{}) k==='on' ? Object.keys(p.on).forEach(e=>n.addEventListener(e,p.on[e])) : k in n && k!=='list' ? n[k]=p[k] : n.setAttribute(k,p[k]); n.append(...kids.filter(x=>x!=null)); return n; };
  const phoneVol=/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);      // 苹果手机和平板不让网页改音量，用机身按键
  const set=Object.assign({mode:'shuffle', vol:0.6, mine:false, playing:true, film:true}, read(SKEY,{})), keepSet=()=>save(SKEY,set); if(!['one','order','shuffle'].includes(set.mode)) set.mode='shuffle'; set.vol=Math.max(0,Math.min(1,+set.vol||0));

  /* ---------- 下一首放什么 ---------- */
  let songs=[], cur=-1, round=new Set(), past=[], ahead=-1, folder='', handle=null, state='', on=true, note='';
  const any=a=>a[Math.floor(Math.random()*a.length)];      // 只在放歌时用；联机对局里的随机数另走一套，见 rnd
  const rnd=a=>{ const f=typeof ONLINE!=='undefined' && ONLINE.native; return f ? a[Math.floor(f()*a.length)] : any(a); };      // 联机时 Math.random 是两边对好的，不能去动它的顺序
  const pool=()=>{ const all=songs.map((s,i)=>i), left=all.filter(i=>!round.has(i)); return left.length ? left : all.filter(i=>i!==cur || songs.length===1); };
  const go=i=>{ if(cur>=0 && cur!==i){ past.push(cur); if(past.length>200) past.shift(); } cur=i; round.add(i); ahead=-1; return i; };
  function peek(){ if(!songs.length || cur<0) return -1; if(set.mode!=='shuffle') return (cur+1)%songs.length; const p=pool(); if(!p.includes(ahead)) ahead=rnd(p); return ahead; }      // 随机：每首都放过一遍才开始新的一轮
  function following(ended){ if(cur<0) return go(set.mode==='shuffle' ? rnd(songs.map((s,i)=>i)) : 0); if(set.mode==='one' && ended) return cur; if(set.mode!=='shuffle') return go((cur+1)%songs.length); const i=peek(); if(round.size>=songs.length) round.clear(); return go(i); }
  function before(){ if(set.mode!=='shuffle') return cur=(cur-1+songs.length)%songs.length; while(past.length && past[past.length-1]===cur) past.pop(); cur=past.length ? past.pop() : rnd(pool()); round.add(cur); return cur; }

  /* ---------- 放 ---------- */
  const au=new Audio(); au.preload='auto'; let url='', loads=0, fails=0, startAt=0, gain=1, /* 这首歌的响度系数 */ waiting=false, dir=1, savedAt=0;
  const live=()=>on && !!url && !au.paused, applyVol=()=>{ const v=Math.max(0,Math.min(1,set.vol*gain)); if(node){ au.volume=1; node.out.gain.value=v; node.rec.gain.value=films() ? FILM*gain : 0; } else au.volume=v; };
  const using=()=>on && set.mine && songs.length>0 && set.playing, films=()=>using() && set.film && !phoneVol, yieldBgm=()=>{ BGM.hush(using(), films()); applyVol(); };      // 自己的歌在放：游戏音乐不出声；不录自己的歌时它只进视频
  // 录进视频。边打边录：歌分两路，一路去喇叭（跟着音量走），一路去录像（音量固定，和音效配得上）。接上以后不能拆，所以真要录了才接
  const FILM=0.55; let node=null, from=null;
  function wire(ac, tap){ if(node || phoneVol || !on || !set.film || !songs.length) return; try{ const s=ac.createMediaElementSource(au), out=ac.createGain(), rec=ac.createGain(); s.connect(out); out.connect(ac.destination); s.connect(rec); rec.connect(tap); node={out,rec}; applyVol(); }catch(e){} }
  // 极速录制：画面是快进算的，声音录完再拼。mark 记住开录时放到哪；film 给出一个「把第几秒到第几秒的歌放进来」的函数，一次只解一首，长视频也不占太多内存
  function mark(){ from=films() && songs[cur] ? {i:cur, at:startAt || au.currentTime || 0} : null; }
  function film(){ if(!from || !set.film) return null; const plan=[{i:from.i, off:from.at, t:0}], used=new Set([from.i]); let end=false, have=null;
    const load=async(c,p)=>{ if(have && have.i===p.i) return have.buf; const s=songs[p.i]; let buf=null; try{ const f=s.file || await s.handle.getFile(); if(!s.bad && await hasSound(f)){ if(!(kf(f) in loud)){ const l=await measure(f,()=>true); if(l!==null){ loud[kf(f)]=l; save(LKEY,loud); } } s.lufs=loud[kf(f)]; buf=await c.decodeAudioData(await f.arrayBuffer()); } }catch(e){} have={i:p.i,buf}; return buf; };
    const after=i=>{ if(set.mode==='one') return i; if(set.mode==='order') return (i+1)%songs.length; let l=songs.map((s,k)=>k).filter(k=>!used.has(k)); if(!l.length){ used.clear(); l=songs.map((s,k)=>k).filter(k=>k!==i || songs.length===1); } const k=rnd(l); used.add(k); return k; };
    return async(c, dst, t0, len)=>{ let miss=0; for(let n=0; n<plan.length && !end; n++){ const p=plan[n]; if(p.t>=t0+len) break; if(p.d!==undefined && p.t+p.d<=t0) continue; const buf=await load(c,p); p.d=buf ? Math.max(0,buf.duration-p.off) : 0; if(!buf && ++miss>=8) end=true;
        if(n===plan.length-1 && p.t+p.d<t0+len) plan.push({i:after(p.i), off:0, t:p.t+p.d}); if(!buf || p.t+p.d<=t0) continue;
        const s=c.createBufferSource(), g=c.createGain(), skip=Math.max(0,t0-p.t); s.buffer=buf; g.gain.value=FILM*toGain(songs[p.i].lufs); s.connect(g); g.connect(dst); s.start(Math.max(0,p.t-t0), p.off+skip); } }; }
  function remember(){ const s=songs[cur]; if(!s) return; savedAt=Date.now(); save(NKEY,{folder, path:s.path, at:startAt || Math.round(au.currentTime*10)/10, past:past.slice(-30).map(i=>songs[i].path)}); }
  async function play(i, at){ const s=songs[i]; if(!s || !on) return; const me=++loads; startAt=at||0; let f=s.file; if(!f){ try{ f=await s.handle.getFile(); }catch(e){} } if(me!==loads) return;
    if(!f || !(await hasSound(f))){ if(me===loads) bad(s); return; } if(me!==loads) return;
    if(url) URL.revokeObjectURL(url); url=URL.createObjectURL(f); au.src=url; au.loop=set.mode==='one' || songs.length===1; set.mine=true; set.playing=true; keepSet(); level(f,me); yieldBgm(); remember(); start(); draw(); media(); }
  function start(){ au.play().then(()=>{ fails=0; },e=>{ if(e && e.name==='NotAllowedError') firstTouch(); }); }
  function firstTouch(){ if(waiting) return; waiting=true; const f=e=>{ if(e.target && e.target.closest && e.target.closest('.plctl')) return; waiting=false; for(const k of ['pointerup','keydown']) removeEventListener(k,f,true); if(on && set.playing && set.mine && url && au.paused) start(); }; for(const k of ['pointerup','keydown']) addEventListener(k,f,true); }      // 浏览器要等第一次点击才让出声
  function bad(s){ s.bad=true; note=T('「'+s.name+'」放不了，跳过了','"'+s.name+'" cannot be played: skipped'); if(++fails>=Math.min(songs.length,8)){ fails=0; loads++; set.playing=false; keepSet(); yieldBgm(); note=T('这些文件都放不了','None of these files can be played'); draw(); return; } play(dir<0 ? before() : following(false)); }
  au.onended=()=>{ dir=1; if(songs.length) play(following(true)); }; au.onerror=()=>{ if(url && songs[cur]) bad(songs[cur]); };
  au.onloadedmetadata=()=>{ if(startAt>0 && startAt<au.duration-2) au.currentTime=startAt; startAt=0; tick(); }; au.onplaying=()=>{ draw(); media(); }; au.onpause=()=>{ remember(); draw(); media(); };
  au.ontimeupdate=()=>{ tick(); if(Date.now()-savedAt>2000 && !startAt) remember(); }; addEventListener('pagehide',()=>{ if(url) remember(); });
  function toggle(){ if(!songs.length) return; if(live()){ set.playing=false; au.pause(); } else { set.mine=true; set.playing=true; if(url) start(); else play(cur<0 ? following(false) : cur, startAt); } keepSet(); yieldBgm(); draw(); }
  function next(){ if(songs.length){ dir=1; note=''; play(following(false)); } }
  function prev(now){ if(!songs.length) return; if(now!==true && url && au.currentTime>3){ au.currentTime=0; return; } dir=-1; note=''; play(before()); }      // 放了 3 秒以上：先回到开头，和一般播放器一样
  function game(){ set.mine=false; set.playing=false; au.pause(); keepSet(); yieldBgm(); draw(); }
  // 只有画面没有声音的 mp4：浏览器会「静音地放」，先看一眼有没有声音轨
  async function hasSound(f){ if(!/\.(mp4|m4a)$/i.test(f.name)) return true; try{ for(let at=0,n=0; at+8<=f.size && n<200; n++){ const h=new DataView(await f.slice(at,at+16).arrayBuffer()); let z=h.getUint32(0); if(z===1) z=Number(h.getBigUint64(8)); if(z===0) z=f.size-at; if(z<8) return true;
      if(h.getUint32(4)===0x6d6f6f76){ const t=new TextDecoder('latin1').decode(await f.slice(at,at+z).arrayBuffer()); return !/hdlr/.test(t) || /hdlr[\s\S]{8}soun/.test(t); } at+=z; } }catch(e){} return true; }

  /* ---------- 每首歌放得差不多响：按 BS.1770 量响度（LUFS），量过的记住 ---------- */
  const RATE=48000, loud=read(LKEY,{}), kf=f=>f.name+'|'+f.size, toGain=l=>Math.max(0.05,Math.min(4,Math.pow(10,(-14-(Number.isFinite(l)?l:-11))/20)));
  async function measure(f, want){ const mp3=/\.mp3$/i.test(f.name) && f.size>8e6; if(!mp3 && f.size>4e7) return null; const part=mp3 ? f.slice((f.size-4e6)/2,(f.size+4e6)/2) : f, b=await new OfflineAudioContext(1,1,RATE).decodeAudioData(await part.arrayBuffer());
    const ch=[...Array(Math.min(2,b.numberOfChannels)).keys()].map(c=>b.getChannelData(c)), len=ch[0].length, z=Math.round(0.4*RATE), step=Math.max(z,Math.floor(len/200)), P=[]; let t=performance.now();
    for(let s=0;s+z<=len;s+=step){ let sum=0; for(const d of ch){ let x1=0,x2=0,y1=0,y2=0,z1=0,z2=0,q=0; for(let i=Math.max(0,s-2400);i<s+z;i++){ const x=d[i], y=1.53512485958697*x-2.69169618940638*x1+1.19839281085285*x2+1.69065929318241*y1-0.73248077421585*y2, w=y-2*y1+y2+1.99004745483398*z1-0.99007225036621*z2; x2=x1;x1=x;y2=y1;y1=y;z2=z1;z1=w; if(i>=s) q+=w*w; } sum+=q/z; }
      P.push(ch.length===1?sum*2:sum); if(performance.now()-t>3){ await new Promise(r=>setTimeout(r,0)); if(!want()) return null; t=performance.now(); } }      // 一次最多算 3 毫秒，不卡画面
    const L=p=>-0.691+10*Math.log10(p), mean=a=>a.reduce((x,y)=>x+y,0)/a.length, h=P.filter(p=>L(p)>-70); if(!h.length) return null; const g=L(mean(h))-10; return Math.round(L(mean(h.filter(p=>L(p)>g)))*10)/10; }
  let job=Promise.resolve();
  function level(f, me){ const want=()=>me===loads && on; gain=toGain(loud[kf(f)]); applyVol(); if(typeof OfflineAudioContext==='undefined') return;
    const look=async g=>{ if(!g || kf(g) in loud) return; const l=await measure(g,want); if(l===null) return; loud[kf(g)]=l; const k=Object.keys(loud); if(k.length>5000) delete loud[k[0]]; save(LKEY,loud); };
    job=job.then(async()=>{ if(!want()) return; await look(f); if(!want()) return; const to=toGain(loud[kf(f)]), from=gain; for(let i=1;i<=20 && want();i++){ gain=from*Math.pow(to/from,i/20); applyVol(); if(to!==from) await new Promise(r=>setTimeout(r,50)); }
      const s=want() && songs[peek()]; if(s) await look(s.file || await s.handle.getFile()); }).catch(()=>{}); }      // 顺手把下一首也量好，换歌时直接就是对的

  /* ---------- 歌从哪来 ---------- */
  const db=(mode,fn)=>new Promise((ok,no)=>{ const r=indexedDB.open('ctdz_player',1); r.onupgradeneeded=()=>r.result.createObjectStore('kv'); r.onerror=()=>no(r.error); r.onsuccess=()=>{ const t=r.result.transaction('kv',mode), q=fn(t.objectStore('kv')); t.oncomplete=()=>{ r.result.close(); ok(q.result); }; t.onerror=()=>no(t.error); }; });
  const keepDir=h=>db('readwrite',s=>s.put(h,'dir')).catch(()=>{}), title=n=>String(n).replace(EXT,''), sorter=(a,b)=>a.localeCompare(b,undefined,{numeric:true});
  async function scan(dir,out,path,deep){ const es=[]; for await(const e of dir.values()) es.push(e); es.sort((a,b)=>sorter(a.name,b.name)); for(const e of es){ if(out.length>=MAX) return; if(e.kind==='file'){ if(EXT.test(e.name) && e.name[0]!=='.') out.push({name:title(e.name),path:path+e.name,handle:e}); } else if(deep<4) await scan(e,out,path+e.name+'/',deep+1); } }
  async function useDir(h, play_){ state='load'; draw(); const out=[]; try{ await scan(h,out,'',0); }catch(e){ state='ask'; draw(); return; } handle=h; take(out,h.name,play_); }
  function take(list, name, play_){ loads++; au.pause(); if(url){ URL.revokeObjectURL(url); url=''; au.removeAttribute('src'); } songs=list; folder=name; cur=-1; round=new Set(); past=[]; ahead=-1; fails=0; startAt=0; note=''; state=list.length?'ready':'empty';
    const n=read(NKEY,{}), at=n.folder===name ? list.findIndex(s=>s.path===n.path) : -1; if(at>=0){ cur=at; startAt=+n.at||0; past=(n.past||[]).map(p=>list.findIndex(s=>s.path===p)).filter(i=>i>=0); round=new Set([...past,at]); }      // 上次放到哪首、第几秒，接着来
    draw(); if(list.length && play_) play(cur<0 ? following(false) : cur, startAt); else yieldBgm(); }
  async function pickDir(){ if(typeof showDirectoryPicker!=='function'){ dirIn.click(); return; } let h; try{ h=await showDirectoryPicker({id:'ctdz-music',mode:'read'}); }catch(e){ if(e && e.name!=='AbortError') dirIn.click(); return; } keepDir(h); useDir(h,true); }
  function fromFiles(fs){ const a=[...fs].filter(f=>f.name[0]!=='.' && (EXT.test(f.name) || /^audio\//.test(f.type))).sort((x,y)=>sorter(x.webkitRelativePath||x.name,y.webkitRelativePath||y.name)).slice(0,MAX); if(!a.length){ note=T('没有找到能放的歌','No playable songs found'); draw(); return; }
    handle=null; keepDir(null); take(a.map(f=>({name:title(f.name),path:f.webkitRelativePath||f.name,file:f})), (a[0].webkitRelativePath||'').split('/')[0], true); }
  async function allow(){ let p=''; try{ p=await handle.requestPermission({mode:'read'}); }catch(e){} if(p==='granted') useDir(handle,true); }
  async function wake(){ let h=null; if(typeof showDirectoryPicker==='function') h=await db('readonly',s=>s.get('dir')).catch(()=>null); if(!h || songs.length || !on) return; handle=h; let p=''; try{ p=await h.queryPermission({mode:'read'}); }catch(e){} if(p==='granted') useDir(h, set.mine && set.playing); else { state='ask'; draw(); } }

  /* ---------- 键盘、耳机上的媒体键，和系统自带的播放条 ---------- */
  const ms=navigator.mediaSession; function keys(yes){ if(ms) for(const [k,f] of [['nexttrack',next],['previoustrack',prev],['play',()=>{ if(!live()) toggle(); }],['pause',()=>{ if(live()) toggle(); }]]) try{ ms.setActionHandler(k, yes?f:null); }catch(e){} }
  function media(){ if(!ms) return; try{ const s=on && songs[cur]; ms.playbackState=!s?'none':live()?'playing':'paused'; ms.metadata=s && typeof MediaMetadata!=='undefined' ? new MediaMetadata({title:s.name,artist:folder,album:T('超时空对战','Cross-Dimension Duel')}) : null; }catch(e){} }

  /* ---------- 界面 ---------- */
  const css=el('style',{textContent:`
  #plpanel{display:none;position:fixed;inset:0;background:rgba(0,0,0,.62);z-index:55;align-items:center;justify-content:center}
  #plpanel .box{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:18px 20px;width:min(440px,94vw);max-height:92vh;box-sizing:border-box;display:flex;flex-direction:column;overflow:auto;position:relative} #plpanel .box.wide{width:min(860px,94vw)}
  #plpanel .x{position:absolute;top:18px;right:14px;width:35px;height:35px;padding:0;border:none;background:none;color:var(--dim);display:flex;align-items:center;justify-content:center;border-radius:8px} #plpanel .x:hover{background:var(--panel2);color:var(--txt)} #plpanel .x svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round}
  #plpanel .box:not(.wide) .x{top:7px;right:7px}
  #plpanel .cols{display:flex;gap:24px;min-height:0} #plpanel .left{flex:1 1 0;min-width:0;text-align:center} #plpanel .right{flex:1 1 0;min-width:0;flex-direction:column;height:min(430px,66vh)}
  #plpanel .row{display:flex;align-items:center;justify-content:center;gap:8px} #plpanel .row.wrap{flex-wrap:wrap} #plpanel .lab{font-size:11px;letter-spacing:.14em;color:var(--dim);margin:0 0 8px}
  #plpanel .dim{font-size:12px;color:var(--dim);line-height:1.5} #plpanel .dim:empty{display:none} #plpanel .warn{color:var(--gold);margin-top:3px}
  #plpanel .now{font-size:16px;font-weight:700;line-height:1.4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #plpanel button.hot{border-color:var(--accent);color:var(--accent)}
  #plpanel input[type=range]{flex:1;min-width:0;height:22px;margin:0;accent-color:var(--accent);cursor:pointer} #plpanel input:disabled{opacity:.5;cursor:default} #plpanel .t{font-size:12px;color:var(--dim);font-variant-numeric:tabular-nums;min-width:34px}
  #plpanel .plctl{padding:9px 18px;display:inline-flex} #plpanel .plctl svg{width:19px;height:19px;fill:currentColor;display:block}
  #plpanel .modes button{flex:1 1 0;min-width:0;padding-left:4px;padding-right:4px;white-space:nowrap}
  #plpanel label.film{display:inline-flex;align-items:center;gap:7px;font-size:12.5px;color:var(--dim);cursor:pointer;white-space:nowrap} #plpanel label.film small{font-size:11.5px;opacity:.85} #plpanel label.film input{margin:0;accent-color:var(--accent)}
  #plpanel input[type=search]{width:calc(100% - 36px);box-sizing:border-box;font:inherit;font-size:13px;padding:8px 10px;border-radius:8px;border:1px solid var(--line);background:var(--panel2);color:var(--txt)}
  #plpanel .songs{overflow-y:auto;min-height:0;flex:1;margin-top:6px}
  #plpanel .songs button{display:flex;align-items:baseline;gap:10px;width:100%;text-align:left;background:none;border:none;border-radius:6px;padding:7px 8px;font-size:13px} #plpanel .songs button:hover{background:var(--panel2)} #plpanel .songs button.on{color:var(--accent);font-weight:700} #plpanel .songs button.bad span{opacity:.5;text-decoration:line-through}
  #plpanel .songs span{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} #plpanel .songs small{flex:0 1 auto;max-width:40%;font-size:11px;font-weight:400;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  @media (pointer:coarse){ #plpanel .songs button{padding:11px 8px} #plpanel .keys{display:none} #plpanel input[type=search]{font-size:16px} }
  @media (max-width:640px){ #plpanel .cols{flex:none;flex-direction:column;gap:14px} #plpanel .left,#plpanel .right{flex:none} #plpanel .right{height:auto} #plpanel input[type=search]{width:100%} #plpanel .x{top:7px;right:7px} #plpanel .songs{max-height:26vh} #plpanel .box{padding:14px} }`});
  const svg=d=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/></svg>', ICON={prev:'M3 5h2.6v14H3zM13.2 5v14L6 12zM21 5v14l-7.2-7z', next:'M18.4 5H21v14h-2.6zM10.8 5v14l7.2-7zM3 5v14l7.2-7z', play:'M7 4.5v15l12-7.5z', pause:'M6.5 5h3.8v14H6.5zM13.7 5h3.8v14h-3.8z'};
  const open=el('button',{id:'player',innerHTML:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 3v12.6a3.6 3.6 0 1 1-2-3.2V7.6L10 9.4v8.7a3.6 3.6 0 1 1-2-3.2V5.4z"/></svg>'}), panel=el('div',{id:'plpanel'}), box=el('div',{className:'box'}), dirIn=el('input',{type:'file',multiple:true,hidden:true,webkitdirectory:true}), fileIn=el('input',{type:'file',multiple:true,hidden:true,accept:'audio/*,video/mp4,.mp3,.mp4,.m4a,.aac,.wav,.ogg,.opus,.flac'}); dirIn.setAttribute('webkitdirectory','');
  for(const i of [dirIn,fileIn]) i.onchange=()=>{ if(i.files.length) fromFiles(i.files); i.value=''; };
  const U={}, clock=s=>{ s=Math.max(0,Math.floor(Number.isFinite(s)?s:0)); return Math.floor(s/60)+':'+String(s%60).padStart(2,'0'); }; let drag=false, q='', lang='';
  const fold=s=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase(), found=()=>{ const w=fold(q).split(/\s+/).filter(Boolean); return songs.map((s,i)=>i).filter(i=>{ const k=songs[i].key||(songs[i].key=fold(songs[i].path+' '+songs[i].name)); return w.every(x=>k.includes(x)); }); };
  function build(){ lang=LANG; open.title=open.ariaLabel=T('音乐播放器','Music player'); const b=(k,p)=>U[k]=el('button',p), ctl=(k,name,fn,big)=>{ const n=b(k,{className:'plctl'+(big?' big':''),title:name,onclick:fn}); n.setAttribute('aria-label',name); n.innerHTML=svg(ICON[k]); return n; }, phone=!('webkitdirectory' in dirIn) || /Android|iPhone|iPad/.test(navigator.userAgent);
    U.seek=el('input',{type:'range',min:0,max:1,step:0.1,value:0,ariaLabel:T('进度','Position'),on:{input:()=>{ drag=true; U.at.textContent=clock(+U.seek.value); },change:()=>{ drag=false; if(url) au.currentTime=+U.seek.value; else { startAt=+U.seek.value; } tick(); U.seek.blur(); }}});
    U.vol=el('input',{type:'range',min:0,max:100,value:Math.round(set.vol*100),ariaLabel:T('音量','Volume'),on:{input:()=>{ set.vol=U.vol.value/100; applyVol(); },change:()=>{ keepSet(); U.vol.blur(); }}});
    U.find=el('input',{type:'search',value:q,placeholder:T('搜索歌名，回车放第一首','Search songs, Enter plays the first'),oninput:()=>{ q=U.find.value; list(); }});
    const gap=(n,...k)=>el('div',{style:'margin-top:'+n+'px'},...k), row=(n,c,...k)=>el('div',{className:'row '+c,style:'margin-top:'+n+'px'},...k);
    const x=b('close',{className:'x',title:T('关闭','Close'),onclick:shut}); x.setAttribute('aria-label',x.title); x.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>';
    box.replaceChildren(el('div',{className:'cols'},
      el('div',{className:'left'}, el('div',{className:'lab',textContent:T('音乐','MUSIC')}), el('div',{className:'dim',textContent:T('放你自己设备上的歌，不会上传。','Your own songs, played from this device. Nothing is uploaded.')}),
        row(10,'wrap', phone?null:b('dir',{className:'hot',textContent:T('选文件夹','Choose a folder'),onclick:pickDir}), b('files',{className:phone?'hot':'',textContent:T('选歌','Choose songs'),onclick:()=>fileIn.click()}), b('allow',{textContent:'',onclick:allow}), b('game',{textContent:'',onclick:()=>set.mine ? game() : toggle()})),
        U.info=el('div',{className:'dim',style:'margin-top:10px'}), U.note=el('div',{className:'dim warn'}),
        U.body=el('div',{}, el('div',{className:'lab',style:'margin-top:16px',textContent:T('正在放','NOW PLAYING')}), U.now=el('div',{className:'now'}),
          row(10,'',U.at=el('span',{className:'t'}),U.seek,U.end=el('span',{className:'t'})), el('div',{className:'dim keys',style:'margin-top:4px',textContent:T('空格 播放 / 暂停 · ← → 前后 5 秒 · A D 上一首 / 下一首','Space: play / pause · ← →: 5 seconds · A D: previous / next')}),
          row(13,'',ctl('prev',T('上一首','Previous'),prev),ctl('play',T('播放 / 暂停','Play / pause'),toggle),ctl('next',T('下一首','Next'),next)),
          U.mode=row(13,'modes',...[['one','单曲循环','Repeat one'],['order','顺序','In order'],['shuffle','随机','Shuffle']].map(([v,z,e])=>{ const n=el('button',{textContent:T(z,e),onclick:()=>{ set.mode=v; au.loop=v==='one'||songs.length===1; keepSet(); draw(); }}); n.dataset.v=v; return n; })),
          phoneVol ? null : row(13,'',el('span',{className:'dim',textContent:T('音量','Volume')}),U.vol),
          phoneVol ? null : gap(12,el('label',{className:'film'},el('input',{type:'checkbox',checked:set.film,onchange:e=>{ set.film=e.target.checked; keepSet(); yieldBgm(); }}),el('span',{},T('录进视频','Record into videos'),el('small',{textContent:T('（不勾就配游戏自带的音乐）',' (off: videos use the game music)')})))))),
      U.right=el('div',{className:'right'}, U.find, U.list=el('div',{className:'songs'}))), x); }
  function list(){ const f=found(), n=f.slice(0,SHOW).map(i=>{ const s=songs[i], d=s.path.split('/').slice(s.file && folder ? 1 : 0,-1).join(' / '), b=el('button',{className:(i===cur?'on':'')+(s.bad?' bad':''),onclick:()=>{ dir=1; note=''; play(go(i)); }},el('span',{textContent:s.name})); if(d && d!==folder) b.append(el('small',{textContent:d})); return b; });
    if(f.length>SHOW) n.push(el('div',{className:'dim',textContent:T('还有 '+(f.length-SHOW)+' 首，用搜索找',(f.length-SHOW)+' more: use the search')})); if(!f.length) n.push(el('div',{className:'dim',textContent:T('没有找到','Nothing found')})); const y=U.list.scrollTop; U.list.replaceChildren(...n); U.list.scrollTop=y; }
  function tick(){ if(panel.style.display!=='flex' || drag) return; const d=url && au.duration>0 && Number.isFinite(au.duration) ? au.duration : 0; U.seek.disabled=!d; U.seek.max=d||1; U.seek.value=startAt||au.currentTime||0; U.at.textContent=clock(startAt||au.currentTime); U.end.textContent=d?clock(d):'-:--'; }
  function draw(){ open.classList.toggle('on',live()); if(panel.style.display!=='flex') return; if(lang!==LANG) build(); const s=songs[cur], has=songs.length>0;
    U.info.textContent=state==='load' ? T('正在读文件夹…','Reading the folder…') : state==='ask' ? T('上次的文件夹：'+handle.name+'，浏览器要你再点一次同意','Last folder: '+handle.name+'. The browser wants one click to read it again') : state==='empty' ? T('这里面没有能放的歌','No playable songs in there') : has ? (folder?folder+' · ':'')+T(songs.length+' 首',songs.length+' songs') : '';
    U.allow.style.display=state==='ask'?'':'none'; U.allow.textContent=T('继续放','Continue'); U.game.style.display=has?'':'none'; U.game.textContent=set.mine ? T('换回游戏音乐','Back to game music') : T('放我的歌','Play my songs'); U.body.style.display=has?'':'none'; U.right.style.display=has?'flex':'none'; box.classList.toggle('wide',has); U.note.textContent=note;
    if(has){ U.now.textContent=s?s.name:'-'; U.play.innerHTML=svg(live()?ICON.pause:ICON.play); U.mode.querySelectorAll('button').forEach(b=>{ b.classList.toggle('hot',b.dataset.v===set.mode); b.setAttribute('aria-pressed',b.dataset.v===set.mode); }); U.find.style.display=songs.length>8?'':'none'; list(); } tick(); }
  function show(){ panel.style.display='flex'; if(lang!==LANG) build(); draw(); const o=U.list && U.list.querySelector('.on'); if(o) o.scrollIntoView({block:'center'}); SETTINGS.hold(); }
  function shut(){ if(panel.style.display!=='flex') return; panel.style.display='none'; SETTINGS.release(); }
  // 面板开着时按键归播放器：空格播放 / 暂停，左右键前后 5 秒；不会传到对局里去
  let tabbed=false; panel.addEventListener('pointerdown',()=>{ tabbed=false; },true);      // 用 Tab 走到按钮上的，空格还是按那个按钮
  addEventListener('keydown',e=>{ if(panel.style.display!=='flex') return; e.stopImmediatePropagation(); if(e.isComposing) return; if(e.key==='Tab') tabbed=true; const typing=e.target===U.find; if(e.key==='Escape'){ shut(); return; } if(typing){ if(e.key==='Enter'){ const f=found(); if(f.length){ dir=1; play(go(f[0])); } } return; } if(e.ctrlKey||e.metaKey||e.altKey) return;
    if(e.key===' ' && !(tabbed && e.target.tagName==='BUTTON')){ e.preventDefault(); if(e.target.blur) e.target.blur(); if(!e.repeat) toggle(); } else if(e.key.toLowerCase()==='a'){ if(!e.repeat) prev(true); } else if(e.key.toLowerCase()==='d'){ if(!e.repeat) next(); } else if((e.key==='ArrowLeft'||e.key==='ArrowRight') && url && e.target.type!=='range'){ e.preventDefault(); au.currentTime=Math.max(0,Math.min((au.duration||0)-0.1,au.currentTime+(e.key==='ArrowLeft'?-5:5))); } },true);
  open.onclick=show; panel.addEventListener('pointerdown',e=>{ if(e.target===panel) shut(); }); panel.append(box); document.head.append(css); document.body.append(panel,dirIn,fileIn); const gear=document.getElementById('settings'); gear.parentNode.insertBefore(open,gear); build();

  // 设置里的开关：关掉就停、收起按钮，游戏音乐回来；歌单留着，再打开还在
  function enable(yes){ on=yes; open.style.display=yes?'':'none'; keys(yes); if(!yes){ loads++; if(url) remember(); au.pause(); shut(); media(); } else if(songs.length && set.mine && set.playing){ if(url) start(); else play(cur<0?following(false):cur,startAt); } else if(!songs.length) wake(); yieldBgm(); draw(); }
  window.PLAYER={ wire, mark, film, films, enable, open:show, relang:()=>{ if(panel.style.display==='flex') draw(); else lang=''; }, fromFiles, next, prev, toggle, info:()=>({on, live:live(), songs:songs.length, cur, name:songs[cur]&&songs[cur].name, mine:set.mine, mode:set.mode, gain, vol:au.volume, at:au.currentTime, dur:au.duration}) };
  applyVol(); enable(true);
})();
