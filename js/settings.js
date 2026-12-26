// js/settings.js  右上角齿轮：语言、主题、声音、画面、出片都在这一个面板里。出片那几个勾选框的行为在 engine.js
(function(){
  const g=id=>document.getElementById(id), save=(k,v)=>{ try{ localStorage.setItem(k,v); }catch(e){} };
  const pick=(id,fn)=>g(id).querySelectorAll('button').forEach(b=>{ b.onclick=()=>{ fn(b.dataset.v); sync(); }; });
  function sync(){
    const mark=(id,v)=>g(id).querySelectorAll('button').forEach(b=>{ b.classList.toggle('on', b.dataset.v===v); b.setAttribute('aria-pressed', b.dataset.v===v); });
    mark('setlang', LANG); mark('settheme', themeMode); g('themehint').style.display = themeMode==='time' ? '' : 'none';
    g('setmusic').checked=BGM.isOn(); g('setsfx').checked=SFX.isOn(); g('setko').checked=koCam; g('setnum').checked=showNums; g('settip').checked=CODEX.show.tip; g('setsay').checked=CODEX.show.note; }
  pick('setlang', v=>{ LANG=v; save(LANG_KEY,v); applyLang(); if(window.PLAYER) PLAYER.relang(); });
  pick('settheme', v=>{ themeMode=v; save(THEME_KEY,v); applyTheme(); });
  g('setmusic').onchange=()=>{ if(g('setmusic').checked!==BGM.isOn()) BGM.toggle(); };
  g('setsfx').onchange=()=>SFX.set(g('setsfx').checked);
  g('setko').onchange=()=>{ koCam=g('setko').checked; save('ctdz_ko', koCam?'1':'0'); };
  g('setnum').onchange=()=>{ showNums=g('setnum').checked; save('ctdz_nums', showNums?'1':'0'); renderList('L'); renderList('R'); };
  g('settip').onchange=()=>CODEX.set('tip', g('settip').checked); g('setsay').onchange=()=>CODEX.set('note', g('setsay').checked);
  // 跟随系统 / 跟随时间：开着页面的时候变了也跟着变
  const again=()=>{ if((themeMode==='system'||themeMode==='time') && themeNow()!==curTheme) applyTheme(); };
  try{ matchMedia('(prefers-color-scheme: light)').addEventListener('change', again); }catch(e){} setInterval(again, 30000);
  const p=g('setpanel'), close=()=>{ p.style.display='none'; };
  let held=false;                                          // 对战中打开设置：先暂停，关掉再继续
  const hold=()=>{ if(running && !paused && !ONLINE.lock && !(ONLINE.sim && ONLINE.sim!=='solo')){ held=true; g('pause').click(); } }, release=()=>{ if(held){ held=false; if(paused && running) g('pause').click(); } };
  const shut=()=>{ close(); release(); };
  g('settings').onclick=()=>{ sync(); p.style.display='flex'; hold(); };
  g('setclose').onclick=shut; p.addEventListener('pointerdown', e=>{ if(e.target===p) shut(); });
  addEventListener('keydown', e=>{ if(p.style.display!=='flex') return; if(e.key==='Escape') shut(); e.stopImmediatePropagation(); }, true);
  window.SETTINGS={ sync, hold, release };
  // 音乐播放器是可选模块（js/player.js）：默认开着，关掉就不加载
  const PKEY='ctdz_player', want=()=>{ try{ return localStorage.getItem(PKEY)!=='0'; }catch(e){ return true; } }, box=g('setplayer');
  const load=()=>{ if(window.PLAYER){ PLAYER.enable(box.checked); return; } if(!box.checked) return; const s=document.createElement('script'); s.src='js/player.js?v='+VERSION; s.onload=()=>{ if(!box.checked) PLAYER.enable(false); }; s.onerror=()=>{ box.checked=false; }; document.head.appendChild(s); };
  box.checked=want(); box.onchange=()=>{ save(PKEY, box.checked?'1':'0'); load(); }; if(document.readyState==='complete') load(); else addEventListener('load', load);
})();
