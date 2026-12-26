/* =====================================================================
   1) 统一度量衡  —— 所有角色只能用这些档位，改这里就能全局调平衡
   ===================================================================== */
const M = {
  size:  { 小:19,  中:26,  大:34  },   // 半径(px) —— 场地小了、球大了，更容易撞上
  hp:    { 低:80,  中:150, 高:260 },   // 生命
  dmg:   { 低:9,   中:17,  高:29  },   // 单次伤害
  range: { 小:45,  中:85,  大:135 },   // AoE / 作用半径
  speed: { 慢:95,  中:160, 快:235 },   // 移动速度(px/s)
};
// 一些固定手感参数
const CONTACT_CD = 0.75;   // 接触伤害冷却(s) —— 防止贴脸瞬间清血
const SWORD_CD   = 0.35;   // 单剑对同一目标的伤害冷却
const AOE_CD     = 0.10;   // 爆炸对同一目标冷却(基本一次)
// —— 随机性框架：每次命中都有暴击几率和伤害浮动，可按单位覆盖(未来"赌徒"高暴击就调这里) ——
const CRIT_CHANCE = 0.15;  // 默认暴击率
const CRIT_MULT   = 2.0;   // 暴击倍数
const DMG_VAR     = 0.15;  // 伤害上下浮动 ±15%
const TURN_RADIUS = 34;    // 允许的最大转弯半径(px)：转向率按 速度/此值 动态提高，防止高速单位绕圈撞不到人

/* =====================================================================
   2) 角色表  —— 数据驱动。加角色 = 往这里 push 一条，不用改引擎
   技能类型：
     none         纯撞击（靠 contact 伤害）
     orbitSwords  绕身飞剑 + 定时御剑激射
     projectileAoe 投掷物，命中敌人/墙壁爆炸，范围AoE
   ===================================================================== */
const ROSTER=[];            // 由 characters/*.js 注册
const SKILLS={};             // 技能注册表：type -> {ai,init,state,cd,badges,tick,draw}
const MECH={};               // 机制注册表：name -> {init,onHurt,onAllyTouch,draw,snap,restore}（见 mechanics/*.js）
const MAPS=[];               // 地图注册表
let pendingSpawns=[];        // 机制在碰撞循环中要新增的单位，循环结束后统一并入 fighters（避免边遍历边改数组）
function registerHero(h){ ROSTER.push(h); }
// 引擎每一步都要读角色设定里的这些可选字段。每个角色写的字段不一样，读起来就慢；上场时统一换成字段齐全、顺序相同的一份（没写的是 undefined）
const HERO_OPT=['id','name','size','hp','hpRaw','hpMul','speed','speedMul','contact','contactRaw','contactCD','atkMul','skill','ai','kiteDist','growth','revive','capHit','reflect','counterRatio','critChance','critMult','luckDodge','unstoppable','windRam','resist','regen','fleeHeal','stallT','mechanic','mechParams','color','emblem'];
const _full=new WeakMap();
function fullHero(c){ let o=_full.get(c); if(!o){ o={}; for(const k of HERO_OPT) o[k]=undefined; Object.assign(o,c); o.def=fullSkill(c.skill.type); _full.set(c,o); _full.set(o,o); } return o; }
// 技能的钩子同理：字段补齐，存在角色设定的 def 上，每一步不用再按名字查表
const SKILL_OPT=['ai','init','state','cd','badges','tick','tickAlways','canRevive','onRevive','onRise','onWipe','rewinds','snapRew','restRew','draw','drawOver','beamColor'], _fullSk=new Map();
function fullSkill(type){ const d=SKILLS[type]; if(!d) return null; let o=_fullSk.get(d); if(!o){ o={}; for(const k of SKILL_OPT) o[k]=undefined; Object.assign(o,d); _fullSk.set(d,o); } return o; }
/* 角色包：每个角色可以写 pack:2 之类的编号（不写 = 第一弹）。选人界面每一弹一个勾选框，
   关掉的包不出现在选人列表、锦标赛和强度测试里。以后出第三弹只要给角色标上 pack:3 就行。 */
const PACK_KEY='ctdz_packs_off';
let packsOff=(()=>{ try{ return JSON.parse(localStorage.getItem(PACK_KEY))||[]; }catch(e){ return []; } })();
function heroPack(c){ return c.custom ? -1 : (c.pack||1); }                 // 自制角色（js/custom.js）不属于任何一弹，记作 -1
function packList(){ return [...new Set(ROSTER.filter(c=>!c.custom).map(heroPack))].sort((a,b)=>a-b); }
// 禁用的角色：不出现在选人、随机、锦标赛和强度测试里（界面在 js/bans.js）
const BAN_KEY='ctdz_ban';
let heroBan=(()=>{ try{ const a=JSON.parse(localStorage.getItem(BAN_KEY)); return new Set(Array.isArray(a)?a:[]); }catch(e){ return new Set(); } })();
function activeRoster(ban){
  ban=ban||heroBan;                                                          // 联机房间用房主那份，由 js/rooms.js 传进来
  const ok=c=>!c.remote && !ban.has(c.id);                 // remote：联机时对方带来的自制角色，只在那一局里用，不进自己的名单
  const on=ROSTER.filter(c=>ok(c) && !packsOff.includes(heroPack(c)));
  if(on.length) return on; const all=ROSTER.filter(ok); return all.length ? all : ROSTER.filter(c=>!c.remote);      // 包全关了或者全禁了就当没关，免得界面空掉
}
function registerSkill(type,def){ SKILLS[type]=def; }
// 代码角色（js/script.js）接进来的几个点；没有这个文件的版本（小游戏）全是空的
const HOOK={ghosts:null, hurt:null, ram:null, die:null, heading:null, paint:null, reset:null};
function registerMap(m){ MAPS.push(m); }
// 机制插件接口：一个复杂机制（如细胞分裂）写成 mechanics/xxx.js，在此注册后，
// 任何角色只要写 mechanic:'xxx' 就能用，完全不必改引擎。钩子见下方 hurt()/碰撞循环。
function registerMechanic(name,def){ MECH[name]=def; }
// 供机制文件调用：登记一个待生成单位（本帧碰撞循环结束后并入战场）
function spawnUnit(u){ pendingSpawns.push(u); }

/* =====================================================================
   3) 胜率存储  —— 只存 {场数, 胜数}，不存每一局，最省空间
   ===================================================================== */
const STORE_KEY = 'ctdz_stats_v1';
let STATS = loadStats();
function loadStats(){
  try{ return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; }
  catch(e){ return {}; }   // file:// 下 Safari 可能禁用，退化为内存
}
function saveStats(){
  try{ localStorage.setItem(STORE_KEY, JSON.stringify(STATS)); }catch(e){}
}
function stat(id){ return STATS[id] || {games:0, wins:0}; }
function winRate(id){ const s=stat(id); return s.games? s.wins/s.games : null; }
function recordResult(winnerIds, loserIds){
  const bump = (id, win)=>{ const s = STATS[id] || (STATS[id]={games:0,wins:0});
    s.games++; if(win) s.wins++; };
  // 每个角色每局只记一次（NvN多份视为同一角色）
  [...new Set(winnerIds)].forEach(id=>bump(id,true));
  [...new Set(loserIds)].forEach(id=>bump(id,false));
  saveStats();
}

/* =====================================================================
   4) 选人界面
   ===================================================================== */
let teams = {L:[], R:[]};        // 每方一个英雄id数组，可混搭、可重复
const MAX_TEAM = 10;
/* ---------- 大乱斗：每个角色自成一队，2 到 10 个一起打，最后站着的赢 ----------
   普通对战的队名还是 'L' / 'R'；大乱斗的队名是 '1' 到 '10'。
   联机房间分队时也走这一套：队名是 '1' 到 '5'，ffa.team 记着每个角色在哪一队（各打各的时没有这一项）。 */
let ffaOn=false;                 // 选人界面上勾没勾
let ffa=null;                    // 正在打的这一局：{ids:[…], names:[队名…], team:[每个角色的队号…], out:{队名:出局时间}, rank:[…]}；普通对战时是 null
const FFA_MAX=10, FFA_TIME=90;   // 最多几个人、单局上限（秒）
const TEAM_COL={L:'#4ea1ff', R:'#ff5a6a', 1:'#4ea1ff', 2:'#ff5a6a', 3:'#5ddc7a', 4:'#ffc145', 5:'#b983ff', 6:'#3fe0d0', 7:'#ff8a3d', 8:'#ff7ac8', 9:'#c8d644', 10:'#d9dee8'};
const TEAM_NAME=[['蓝队','Blue team'],['红队','Red team'],['绿队','Green team'],['黄队','Yellow team'],['紫队','Purple team']], teamNm=t=>L(...(TEAM_NAME[t-1]||[t+'队','Team '+t]));      // 顺序和 TEAM_COL 一样
const ffaIds=()=>teams.L.concat(teams.R).slice(0,FFA_MAX);       // 本地大乱斗：左右两栏选的都算，各打各的
const $ = s=>document.querySelector(s);

/* ---------- 中/英 i18n ---------- */
const THEME_KEY='ctdz_theme';
// 主题：dark / light / system（跟系统）/ time（跟电脑时间，7 点到 19 点用亮色）。curTheme 永远是真正在用的那一个
let themeMode=(()=>{ try{ const v=localStorage.getItem(THEME_KEY); return ['dark','light','system','time'].includes(v)?v:'dark'; }catch(e){ return 'dark'; } })();
function themeNow(){ if(themeMode==='system') return window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  if(themeMode==='time'){ const h=new Date().getHours(); return h>=7 && h<19 ? 'light' : 'dark'; } return themeMode; }
let curTheme=themeNow();
function applyTheme(){
  curTheme=themeNow();
  const R=document.documentElement; if(R.classList) R.classList.add('themeswap');
  R.setAttribute('data-theme', curTheme);
  if(R.classList) requestAnimationFrame(()=>requestAnimationFrame(()=>R.classList.remove('themeswap')));
}
const LANG_KEY='ctdz_lang';
// 语言：手动切过就用存下来的；没切过就跟系统语言走（系统是中文 → 中文，其它 → 英文）
function sysLang(){ const l=((navigator.languages&&navigator.languages[0])||navigator.language||'').toLowerCase(); return l.startsWith('zh')?'zh':'en'; }
let LANG=(()=>{ try{return localStorage.getItem(LANG_KEY)||sysLang();}catch(e){return sysLang();} })();
function L(zh,en){ return LANG==='en'? en : zh; }
const TIER_EN={小:'S',中:'M',大:'L',低:'Lo',高:'Hi',快:'Fast',慢:'Slow'};
function tierL(v){ return LANG==='en'? (TIER_EN[v]||v) : v; }

// 自制角色的名字一律带上"自制"：名字和图标可以随便起，不标的话能冒充内置角色
function cName(c){ return c.custom ? c.name+L('（自制）',' (custom)') : LANG==='en'&&c.i18n? c.i18n.name : c.name; }
// 短名：球下面的标签用。只有带括号的长名字才需要单独给（如 克莱恩（周明瑞）→ 克莱恩），没给就用全名
function cShort(c){ return c.custom ? L('自制·','Custom·')+c.name : LANG==='en'&&c.i18n ? (c.i18n.short||c.i18n.name) : (c.short||c.name); }
function cSrc(c){  return LANG==='en'&&c.i18n? c.i18n.src  : c.src;  }
function cDesc(c){ return LANG==='en'&&c.i18n? c.i18n.desc : c.desc; }
function applyLang(){
  if(window.SETTINGS) SETTINGS.sync();
  if(typeof BANS!=='undefined') BANS.show();
  if(window.touchFold) touchFold();          // 手机选人界面的折叠提示跟着换语言
  renderFilters();
  document.querySelectorAll('[data-zh]').forEach(el=>{
    const s = LANG==='en'? el.getAttribute('data-en') : el.getAttribute('data-zh');
    if(el.tagName==='INPUT') el.placeholder=s;
    else if(el.tagName==='OPTION') el.textContent=s;
    else el.innerHTML=s;
  });
  document.querySelectorAll('.team').forEach(t=>{ t.dataset.empty=L('点下面的角色卡加入，可重复、可混搭','Click hero cards below to add; repeats and mixes allowed'); });
  renderTeam('L'); renderTeam('R'); renderList('L'); renderList('R'); refreshStart(); renderMaps(); renderPacks();
  if($('#battle').style.display==='flex')
    $('#speedhint').textContent = pvpMode
      ? L('P1 WASD+J · P2 方向键+/ · 空格暂停','P1 WASD+J · P2 arrows+/ · Space pause')
      : controlMode
      ? L('WASD 移动 · J 放技能 · 空格暂停 · 1/2/4/8 倍速','WASD move · J skill · Space pause · 1/2/4/8 speed')
      : L('空格暂停 · 数字键 1/2/4/8 切倍速','Space pause · keys 1/2/4/8 speed');
}

// 上场时的真实血量（算上平衡倍率），和对局里的血条一致
const hpOf=c=>Math.round((c.hpRaw!==undefined ? c.hpRaw : tier('hp', c.hp))*(c.hpMul||1)*(BALANCE_HP[c.id]||1));
// 选人卡上的体型、血量、速度、撞击：默认只写档位，设置里打开「显示具体数值」后四项都带数字。血量按真实血量分五档
let showNums=(()=>{ try{ return localStorage.getItem('ctdz_nums')==='1'; }catch(e){ return false; } })();
const withNum=(t,v)=>showNums ? t+' '+Math.round(v) : t;
const hpTier=v=>v<=100 ? L('极低','V.Low') : v<=145 ? L('低','Low') : v<=200 ? L('中','Mid') : v<300 ? L('高','High') : L('极高','V.High');
function badgeRow(c){
  const T=tierL;
  const parts = [`${L('体型','Size')} ${withNum(T(c.size), tier('size',c.size))}`, `${L('血量','HP')} ${withNum(hpTier(hpOf(c)), hpOf(c))}`,
    `${L('速度','Speed')} ${withNum(T(c.speed), tier('speed',c.speed)*(c.speedMul||1)*(c.speedMul ? 1 : moveStyle(c.id).speed))}`,
    `${L('撞击','Ram')} ${withNum(T(c.contact), (c.contactRaw!==undefined ? c.contactRaw : M.dmg[c.contact])*(c.atkMul||1))}`];
  const s=c.skill, def=SKILLS[s.type];
  if(def&&def.badges) parts.push(...def.badges(s,L,tierL));
  if(c.revive && !(c.revive.times>99)) parts.push((c.revive.times||1)>1 ? L('复活'+c.revive.times+'次','Revives x'+c.revive.times) : L('复活一次','Revive once'));
  if(c.growth)                  parts.push(L('越战越强','Scales up'));
  if(c.custom){ const pc=v=>Math.round(v*100)+'%';             // 自制角色加的通用属性也写在卡上
    if(c.unstoppable && !c.baseHas.unstoppable) parts.push(L('不吃控制','Control-immune'));
    if(c.luckDodge && !c.baseHas.luckDodge) parts.push(L('闪避 ','Dodge ')+pc(c.luckDodge));
    if(c.resist) parts.push(L('减伤 ','Resist ')+pc(c.resist));
    if(c.regen) parts.push(L('每秒回血 ','Regen ')+(Math.round(c.regen*1000)/10)+'%');
    if(c.reflect && !c.baseHas.reflect) parts.push(L('反伤 ','Reflect ')+pc(c.reflect));
    if(c.capHit && !c.baseHas.capHit) parts.push(L('单次伤害封顶 ','Hit cap ')+pc(c.capHit));
    if(c.critChance!==undefined && !c.baseHas.critChance) parts.push(L('暴击 ','Crit ')+pc(c.critChance)); }
  return parts.map(t=>`<span class="b">${t}</span>`).join('');
}
function wrLine(c){
  const wr = winRate(c.id); const s = stat(c.id);
  if(wr===null) return `<div class="wr">${L('尚无对战数据','No match data yet')}</div>`;
  return `<div class="wr">${L(s.games+'场 · 胜率 '+(wr*100).toFixed(0)+'%', s.games+' games · '+(wr*100).toFixed(0)+'% WR')}</div>`;
}
// 拼音排序：i18n.name 就是罗马音，直接拿来当排序键
function heroSortKey(c){ return ((c.i18n && c.i18n.name) || c.name || '').toLowerCase(); }
// 搜索：名字、书名、英文名、拼音（全拼、中间带空格、只打首字母都行）
function heroMatch(c, q){           // q 已经去掉首尾空格并转成小写
  return !q || c.name.toLowerCase().includes(q) || cName(c).toLowerCase().includes(q) || c.src.toLowerCase().includes(q) || cSrc(c).toLowerCase().includes(q) || heroSortKey(c).includes(q)
    || PINYIN.match(c.name, q) || PINYIN.match(c.src, q); }
// 选人卡左侧的小头像：角色主色 + 专属图腾
function heroAvatar(c, px){
  const cv=document.createElement('canvas');
  cv.width=px; cv.height=px;
  cv.style.width=px+'px'; cv.style.height=px+'px';
  cv.style.flex='0 0 auto'; cv.style.borderRadius='50%';
  const g=cv.getContext('2d'), R=px/2;
  g.beginPath(); g.arc(R,R,R-1.5,0,6.283);
  g.fillStyle=c.color||'#8d99ae'; g.fill();
  g.strokeStyle='rgba(0,0,0,.35)'; g.lineWidth=2; g.stroke();
  if(c.emblem) drawEmblem(g, c.emblem, R, R, R*0.62, 'rgba(15,18,26,.82)');
  return cv;
}
// 选人界面顶上的筛选：按弹、按定位各选一个（再点一次取消），两边的列表一起筛
const listFilter={L:{pack:0, tag:''}, R:{pack:0, tag:''}};
const TAG_NAMES={melee:['近战','Melee'], ranged:['远程','Ranged'], summon:['召唤','Summoner'], growth:['成长','Scaling'], control:['控制','Control'], tank:['肉盾','Tank']};
function heroTags(c){
  const ai=c.ai || (SKILLS[c.skill.type]||{}).ai || 'chase';
  const t=[ai==='kite' ? 'ranged' : 'melee'];
  for(const k in HERO_TAGS) if(HERO_TAGS[k].includes(c.id)) t.push(k);
  return t;
}
const filterBox={}; for(const k of ['L','R']){ filterBox[k]=document.createElement('div'); filterBox[k].className='filt'; }
function renderFilters(){                              // 列表最上面的灰块，跟着列表一起滑走；左右各筛各的
  const CN=['零','一','二','三','四','五','六','七','八','九','十'], packs=packList().filter(n=>!packsOff.includes(n)), own=ROSTER.some(c=>c.custom && !c.remote);
  for(const side of ['L','R']){
    const box=filterBox[side], F=listFilter[side]; box.innerHTML=''; if(F.pack===-1 && !own) F.pack=0;
    const add=(text,on,fn)=>{ const b=document.createElement('button'); b.textContent=text; if(on) b.className='primary'; b.setAttribute('aria-pressed',on); b.onclick=()=>{ fn(); renderFilters(); renderList(side); }; box.appendChild(b); };
    if(packs.length>1) for(const n of packs) add(L('第'+(CN[n]||n)+'弹','Set '+n), F.pack===n, ()=>{ F.pack = F.pack===n ? 0 : n; });
    if(own) add(L('自制','Custom'), F.pack===-1, ()=>{ F.pack = F.pack===-1 ? 0 : -1; });
    for(const k in TAG_NAMES) add(L(TAG_NAMES[k][0],TAG_NAMES[k][1]), F.tag===k, ()=>{ F.tag = F.tag===k ? '' : k; });
  }
}
function renderList(side){
  const q = $(side==='L'?'#lsearch':'#rsearch').value.trim().toLowerCase();
  const box = $(side==='L'?'#llist':'#rlist'), F=listFilter[side];
  box.replaceChildren(filterBox[side]);
  activeRoster().filter(c=> (!F.pack || heroPack(c)===F.pack) && (!F.tag || heroTags(c).includes(F.tag)))
    .filter(c=> heroMatch(c,q))
    .slice().sort((a,b)=> heroSortKey(a).localeCompare(heroSortKey(b)))
    .forEach(c=>{
      const el = document.createElement('div');
      const cnt = teams[side].filter(x=>x===c.id).length;
      el.className = 'card' + (cnt?' sel':'');
      const head=document.createElement('div');
      head.style.cssText='display:flex;align-items:center;gap:8px';
      head.appendChild(heroAvatar(c, 30));
      const txt=document.createElement('div');
      txt.innerHTML=`<span class="nm">${cName(c)}</span><span class="src">${cSrc(c)}</span>${cnt?`<span class="src" style="color:var(--gold)">×${cnt}</span>`:''}`;
      head.appendChild(txt);
      el.appendChild(head);
      const rest=document.createElement('div');
      rest.innerHTML=`<div class="badges">${badgeRow(c)}</div>
        <div class="desc">${cDesc(c)}</div>${wrLine(c)}`;
      if(typeof CODEX!=='undefined') CODEX.card(rest, c);           // 设置里打开了才有：应对方法、评价
      el.appendChild(rest);
      el.onclick = ()=>{ if(teams[side].length<MAX_TEAM){ teams[side].push(c.id); renderTeam(side); renderList(side); refreshStart(); } };
      box.appendChild(el);
    });
}
function renderTeam(side){
  const box = $(side==='L'?'#lteam':'#rteam'); box.innerHTML='';
  teams[side].forEach((id,idx)=>{
    const chip=document.createElement('span');
    chip.className='chip';
    const c=ROSTER.find(x=>x.id===id);
    if(c && c.color){ const dot=document.createElement('span');
      dot.style.cssText='display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;vertical-align:middle;background:'+c.color;
      chip.appendChild(dot); }
    chip.appendChild(document.createTextNode(nm(id)+' ×'));
    chip.title='点击移除';
    chip.onclick=()=>{ teams[side].splice(idx,1); renderTeam(side); renderList(side); refreshStart(); };
    box.appendChild(chip);
  });
  // 凑成的羁绊：写清是谁、加多少
  let b=$(side==='L'?'#lbond':'#rbond'); if(!b){ b=document.createElement('div'); b.id=side==='L'?'lbond':'rbond'; b.className='bonds'; box.after(b); }
  b.innerHTML=''; for(const g of ffaOn ? [] : BONDS.active(teams[side])){ const d=document.createElement('div'), n=document.createElement('b'); n.textContent=L('羁绊 · '+g.zh, 'Bond · '+g.en); d.appendChild(n);
    d.appendChild(document.createTextNode('　'+g.ids.map(id=>nm(id)+' +'+Math.round((BONDS.mult(BONDS.mates(id,teams[side]).length)-1)*100)+'%').join(L('、',', ')))); b.appendChild(d); }
}
function refreshStart(){
  const label=s=> teams[s].length? L(teams[s].length+'人', teams[s].length+' unit'+(teams[s].length>1?'s':'')) : '';
  $('#lpick').textContent=label('L'); $('#rpick').textContent=label('R');
  $('#start').disabled = ffaOn ? ffaIds().length<2 : !(teams.L.length && teams.R.length);
}
$('#lsearch').oninput = ()=>renderList('L');
$('#rsearch').oninput = ()=>renderList('R');
$('#ctrlmode').onchange = (e)=>{ controlMode=e.target.checked; if(controlMode){ pvpMode=false; $('#pvpmode').checked=false; } };
$('#ffamode').onchange = (e)=>{ ffaOn=e.target.checked; renderTeam('L'); renderTeam('R'); refreshStart(); };
$('#recmode').onchange = (e)=>{ recMode=e.target.checked; };
$('#tourney').onclick = ()=>{ tourStart(null); };
$('#pvpmode').onchange = (e)=>{ pvpMode=e.target.checked; if(pvpMode){ controlMode=false; $('#ctrlmode').checked=false; } };
$('#clearL').onclick = ()=>{ teams.L=[]; renderTeam('L'); renderList('L'); refreshStart(); };
$('#clearR').onclick = ()=>{ teams.R=[]; renderTeam('R'); renderList('R'); refreshStart(); };
$('#resetstats').onclick = ()=>{ if(confirm(L('清空所有胜率数据？','Clear all win-rate data?'))){ STATS={}; saveStats(); renderList('L'); renderList('R'); } };
$('#start').onclick = ()=> startMatch();

// ---- 强度测试台交互 ----
let lastTest=null;   // 存最近一次结果供导出
$('#gear').onclick = ()=>{ $('#testpanel').style.display='flex'; syncTestUI(); };
// 「每对打几遍」只在真要现场打的时候出现：勾了全部重新打、有自制角色、或者这张地图没有存好的表
function syncTestUI(){ const all=$('#testredo').checked || !bakedMatrix(1), own=activeRoster().some(c=>c.custom);
  $('#testrepbox').style.display = all||own ? '' : 'none'; $('#testreplabel').textContent = all ? L('每对打','Each pair plays') : L('自制角色每对打','Custom heroes play'); }
$('#testredo').onchange = ()=>syncTestUI();
$('#closetest').onclick = ()=>{ $('#testpanel').style.display='none'; };
function setRepBtns(dis){ for(const q of ['#teststart','#testreps','#testredo','#tsMinus','#tsPlus']) $(q).disabled=dis; }

function nm(id){ const c=ROSTER.find(x=>x.id===id); return c? cName(c) : id; }
function testRows(res){
  return res.ids.map(id=>{ const v=res.rec[id];
    // 胜率按「每个对手一票」算：存好的和现场打的局数不一样，直接加总会让打得多的对手占便宜
    let s=0,n=0; for(const o of res.ids) if(o!==id){ s+=res.beat[id][o]/res.runs[id][o]; n++; }
    return {id, name:nm(id), g:v.g, w:v.w, d:v.d, wr:n? s/n : 0}; })
    .sort((a,b)=>b.wr-a.wr);
}
function renderTest(res, secs){
  const rows=testRows(res);
  let h=`<table><tr><th>#</th><th>${L('角色','Hero')}</th><th>${L('胜率','WR')}</th><th>${L('胜/平/负','W/D/L')}</th><th style="width:100px">${L('强度','Power')}</th></tr>`;
  rows.forEach((r,i)=>{ h+=`<tr><td>${i+1}</td><td>${r.name}</td>`+
    `<td>${(r.wr*100).toFixed(0)}%</td><td>${r.w}/${r.d}/${r.g-r.w-r.d}</td>`+
    `<td><div class="bar" style="width:${Math.round(r.wr*100)}%"></div></td></tr>`; });
  h+='</table>';
  $('#testresults').innerHTML=h;
  const how = res.live && res.baked ? L('每对 '+res.baked+' 局，自制角色每对 '+res.REP+' 局',res.baked+' matches per pair, '+res.REP+' for custom heroes') : L('每对 '+(res.baked||res.REP)+' 局',(res.baked||res.REP)+' matches per pair');
  $('#testprog').textContent=L('完成 · '+res.ts+'v'+res.ts+' · '+mName(curMap)+' · '+how+' · 用时 '+secs+' 秒','Done · '+res.ts+'v'+res.ts+' · '+mName(curMap)+' · '+how+' · '+secs+'s');
  $('#testexport').style.display='flex';
}
function testJSON(res){
  const rows=testRows(res);
  // 克制关系矩阵：行角色对列角色的胜率%
  const matrix={};
  res.ids.forEach(a=>{ matrix[nm(a)]={}; res.ids.forEach(b=>{ if(a!==b)
    matrix[nm(a)][nm(b)]=Math.round(res.beat[a][b]/res.runs[a][b]*100); }); });
  return JSON.stringify({ _note:'超时空对战强度测试', savedAt:new Date().toISOString(),
    对战规模:res.ts+'v'+res.ts, 地图:mName(curMap), 每对遍数:res.live?res.REP:res.baked,
    强度榜:rows.map(r=>({角色:r.name, 胜率:+(r.wr*100).toFixed(1), 胜:r.w, 平:r.d, 负:r.g-r.w-r.d, 场次:r.g})),
    克制矩阵_行胜列的胜率百分比:matrix }, null, 2);
}
let testTs=1;
function updateTsLabel(){ $('#tsVal').textContent=testTs+'v'+testTs; }
$('#tsMinus').onclick=()=>{ testTs=Math.max(1,testTs-1); updateTsLabel(); };
$('#tsPlus').onclick =()=>{ testTs=Math.min(MAX_TEAM,testTs+1); updateTsLabel(); };
async function runTest(REP){
  running=false; cancelAnimationFrame(animId);
  setRepBtns(true); $('#testexport').style.display='none'; $('#testresults').innerHTML='';
  const t0=performance.now(), ts=testTs; await loadTeamRates(ts);
  runStrengthTestAsync(REP, ts,
    prog=>{ $('#testprog').textContent=L('测试中… ','Testing… ')+Math.round(prog*100)+'%'; },
    res=>{ fighters=[]; projectiles=[]; swords=[]; explosions=[]; meteors=[];
      lastTest=res;
      renderTest(res, ((performance.now()-t0)/1000).toFixed(1)); setRepBtns(false); });
}
$('#teststart').onclick = ()=>runTest(+$('#testreps').value);
$('#copytest').onclick = async ()=>{ if(!lastTest) return;
  try{ await navigator.clipboard.writeText(testJSON(lastTest)); flash($('#copytest'),'已复制✓'); }
  catch(e){ flash($('#copytest'),'复制失败'); } };
$('#exporttest').onclick = ()=>{ if(!lastTest) return;
  const blob=new Blob([testJSON(lastTest)],{type:'application/json'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob);
  a.download='强度测试.json'; a.click(); URL.revokeObjectURL(a.href); flash($('#exporttest'),'已下载✓'); };

// ---- 胜率数据导出/导入：让数据能离开浏览器，交给我读 ----
function statsJSON(){
  return JSON.stringify({ _note:'超时空对战胜率数据', savedAt:new Date().toISOString(),
    schema:'{ 角色id: {games:场数, wins:胜数} }', stats:STATS }, null, 2);
}
function flash(btn,msg){ const o=btn.textContent; btn.textContent=msg; setTimeout(()=>btn.textContent=o,1200); }
function refreshRaw(){ const t=$('#rawstats'); if(t.style.display!=='none') t.value=statsJSON(); }
$('#copystats').onclick = async ()=>{
  const s=statsJSON();
  try{ await navigator.clipboard.writeText(s); flash($('#copystats'),'已复制✓'); }
  catch(e){ const t=$('#rawstats'); t.style.display='block'; t.value=s; t.focus(); t.select();
    flash($('#copystats'),'请手动复制↓'); }
};
$('#exportstats').onclick = ()=>{
  const blob=new Blob([statsJSON()],{type:'application/json'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob);
  a.download='胜率数据.json'; a.click(); URL.revokeObjectURL(a.href);
  flash($('#exportstats'),'已下载✓');
};
$('#importbtn').onclick = ()=>$('#importfile').click();
$('#importfile').onchange = e=>{
  const f=e.target.files[0]; if(!f){ return; }
  const r=new FileReader();
  r.onload = ()=>{ try{ const o=JSON.parse(r.result); const s=o.stats||o;
      if(typeof s!=='object'||Array.isArray(s)) throw 0;
      STATS=s; saveStats(); renderList('L'); renderList('R'); refreshRaw(); flash($('#importbtn'),'已导入✓'); }
    catch(err){ flash($('#importbtn'),'格式错误✗'); } };
  r.readAsText(f); e.target.value='';
};
$('#toggleraw').onclick = ()=>{ const t=$('#rawstats'); const show=t.style.display==='none';
  t.style.display=show?'block':'none'; if(show) t.value=statsJSON(); };

/* =====================================================================
   5) 战斗引擎  —— 引擎层已按"队伍数组"设计，NvN 天然支持
   ===================================================================== */
const cv = $('#arena');
let ctx = cv.getContext('2d');        // let 而非 const：截图时要临时指向离屏画布
const screenCtx = ctx;                // 屏幕上那块画布的 context，截图完要还原回来
let W = cv.width, H = cv.height;
/* ---------- 地图 ---------- */
// 画布比场地高一截：上下各留一条边，人贴着顶上时血条、贴着底下时名字才不会被切掉。场地坐标不变，只是画的时候往下挪 PT
const PT=30, PB=22, VH=()=>H+PT+PB, fillAll=()=>ctx.fillRect(0,-PT,W,VH());
let curMap = null;
// 平衡表按地图存。自制地图没有自己的表，借最像的那张内置地图的（m.bal）
const balId=()=>curMap ? curMap.bal||curMap.id : '';
function applyMap(m){
  curMap = m; W = m.w; H = m.h; cv.width = m.w; cv.height = VH();
}
function mName(m){ return LANG==='en' && m.nameEn ? m.nameEn : m.name; }
/* ---------- 场地形状：rect(默认) / circle / diamond ---------- */
function arenaShape(){ return (curMap && curMap.shape) || 'rect'; }
// 点是否在场地外（投射物用）
function outOfArena(x, y){
  const cx=W/2, cy=H/2, s=arenaShape();
  if(s==='circle')  return Math.hypot(x-cx, y-cy) > Math.min(W,H)/2;
  if(s==='diamond') return Math.abs(x-cx)/(W/2) + Math.abs(y-cy)/(H/2) > 1;
  return x<0 || x>W || y<0 || y>H;
}
// 把单位约束在场地内并反弹；返回是否撞到了边界
function confine(f){
  const cx=W/2, cy=H/2, s=arenaShape();
  if(s==='circle'){
    const R=Math.min(W,H)/2-2, d=Math.hypot(f.x-cx,f.y-cy);
    if(d > R-f.r){
      const nx=(f.x-cx)/(d||1), ny=(f.y-cy)/(d||1);
      f.x=cx+nx*(R-f.r); f.y=cy+ny*(R-f.r); reflect(f,nx,ny); return true;
    }
    return false;
  }
  if(s==='diamond'){
    const a=W/2-2, b=H/2-2, dx=f.x-cx, dy=f.y-cy;
    const inset=f.r*(1/a+1/b), v=Math.abs(dx)/a+Math.abs(dy)/b, lim=1-inset;
    if(v > lim){
      const gx=Math.sign(dx)/a, gy=Math.sign(dy)/b, m=Math.hypot(gx,gy)||1;
      const ux=gx/m, uy=gy/m, over=(v-lim)*Math.min(a,b);
      f.x-=ux*over; f.y-=uy*over; reflect(f,ux,uy); return true;
    }
    return false;
  }
  let hit=false;
  if(f.x-f.r<0){ f.x=f.r; f.vx=Math.abs(f.vx); hit=true; }
  if(f.x+f.r>W){ f.x=W-f.r; f.vx=-Math.abs(f.vx); hit=true; }
  if(f.y-f.r<0){ f.y=f.r; f.vy=Math.abs(f.vy); hit=true; }
  if(f.y+f.r>H){ f.y=H-f.r; f.vy=-Math.abs(f.vy); hit=true; }
  return hit;
}
/* ---------- 障碍：圆形 {x,y,r} 或 方形 {x,y,w,h}（中心坐标）---------- */
function obstacleAt(x, y, r){
  if(!curMap || !curMap.obstacles) return null;
  for(const o of curMap.obstacles){
    if(o.r!==undefined){ if(Math.hypot(x-o.x, y-o.y) < o.r + r) return o; }
    else if(Math.abs(x-o.x) < o.w/2+r && Math.abs(y-o.y) < o.h/2+r) return o;
  }
  return null;
}
function resolveObstacles(f){
  const o = obstacleAt(f.x, f.y, f.r);
  if(!o) return;
  if(o.r!==undefined){                       // 圆形：沿径向推出
    const dx=f.x-o.x, dy=f.y-o.y, d=Math.hypot(dx,dy)||1;
    const nx=dx/d, ny=dy/d;
    f.x=o.x+nx*(o.r+f.r+0.5); f.y=o.y+ny*(o.r+f.r+0.5);
    reflect(f, nx, ny);
  } else {                                   // 方形：沿穿透最浅的轴推出
    const px=(o.w/2+f.r)-Math.abs(f.x-o.x), py=(o.h/2+f.r)-Math.abs(f.y-o.y);
    if(px < py){ const s=Math.sign(f.x-o.x)||1; f.x=o.x+s*(o.w/2+f.r+0.5); reflect(f,1,0); }
    else       { const s=Math.sign(f.y-o.y)||1; f.y=o.y+s*(o.h/2+f.r+0.5); reflect(f,0,1); }
  }
}
/* ---------- 主题配色（画布内的颜色随亮/暗主题切换）---------- */
const THEME={
  dark:  { bg:'#090b10', grid:'#1b2230', edge:'#2a3242', obs:'#232a38', obsEdge:'#3b465c', text:'#ffffff', textOut:'rgba(6,8,12,.85)' },
  light: { bg:'#f2f5fa', grid:'#dfe5ee', edge:'#b9c2d0', obs:'#cfd7e4', obsEdge:'#9aa6b8', text:'#0d1017', textOut:'rgba(255,255,255,.9)' },
};
function pal(){ return THEME[curTheme]||THEME.dark; }
let fighters=[], projectiles=[], swords=[], explosions=[], meteors=[], bullets=[], bolts=[];
let running=false, paused=false, lastT=0, animId=null, battleT=0, speedMul=1, headless=false;
let controlMode=false, pvpMode=false, keyState={}, players={1:null,2:null};   // 操控/本地PvP
const touchVec={1:{x:0,y:0},2:{x:0,y:0}};          // 触屏摇杆的方向（js/touch.js 写，这里读）；没碰摇杆时是 0,0
/* ---------- 录制模式：出片用（隐藏UI、放大名字、飘伤害、开场标题卡）---------- */
let recMode=false, floaters=[], introT=0, introInfo=null, lastWinSide=null;
// recMode 管画布内的表现（大名字/飘伤害/标题卡）；hudHidden 单独管按钮栏是否隐藏。
// 分开是因为锦标赛要开 recMode，但玩家仍然需要看得见倍速按钮。
let hudHidden=false;
// 每场之间的"某某获胜"卡
let outroT=0, outroInfo=null, outroNext=null, outroKeep=null;       // outroKeep：单场录像的结算卡一直留到视频结束，不再收回去
// 双人按键：P1=左队首(WASD+J)，P2=右队首(方向键+ / )
const P_KEYS={ 1:{up:'w',down:'s',left:'a',right:'d',cast:'j'},
               2:{up:'arrowup',down:'arrowdown',left:'arrowleft',right:'arrowright',cast:'/'} };
const MATCH_MAX=60;   // 单局上限(秒)，防止双护盾流等无限僵持

let dmgK=1;        // 正在出手的角色的伤害倍率：只有强制平衡过的自制角色才不是 1（见 tickSkill）
function tier(kind, key){ return kind==='dmg' ? M.dmg[key]*dmgK : M[kind][key]; }

// 每个角色固定的一点走位个性（由 id 算出，每局都一样，不影响平衡测试的可重复性）：
// 同一类 AI 的角色速度、转向、拉扯距离、绕行幅度各差一点，不然同屏几个人动作完全同步
function moveStyle(id){
  let h=2166136261; for(let i=0;i<id.length;i++){ h^=id.charCodeAt(i); h=Math.imul(h,16777619); }
  const u=k=>{ h^=h<<13; h^=h>>>17; h^=h<<5; return ((h>>>0)%1000)/999; };
  return { speed:0.95+0.10*u(), seek:0.85+0.30*u(), kite:0.88+0.24*u(), strafe:0.7+0.6*u(), curve:0.22*u(), wFreq:1.6+2.2*u(), wAmp:0.05+0.13*u(), wPhase:6.283*u() };
}
const _moveStyles={};
class Fighter{
  constructor(c, team, x, y){
    c=fullHero(c); this.c=c; this.team=team; this.id=c.id;
    // 各种技能后来才会往身上加的字段，先全部占好位：所有角色长得一样，引擎读字段快得多（值还是 undefined，不影响任何判断）
    this.realm=this.downT=this.rew=this.kb=this.confT=this.confA=this.revives=this.colony=this.isSummon=this.summonLife=this.owner=this._hp0=this.hzC=this.cornerDir=this.cornerT=this.blockFlash=
      this.flipT=this.flipFlash=this._scd=this.dodgeP=this.luckFlash=this.burst=this.bornAt=this.xqPoison=this.antiHeal=this.antiHealT=this.ud=this.tb=this.pick=this._u=this.boS=this.boP=this.boK=this.go=this.mh0=this.gx=this.skin=undefined; this.boT=0; this.zm=1;
    this.r = tier('size', c.size);
    // 血量/撞击：默认走档位；也允许 hpRaw/contactRaw 直接给精确值（机制型角色用）
    this.maxHp = (c.hpRaw!==undefined ? c.hpRaw : tier('hp', c.hp)) * (c.hpMul||1) * (BALANCE_HP[c.id]||1);   // BALANCE_HP：js/balance.js 里的平衡微调表
    this.hp = this.maxHp;
    this.contact = (c.contactRaw!==undefined ? c.contactRaw : M.dmg[c.contact]) * (c.atkMul||1);
    this.baseContact = this.contact;              // 成长型用
    this.revived = false;                         // 复活是否已用
    this.contactCD = c.contactCD || CONTACT_CD;   // 可按单位自定义撞击冷却
    this.critChance = c.critChance!=null ? c.critChance : CRIT_CHANCE;
    this.critMult   = c.critMult!=null ? c.critMult : CRIT_MULT;
    this.dmgMult = 1;
    this.mv = c.speedMul ? null : (_moveStyles[c.id] || (_moveStyles[c.id]=moveStyle(c.id)));   // 炮台这类定身单位不加个性
    this.speed = tier('speed', c.speed) * (c.speedMul||1) * (this.mv? this.mv.speed : 1);   // 可按单位加速（近战提速）
    // 索敌转向速度(rad/s)：追击型更黏，拉扯型灵活
    this.seek = (c.ai==='kite'||['orbitSwords','projectileAoe','entangle','chargeNuke'].includes(c.skill.type)) ? 3.0 : 2.4;
    if(this.mv) this.seek*=this.mv.seek;
    this.fleeing=false;                            // 韩立二阶段用
    this.strafe = Math.random()<0.5? 1 : -1;       // 绕圈方向，避免抖动
    const a = Math.random()*Math.PI*2;
    this.x=x; this.y=y; this.vx=Math.cos(a)*this.speed; this.vy=Math.sin(a)*this.speed;
    this.cd = {};                        // 接触伤害冷却表 key->剩余时间
    // 被动状态：缠绕(slow/dot)、石化(stun)、护盾(shield)
    this.slowT=0; this.slowMul=1; this.dotT=0; this.dot=0; this.stunT=0; this.entTag=false; this.dodgeT=0;
    this.markT=0; this.markMul=1; this.counterT=0; this.auraBuff=0; this.erode=0;  // 标记/反震/光环/时光侵蚀
    this.silT=0;                         // 封印（沉默）：期间技能停摆，仍可移动和撞击
    this.weak=0;                         // 被压制：本帧输出伤害降低的比例（领域类技能每帧填，每帧清零）
    this.sap=0;                          // 被噬魂：输出伤害被永久偷走的比例
    this.takeMul=1;                      // 受到伤害的倍率（入魔时 >1，转佛时 <1）
    this.blocks=0;                       // 星魂护体：还能挡几次单体攻击
    this.cdSlowT=0; this.cdSlowMul=1;    // 时空印记：技能冷却变慢
    this.aiOverride=null;                // 技能可在对局中临时改写 AI 原型（如宁缺射完箭后改为贴身）
    const st = c.skill;
    if(st.type==='shield'){ this.maxShield=st.shieldAmt; this.shield=st.shieldAmt; }
    else { this.maxShield=0; this.shield=0; }
    // 技能状态：t=当前阶段剩余时间；phase 供 orbitSwords 用
    const def=c.def||{}; this.pick=AI_PICK[c.id];
    const t0 = def.init? def.init(st) : 0;
    this.sk = Object.assign({ang:Math.random()*6.28, swordCd:{}, phase:'orbit', t:t0,
      swinging:false, swingProg:0, aim:0, tether:null, tetherT:0, beam:null},
      def.state? def.state(st) : {});   // 占卜计时
    this.color = TEAM_COL[team] || '#ff5a6a';
    this.player = false; this.pnum = 0; this.castQueued = false;   // 玩家操控 / 玩家编号 / 施法请求
    // 机制插件：角色声明 mechanic:'名字' 即挂上（见 mechanics/*.js 与 registerMechanic）
    this.mechDef = c.mechanic ? (MECH[c.mechanic]||null) : null;
    this.mechP   = c.mechParams || {};
    if(this.mechDef && this.mechDef.init) this.mechDef.init(this, this.mechP);
  }
  alive(){ return this.hp>0; }
  curSpeed(){ let s=this.boT>0 ? this.speed*this.boS : this.speed; if(this.gx!==undefined) s*=this.gx.s; if(this.zm!==1) s*=this.zm; return this.slowT>0 ? s*this.slowMul : s; }
  enemies(){ const F=fighters, rm=this.realm||0, tm=this.team, o=[]; for(let i=0;i<F.length;i++){ const f=F[i]; if(f.hp>0 && f.team!==tm && (f.realm||0)===rm) o.push(f); } return o; }   // realm：被拉进鬼域的人和域外的人互相选不中
  nearestEnemy(){
    let best=null,bd=1e9;
    const F=fighters, rm=this.realm||0, x=this.x, y=this.y, tm=this.team;
    for(let i=0;i<F.length;i++){ const e=F[i]; if(!(e.hp>0) || e.team===tm || (e.realm||0)!==rm) continue; const d=(e.x-x)*(e.x-x)+(e.y-y)*(e.y-y); if(d<bd){bd=d;best=e;} }
    return best;
  }
}

// 出生点：人少时和以前一样站成一列；一列站不下（上下会叠在一起）就自动分成多列错开。
// 返回 n 个 [x,y]。maxR = 这一队里最大的半径。
function spawnSpots(n, side, maxR){
  const need=2*maxR+24, out=[];          // 球的直径 + 头顶血条和脚下名字的位置
  const base = side==='L' ? W*0.22 : W*0.78, gapX=2*maxR+6;
  const lo = side==='L' ? maxR+4 : W/2+maxR+4, hi = side==='L' ? W/2-maxR-4 : W-maxR-4;   // 不越过中线、不贴墙
  const maxCols=Math.max(1, Math.min(4, Math.floor((hi-lo)/gapX)+1));    // 半场横向最多放得下几列（窄地图只有 1 列）
  let cols=1;
  while(cols<maxCols && H/(Math.ceil(n/cols)+1) < need) cols++;
  for(let i=0;i<n;i++){
    const c=i%cols, row=Math.floor(i/cols), inCol=Math.ceil((n-c)/cols);    // 这一列一共站几个
    let x=base+(c-(cols-1)/2)*gapX;
    if(hi>lo) x=Math.max(lo, Math.min(hi, x));
    out.push([x, H*(row+1)/(inCol+1)]);
  }
  return out;
}
// 大乱斗的出生点：在场地里撒一层格点，去掉柱子、熔岩和墙边的，再一个个挑离别人最远的。挑完打乱顺序，谁都不固定占好位置
function ffaGrid(maxR){
  const ok=[], step=14, m=maxR+10;
  const free=(x,y,q)=>!obstacleAt(x,y,maxR+q) && !(curMap && curMap.hazards && curMap.hazards.some(h=>Math.hypot(x-h.x,y-h.y)<h.r+maxR+q));
  for(let y=m;y<=H-m;y+=step) for(let x=m;x<=W-m;x+=step) if([[m,0],[-m,0],[0,m],[0,-m]].every(([a,b])=>!outOfArena(x+a,y+b)) && free(x,y,6)) ok.push([x,y]);
  if(!ok.length) ok.push([W/2,H/2]); return ok; }
function ffaSpots(n, maxR){
  const ok=ffaGrid(maxR), out=[]; let best=ok[0], bd=-1; for(const p of ok){ const d=Math.hypot(p[0]-W/2,p[1]-H/2); if(d>bd){ bd=d; best=p; } } out.push(best);
  while(out.length<n){ bd=-1; for(const p of ok){ let d=1e9; for(const o of out) d=Math.min(d,Math.hypot(p[0]-o[0],p[1]-o[1])); if(d>bd){ bd=d; best=p; } } out.push(best); }
  for(let i=out.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)), t=out[i]; out[i]=out[j]; out[j]=t; }
  return out.map(p=>p.slice());
}
// 分队的出生点：两队就左右各半场，和普通对战一样；三队以上每队先占一个互相离得最远的角，再围着它站。team 是每个角色的队号
function teamSpots(team, maxR){
  const names=[...new Set(team)].sort(), out=[], of=t=>team.map((x,i)=>x===t?i:-1).filter(i=>i>=0);
  if(names.length===2){ const LR=Math.random()<0.5 ? ['L','R'] : ['R','L']; names.forEach((t,k)=>{ const m=of(t), s=spawnSpots(m.length, LR[k], maxR); m.forEach((i,j)=>{ out[i]=s[j]; }); }); return out; }
  const ok=ffaGrid(maxR), home=ffaSpots(names.length, maxR), used=[], left=names.map(of);
  for(let turn=0; left.some(a=>a.length); turn++) names.forEach((t,k)=>{ if(!left[k].length) return; const [hx,hy]=home[k]; let best=null;      // 一队放一个轮着来，谁也不会把别人的地方占光
    for(let gap=2*maxR+16; !best; gap*=0.8){ let bd=1e9; for(const p of ok){ if(used.some(u=>Math.hypot(u[0]-p[0],u[1]-p[1])<gap)) continue; const d=Math.hypot(p[0]-hx,p[1]-hy); if(d<bd){ bd=d; best=p; } } if(gap<1) best=best||ok[0]; }
    used.push(best); out[left[k].shift()]=best.slice(); });
  return out; }
/* ---------- 开场卡：标题 + 双方每个角色的技能一句话 ---------- */
// 技能一句话 = 角色描述的第一句
function skillLine(c){
  const t=(cDesc(c)||'').replace(/\*\*/g,'').trim();
  // 取开头的句子：第一句太短（讲不清机制）就把下一句也带上，够一定长度为止
  const parts = LANG==='en' ? (t.match(/[^.!?]+[.!?]+(\s|$)/g)||[t]) : (t.match(/[^。]+。?/g)||[t]);
  const need = LANG==='en' ? 90 : 30;
  let out=''; for(const p of parts){ out+=p; if(out.trim().length>=need) break; }
  return out.trim();
}
// 按宽度折行（中文逐字、英文逐词；标点不放行首），超过 maxLines 行就截断加省略号
function wrapLines(c2d, text, maxW, maxLines){
  const toks=text.match(/[A-Za-z0-9%+.,;:'"()\-]+\s*|\s+|[^]/g)||[], lines=[]; let cur='';
  for(const tk of toks){
    if(cur && !/^[。，、；：！？）》」』】〕〉”’.,;:!?)\]}%]/.test(tk) && c2d.measureText(cur+tk).width>maxW){ lines.push(cur.trimEnd()); cur=tk.trimStart(); }
    else cur+=tk;
  }
  if(cur.trim()) lines.push(cur.trimEnd());
  if(lines.length>maxLines){ lines.length=maxLines;
    let last=lines[maxLines-1]; while(last && c2d.measureText(last+'…').width>maxW) last=last.slice(0,-1);
    lines[maxLines-1]=last+'…'; }
  return lines;
}
// 设置开场卡。停留时间随要介绍的角色数增加：1v1 5.5 秒，每多一个角色加 1 秒，最多 11 秒
function setIntro(title, sub){
  const side=s=>{ const m=new Map(); for(const id of teams[s]) m.set(id,(m.get(id)||0)+1);
    return [...m].map(([id,n])=>({ c:ROSTER.find(x=>x.id===id), n })).filter(x=>x.c); };
  const cards= ffa ? { L:ffa.ids.map((id,i)=>({c:ROSTER.find(x=>x.id===id), n:1, team:ffa.team?ffa.team[i]:0})).sort((a,b)=>a.team-b.team), R:[] } : { L:side('L'), R:side('R') };
  introInfo={ L:teamLabel('L'), R:teamLabel('R'), title:title, sub:sub, cards:cards };
  if(ffa) introInfo.ffa=true;
  introT=Math.min(11, 3.5 + 1.0*(cards.L.length+cards.R.length));
}
const hexNums=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)).join();
function drawIntroCards(p){
  const I=introInfo, rows=I.cards.L.length+I.cards.R.length;
  // 说明文字的字号固定，任何人数、任何地图看起来都一样大（u 抵消不同大小的地图缩放到屏幕上的差别）。
  // 放不下的时候减行数：4 行、3 行、2 行、1 行，1 行也放不下就只写名字，绝不缩字
  const u=2.7/Math.min(1080/Math.min(W,VH()), 1920/Math.max(W,VH())), duel=rows<=2;
  const descF=13*u, lineH=18*u, maxW=W-36, vsH=I.ffa?0:(duel?40:26)*u; let nameF=(duel?24:16)*u, gap=(duel?16:8)*u, maxLines=4;
  ctx.textAlign='center'; ctx.textBaseline='alphabetic';
  ctx.font=descF+'px sans-serif';
  const mk=(x,col)=>({ c:x.c, n:x.n, col:col, lines:wrapLines(ctx, skillLine(x.c), maxW, maxLines) });
  const Ls=I.cards.L.map(x=>mk(x,x.team?hexNums(TEAM_COL[x.team]):I.ffa?'235,240,250':'120,180,255')), Rs=I.cards.R.map(x=>mk(x,'255,120,130'));
  // 1v1 里被克的一方有逆风补偿：在名字下面单独写一行，观众知道这一场他被加强了多少
  const one=I.cards.L.length===1 && I.cards.R.length===1 && Ls[0].n===1 && Rs[0].n===1;
  if(one){ Ls[0].ud=udMult(Ls[0].c.id,Rs[0].c.id); Rs[0].ud=udMult(Rs[0].c.id,Ls[0].c.id); }
  const bh=b=>nameF+6+(b.lines.length+(b.ud?1:0))*lineH+gap, sum=()=>Ls.concat(Rs).reduce((a,b)=>a+bh(b),0)+vsH;
  const top=H*0.085+38*u, room=H*0.985-top;
  while(sum()>room && maxLines>0){ maxLines--; for(const b of Ls.concat(Rs)) b.lines = maxLines ? wrapLines(ctx, skillLine(b.c), maxW, maxLines) : []; if(maxLines===1) gap=5*u; }
  if(sum()>room){ const k=(room-vsH)/(rows*(nameF+6+gap)); nameF*=k; gap*=k; }          // 只剩名字还放不下（二十个人）才压名字
  const total=sum();
  let y=top+Math.max(0,(room-total)/2);
  ctx.fillStyle=`rgba(255,255,255,${p})`; ctx.font='bold '+22*u+'px sans-serif';
  ctx.fillText(I.title||'', W/2, H*0.085);
  if(I.sub){ ctx.fillStyle=`rgba(180,190,205,${p})`; ctx.font=13*u+'px sans-serif'; ctx.fillText(I.sub, W/2, H*0.085+21*u); }
  const block=b=>{
    const label=cName(b.c)+(b.n>1?' ×'+b.n:'');
    ctx.font='bold '+nameF+'px sans-serif';
    const w=ctx.measureText(label).width, r=nameF*0.36;
    y+=nameF;
    ctx.beginPath(); ctx.arc(W/2-w/2-r-6, y-nameF*0.34, r, 0, 6.283);        // 角色主色圆点
    ctx.fillStyle=b.c.color||'#888'; ctx.globalAlpha=p; ctx.fill(); ctx.globalAlpha=1;
    ctx.fillStyle=`rgba(${b.col},${p})`; ctx.fillText(label, W/2, y);
    y+=6;
    if(b.ud){ y+=lineH; ctx.font='bold '+descF+'px sans-serif'; ctx.fillStyle=`rgba(255,200,90,${p})`;
      ctx.fillText(L('逆风 Buff：决一死战，血量和伤害 ×','Underdog buff: Last Stand, HP and damage ×')+b.ud, W/2, y); }
    ctx.font=descF+'px sans-serif'; ctx.fillStyle=`rgba(225,230,240,${p*0.92})`;
    for(const ln of b.lines){ y+=lineH; ctx.fillText(ln, W/2, y); }
    y+=gap;
  };
  Ls.forEach(block);
  if(!I.ffa){ ctx.fillStyle=`rgba(255,255,255,${p*0.75})`; ctx.font='bold '+(duel?20:15)*u+'px sans-serif';
    ctx.fillText('VS', W/2, y+vsH*0.62); y+=vsH; }
  Rs.forEach(block);
}
function startBattle(){
  if(window.BGM) BGM.start();               // 背景音乐（js/bgm.js）：极速录制和无画面测试时它自己不会响
  fighters=[]; projectiles=[]; swords=[]; explosions=[]; meteors=[]; bullets=[]; bolts=[]; pendingSpawns=[]; worldHist=[]; _histN=0; if(HOOK.reset) HOOK.reset(); battleT=0; tailT=0; tailLeft=0; ko=null; behind={}; endTok++;
  const spawn=(ids, side)=>{
    const cs=ids.map(id=>ROSTER.find(cc=>cc.id===id));
    const spots=spawnSpots(cs.length, side, Math.max(0, ...cs.map(c=>tier('size', c.size))));
    cs.forEach((c,i)=>{ fighters.push(new Fighter(c, side, spots[i][0], spots[i][1])); }); };
  const live=ONLINE.drv && ONLINE.sim ? ONLINE.drv.ids() : null;       // 联机大乱斗：阵容由房间给
  ffa = live ? {ids:live, team:ONLINE.drv.teams(), out:{}, rank:[]} : (ffaOn && !tour && (!ONLINE.sim || ONLINE.sim==='solo') && ffaIds().length>1) ? {ids:ffaIds(), out:{}, rank:[]} : null;
  let made=null;                                                       // 按座位顺序排的角色；分队时上场顺序另外打乱，因为每一步排在前面的先动，占便宜
  if(ffa){ const cs=ffa.ids.map(id=>ROSTER.find(c=>c.id===id)), maxR=Math.max(...cs.map(c=>tier('size',c.size))), nm=i=>String(ffa.team ? ffa.team[i] : i+1), spots=ffa.team ? teamSpots(ffa.team, maxR) : ffaSpots(cs.length, maxR);
    ffa.names=[...new Set(cs.map((c,i)=>nm(i)))].sort((a,b)=>a-b); made=cs.map((c,i)=>new Fighter(c, nm(i), spots[i][0], spots[i][1])); fighters=made.slice();
    if(ffa.team) for(let i=fighters.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)), t=fighters[i]; fighters[i]=fighters[j]; fighters[j]=t; } }
  else { const LR=[[teams.L,'L'],[teams.R,'R']]; if(Math.random()<0.5) LR.reverse(); LR.forEach(t=>spawn(...t)); }      // 每一步总是排在前面的先动，先动占便宜：每局抛硬币决定哪边排前面
  applyMatchup();
  players={1:null,2:null};
  if(live){ if(ONLINE.lock) made.forEach((p,i)=>{ if(i>=ONLINE.drv.men()) return; p.player=true; p.pnum=i+1; players[i+1]=p; }); }
  else if(ffa){ const n=pvpMode?2:controlMode?1:0; for(let i=0;i<n;i++){ const p=fighters[i]; p.player=true; p.pnum=i+1; players[i+1]=p; } }
  else if(controlMode||pvpMode){ const p=fighters.find(f=>f.team==='L'); if(p){ p.player=true; p.pnum=1; players[1]=p; } }
  if(!ffa && pvpMode){ const p=fighters.find(f=>f.team==='R'); if(p){ p.player=true; p.pnum=2; players[2]=p; } }
  // 录制模式：清飘字、放开场标题卡、隐藏HUD按钮
  floaters=[]; introT=0; introInfo=null;
  outroT=0; outroInfo=null; outroNext=null; outroKeep=null;
  if(recMode || rec || turbo){              // 录制模式，或正在录像：放开场卡（带双方技能说明）
    setIntro(ffa ? L('大乱斗','FREE FOR ALL') : L('谁更强？','WHO WINS?'), curMap? mName(curMap):'');
  }
  if(live){ setIntro(ffa.team ? L('组队对战','TEAM BATTLE') : L('大乱斗','FREE FOR ALL'), (ffa.team ? ffa.names.map(t=>ffa.team.filter(x=>String(x)===t).length).join('v')+'　' : '')+(curMap? mName(curMap):'')); introT=ONLINE.drv.INTRO; }      // 联机：每个人的开场卡必须一样长
  $('#select').style.display='none';
  $('#result').style.display='none';
  $('#battle').style.display='flex';
  $('#hud').style.display = hudHidden? 'none' : 'flex';
  setSpeed(speedMul); $('#pause').textContent=L('暂停','Pause');
  $('#speedhint').textContent = pvpMode
    ? L('P1 WASD+J · P2 方向键+/ · 空格暂停','P1 WASD+J · P2 arrows+/ · Space pause')
    : controlMode
    ? L('WASD 移动 · J 放技能 · 空格暂停 · 1/2/4/8 倍速','WASD move · J skill · Space pause · 1/2/4/8 speed')
    : L('空格暂停 · 数字键 1/2/4/8 切倍速','Space pause · keys 1/2/4/8 speed');
  running=true; paused=false; lastT=performance.now();
  recSync();
  cancelAnimationFrame(animId);
  animId=requestAnimationFrame(loop);
}

// ---- 强度测试台：后台跑一场（不渲染、不记录STATS）----
// 逆风补偿（js/matchup.js）：只在 1v1 时生效，弱的一方血量和伤害都乘一个倍率。
// 表里只有实测胜率不到 20% 的对阵，倍率是把弱的一方补到刚过 20% 的最小值。
// 同一对角色在不同地图上强弱差很多，所以每张地图各有一张表（MATCHUP.maps[地图id]）；没有的地图（自己加的）不补偿
function udMult(a,b){ const t=curMap && MATCHUP.maps[balId()]; if(!t || a===b) return 0;
  const i=MATCHUP.pos[a], j=MATCHUP.pos[b]; if(i===undefined || j===undefined) return 0;
  const n=MATCHUP.ids.length, lo=Math.min(i,j), hi=Math.max(i,j), k=2*(lo*n-lo*(lo+1)/2+hi-lo-1), v=(t.charCodeAt(k)-40)*80+t.charCodeAt(k+1)-40;
  return v>0 && (v%2===1)===(i<j) ? 1+(v>>1)/100 : 0; }                // 奇数：排在前面的那个逆风；偶数：后面的那个。一对里只会有一方逆风
// 多人局平衡（js/teambalance.js）：2v2 到 10v10 时，按这张地图、这个人数给角色的血量和伤害乘一个倍率。两边人数不一样时按平均人数。1v1 和各自为战不用
function teamMult(id, n){ const i=TEAMBAL.pos[id]; if(!curMap || i===undefined) return 1;
  if(n<2){ const s=SOLOBAL[balId()]; return s ? Math.round(Math.exp((s.charCodeAt(i)-80)*0.025)*100)/100 : 1; }         // 1v1：js/solobalance.js，只乘血量
  const t=TEAMBAL.maps[balId()]; if(!t) return 1;
  return Math.round(Math.exp((t.charCodeAt((Math.min(n,10)-2)*TEAMBAL.ids.length+i)-80)*0.025)*100)/100; }
function applyTeamBalance(){
  const k=new Set(fighters.map(f=>f.team)).size, n=Math.round(fighters.length/k); if(fighters.length<3 || k===fighters.length || n<2) return;      // 三队以上没有单独测过，先按每队人数用同一张表
  for(const f of fighters){ const m=teamMult(f.c.base||f.c.id, n); if(m===1) continue; f.tb=m; f.maxHp*=m; f.hp=f.maxHp; }
}
// 羁绊（js/bonds.js）：血量和伤害一起加，和多人局平衡乘在一起
function applyBonds(){
  for(const s of new Set(fighters.map(f=>f.team))){ const t=fighters.filter(f=>f.team===s && !f.isSummon), ids=[...new Set(t.map(f=>f.c.id))]; if(ids.length<2) continue;
    for(const f of t){ const w=BONDS.mates(f.c.id, ids); if(!w.length) continue; const m=BONDS.mult(w.length); f.bond=w; f.tb=(f.tb||1)*m; f.maxHp*=m; f.hp=f.maxHp; } }
}
function applyMatchup(){
  applyTeamBalance(); applyBonds();
  if(fighters.length!==2 || fighters[0].team===fighters[1].team) return;
  for(const f of fighters){ const m=teamMult(f.c.id, 1); if(m!==1){ f.maxHp*=m; f.hp=f.maxHp; } }
  for(const [a,b] of [[fighters[0],fighters[1]],[fighters[1],fighters[0]]]){
    const m=udMult(a.c.id,b.c.id); if(!m) continue;
    a.ud=m; a.maxHp*=m; a.hp=a.maxHp; a.contact*=m; a.baseContact*=m;
  }
}
function runHeadlessMatch(idL, idR, ts){
  ts=ts||1;
  const cL=ROSTER.find(c=>c.id===idL), cR=ROSTER.find(c=>c.id===idR);
  fighters=[];
  for(let i=0;i<ts;i++){ const yy=H*(i+1)/(ts+1);
    fighters.push(new Fighter(cL,'L',W*0.22,yy));
    fighters.push(new Fighter(cR,'R',W*0.78,yy)); }
  applyMatchup();
  projectiles=[]; swords=[]; explosions=[]; meteors=[]; bullets=[]; bolts=[]; pendingSpawns=[]; worldHist=[]; _histN=0; if(HOOK.reset) HOOK.reset(); battleT=0; tailT=0; tailLeft=0; headless=true;
  const maxSteps=Math.ceil(MATCH_MAX*60)+5;
  let winner='draw';
  for(let s=0;s<maxSteps;s++){
    update(1/60);                        // 和真实对局同一个步长：有的机制（风先生撞多深算多疼）对步长敏感
    const l=teamAlive('L'), r=teamAlive('R');
    if((!l||!r) && !fighters.some(f=>{ const d=!f.isSummon && !teamAlive(f.team) && f.c.def; return d && d.onWipe && d.onWipe(f, f.c.skill); })){ winner=(l&&!r)?idL : (r&&!l)?idR : 'draw'; break; }   // 团灭挽救（春秋蝉）和真打时一样算
  }
  if(winner==='draw'){                     // 超时：按剩余血量%(含盾)判
    const frac=team=>{ let x=0,n=0; for(const f of fighters) if(f.team===team&&f.alive()){
      x+=(f.hp+f.shield)/(f.maxHp+f.maxShield); n++; } return n? x/n : 0; };
    const fl=frac('L'), fr=frac('R');
    winner = Math.abs(fl-fr)<0.02 ? 'draw' : (fl>fr? idL : idR);
  }
  headless=false;
  return winner;
}
// 分块异步跑完整个循环赛，避免大遍数时卡死界面；onProgress(0~1)，onDone(结果)
// 内置角色之间直接用提前打好的胜率表（1v1 是 js/winrates.js，和锦标赛同一份；2v2 到 10v10 是 js/winrates/ 里的，点到才加载），只现场打有自制角色的那些对局；
// 勾了「全部重新打」、或者数值改过表已经作废时，全部现场打。
function runStrengthTestAsync(REP, ts, onProgress, onDone){
  ts=ts||1;
  const redo=$('#testredo'), saved = !(redo && redo.checked) ? bakedMatrix(ts) : null, reps = saved ? (ts===1 ? WINRATES : WINRATES_TEAM[ts]).reps : 0;
  const ids=activeRoster().map(c=>c.id), row=v=>{ const o={}; ids.forEach(a=>{ o[a]={}; ids.forEach(b=>{ if(a!==b) o[a][b]=v; }); }); return o; };
  const rec={}; ids.forEach(id=>rec[id]={g:0,w:0,d:0});
  const beat=row(0), runs=row(REP);                    // a 赢 b 的次数、这一对打了几局
  const jobs=[]; let used=0;
  for(let i=0;i<ids.length;i++) for(let j=i+1;j<ids.length;j++){ const a=ids[i], b=ids[j];
    if(saved && saved[a] && saved[b]){ const n=reps, x=Math.round(saved[a][b]*n), y=Math.round(saved[b][a]*n); used++;
      runs[a][b]=runs[b][a]=n; beat[a][b]=x; beat[b][a]=y; rec[a].g+=n; rec[b].g+=n; rec[a].w+=x; rec[b].w+=y; rec[a].d+=n-x-y; rec[b].d+=n-x-y; }
    else for(let r=0;r<REP;r++) jobs.push([i,j,r]); }
  const total=jobs.length; let p=0;
  const end=()=>onDone({rec, beat, runs, ids, REP, ts, baked:used?reps:0, live:total});
  if(!total){ end(); return; }
  function chunk(){
    const t0=performance.now();
    while(p<total && performance.now()-t0<30){
      const [i,j,r]=jobs[p++];
      const [a,b]= r%2 ? [ids[j],ids[i]] : [ids[i],ids[j]];   // 轮流先后手
      const w=runHeadlessMatch(a,b,ts);
      rec[ids[i]].g++; rec[ids[j]].g++;
      if(w===ids[i]){ rec[ids[i]].w++; beat[ids[i]][ids[j]]++; }
      else if(w===ids[j]){ rec[ids[j]].w++; beat[ids[j]][ids[i]]++; }
      else { rec[ids[i]].d++; rec[ids[j]].d++; }
    }
    onProgress(p/total);
    if(p<total) setTimeout(chunk,0); else end();
  }
  chunk();
}

// 对局结束后战斗时间（battleT）停住，特效另外走自己的钟（tailT），不然最后一击的剑光、爆炸会停在第一帧。只管画面，不碰胜负和血量
let tailT=0, tailLeft=0;
// 最后一击的慢镜头：镜头推到倒下的人身上，特效放慢，再拉回来。只在对局算完之后放，不影响结果
let ko=null, endTok=0, koCam=(()=>{ try{ return localStorage.getItem('ctdz_ko')!=='0'; }catch(e){ return true; } })();
function koStart(win){                                    // win：赢的那队（同归于尽是 null）。返回这一段放几秒
  if(!koCam) return 0.5;
  const dead=fighters.filter(f=>!f.alive() && !f.isSummon && f.team!==win); if(!dead.length) return 0.5;
  let v=dead[0]; for(const f of dead) if(FX.fell(f)>=FX.fell(v)) v=f;
  let hp=0, mx=0; for(const f of fighters) if(f.team===win && !f.isSummon){ hp+=Math.max(0,f.hp); mx+=f.maxHp; }
  const last=!tour || tour.cur && tour.matchN===tour.total-1;
  ko={ t:0, dur:last?1.6:1.1, x:v.x, y:v.y, r:v.r, color:v.color, text: win===null ? L('同归于尽','DOUBLE KO') : mx>0 && hp/mx<=0.1 && (behind[win]||0)>=COMEBACK ? L('丝血反杀','CLUTCH KO') : 'KO' };
  if(window.SFX) SFX.play('ko',1,v.x/W);
  return ko.dur; }
function koZoom(){ if(!ko) return 1; const e=u=>{ u=Math.max(0,Math.min(1,u)); return u*u*(3-2*u); }; return 1+0.8*e(ko.t/0.22)*e((ko.dur-ko.t)/0.35); }
function drawKo(){ const z=(koZoom()-1)/0.8, bar=(PT+H*0.05)*z;
  ctx.save(); ctx.fillStyle='#000'; ctx.fillRect(0,-PT,W,bar); ctx.fillRect(0,H+PB-bar,W,bar);
  if(ko.t<0.14){ ctx.fillStyle='rgba(255,255,255,'+(0.75*(1-ko.t/0.14)).toFixed(3)+')'; fillAll(); }
  const a=Math.min(1,Math.max(0,(ko.t-0.12)/0.12))*Math.min(1,Math.max(0,(ko.dur-ko.t)/0.25)); if(a>0){ const s=1+0.8*Math.max(0,1-(ko.t-0.12)/0.14);
    ctx.globalAlpha=a; ctx.translate(W/2,H*0.8); ctx.scale(s,s); ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.font='italic 900 46px "PingFang SC",-apple-system,"Microsoft YaHei",sans-serif';
    ctx.lineWidth=8; ctx.lineJoin='round'; ctx.strokeStyle='rgba(8,10,16,.92)'; ctx.strokeText(ko.text,0,0); ctx.fillStyle='#ffd45e'; ctx.fillText(ko.text,0,0); }
  ctx.restore(); }
// 收尾：放完最后这一小段再出结果。中途退出的话 endTok 变了，结果就不再弹出来
function finishWith(win, text){ const d=koStart(win);
  if(turbo){ turbo.freezeT=d; turbo.freezeFn=showResult.bind(null,text); return; }                 // 极速录制：按游戏内时间走
  const tok=++endTok; tailLeft=d; setTimeout(()=>{ if(tok===endTok) showResult(text); }, d*1000/Math.min(speedMul,2)); }
function tailStep(dt){ if(ko){ ko.t+=dt; dt*= ko.t<ko.dur-0.45 ? 0.22 : 0.7; } tailT+=dt;
  for(const ex of explosions) ex.t+=dt; explosions=explosions.filter(ex=>ex.t<ex.max);
  for(const b of bolts) b.t-=dt; bolts=bolts.filter(b=>b.t>0);
  for(const fl of floaters){ fl.t-=dt; fl.y-=26*dt; } floaters=floaters.filter(fl=>fl.t>0); }

function loop(t){
  if(turbo) return;                      // 极速录制时由 turboLoop 驱动，不走实时帧循环
  if(!running && outroT<=0 && tailLeft<=0) return;
  let dt=(t-lastT)/1000; lastT=t; dt=Math.min(dt,0.033);
  // 一局刚打完：战斗已停，但还要继续出帧把"某某获胜"卡画出来
  if(outroT>0){
    // 倍速下这张卡也缩短，但最多按 2 倍缩——8 倍速下再按 8 倍缩就一闪而过看不清了
    outroT -= dt*Math.min(speedMul,2); tailStep(dt*Math.min(speedMul,2));
    draw(); recFrame();
    if(outroT<=0){ const go=outroNext; outroNext=null; outroInfo=null; if(go) go(); }
    else animId=requestAnimationFrame(loop);
    return;
  }
  // 最后一击之后的定格：人不动，特效接着放完
  if(!running){ const d=dt*Math.min(speedMul,2); tailLeft-=d; tailStep(d); draw(); recFrame(); if(tailLeft>0) animId=requestAnimationFrame(loop); return; }
  // 倍速 = 每帧多跑几个物理子步（不拉大单步，避免穿模）
  if(!paused || ONLINE.lock){                         // 联机操控时不能单方面暂停
    if(ONLINE.sim){                                   // 联机对战：固定步长 + 带种子的随机数，两边才能算出同一场。倍速只是多走几步，不影响结果
      ONLINE.acc+=dt*(ONLINE.lock ? ONLINE.drv.rate() : speedMul); let n=0;            // 联机操控时固定 1 倍速
      while(ONLINE.acc>=1/60 && running && n<20){
        if(ONLINE.lock && !ONLINE.ready()){ ONLINE.acc=Math.min(ONLINE.acc, 1/60); break; }   // 对方这一步的操作还没到：等一下，不往前算
        update(1/60); ONLINE.acc-=1/60; n++; }
    } else for(let i=0;i<speedMul && running;i++) update(dt);
  }
  draw(); recFrame();
  animId=requestAnimationFrame(loop);
}

// 伤害掷骰：浮动 + 暴击（atk 可传攻击者以用其自定义暴击）。返回最终伤害
function rollDmg(base, atk){
  if(atk && atk.ud) base *= atk.ud;                      // 逆风补偿
  if(atk && atk.tb) base *= atk.tb;                      // 多人局平衡
  if(atk && atk.boT>0) base *= atk.boP;                  // 代码角色给的临时增减伤
  if(atk && atk.auraBuff) base *= (1 + atk.auraBuff);   // 江南·玄天光环：友军增伤
  if(atk && atk.erode) base *= Math.pow(0.93, atk.erode); // 春秋蝉·时光侵蚀：每层-7%输出
  if(atk && (atk.weak || atk.sap)) base *= Math.max(0.2, (1-(atk.weak||0))*(1-(atk.sap||0)));   // 心之领域压制 / 噬魂偷走的伤害
  let v = base * (1 + (Math.random()*2-1)*DMG_VAR);
  const cc = atk ? atk.critChance : CRIT_CHANCE;
  const cm = atk ? atk.critMult   : CRIT_MULT;
  // 暴击率超过 100% 的部分可以再暴击一次（200% 以上第三次，以此类推）：每多暴击一次再加一份暴击加成
  let extra=0; for(let c=cc; c>0; c-=1){ if(Math.random() < c) extra += cm-1; }
  return v * (1+extra);
}
// 统一掉血入口：先扣护盾，破盾后才扣血。所有伤害都走这里
let hitBy=null;                 // 正在挨的这一下是谁打的（只有单体攻击知道）
function hurt(f, amt){
  if(amt<=0 || f.downT>0) return;                           // 倒地等复活的人不再挨打
  // 机制钩子：受伤时机制可自行处理（如细胞分裂——不掉血而是分裂）。返回 true = 已接管，不走常规掉血
  if(f.mechDef && f.mechDef.onHurt && f.mechDef.onHurt(f, amt, f.mechP)) return;
  if(f.markT>0) amt *= f.markMul;                          // 苏铭·魔印：受到伤害放大
  if(recMode && amt>=1) floaters.push({x:f.x, y:f.y-f.r-4, v:amt, t:0.85});  // 飘伤害数字
  if(f.erode) amt *= (1 + 0.06*f.erode);                   // 春秋蝉·时光侵蚀：每层+6%受伤
  if(f.takeMul!==1) amt *= f.takeMul;                      // 魔佛：入魔挨打更疼，转佛减伤
  if(f.gx!==undefined) amt *= f.gx.t;                      // 借来的技能带来的减伤 / 易伤
  if(f.boT>0) amt *= f.boK;                                // 代码角色给的临时易伤 / 减伤
  if(f.c.resist) amt *= 1-f.c.resist;                      // 自制角色的通用属性：受伤减免
  if(f.c.capHit) amt = Math.min(amt, f.maxHp*f.c.capHit);  // 李七夜·不死：单次伤害封顶
  if(f.shield>0){
    if(amt<=f.shield){ f.shield-=amt; return; }
    amt-=f.shield; f.shield=0;
  }
  f.hp-=amt;
  if(HOOK.hurt && f.sk.vm) HOOK.hurt(f, amt, hitBy);
}
// 蓝银蔓延：把缠绕状态传给队友，时长0.8倍衰减 → 链式但自限
function spreadEnt(src, dst){
  dst.slowT=src.slowT*0.8; dst.slowMul=src.slowMul;
  dst.dotT=dst.slowT; dst.dot=src.dot; dst.entTag=true;
}
// 张衍·反震：把一部分伤害弹回攻击者（反伤本身不再触发反伤，避免无限循环）
function doReflect(f, amt, atk){
  const rf = (f.gx!==undefined ? f.gx.r : 0) + (f.c.reflect||0) + (f.counterT>0 ? (f.c.counterRatio||1) : 0);
  if(rf>0 && f.alive() && atk && atk!==f && atk.alive && atk.alive()) hurt(atk, amt*rf);      // 被这一下打倒了就弹不回去，不然老是同归于尽
}
// 单体攻击的额外落空判定：气运（概率落空）/ 星魂护体（挡掉一次，不论多大）。AoE 不走这里
function luckOrBlock(f){
  if(f.c.luckDodge && Math.random()<f.c.luckDodge){ f.luckFlash=0.35; return true; }
  if(f.gx!==undefined && f.gx.d>0 && Math.random()<f.gx.d){ f.luckFlash=0.35; return true; }
  if(f.dodgeP && Math.random()<f.dodgeP){ f.luckFlash=0.35; return true; }            // 对局里才有的闪避几率（郑吒的基因锁）
  if(f.blocks>0){ f.blocks--; f.blockFlash=0.3; return true; }
  return false;
}
function damage(f, amt, cdTable, cdKey, cd, atk){
  if(f.dodgeT>0) return false;              // 占卜闪避：单体攻击落空（AoE 不走这里）
  if(cdKey!==undefined){
    if((cdTable[cdKey]||0)>0) return false;
    cdTable[cdKey]=cd;
  }
  if(luckOrBlock(f)) return false;
  const v=rollDmg(amt, atk); hitBy=atk||null; hurt(f, v); hitBy=null; doReflect(f, v, atk); if(HOOK.ram && atk && atk.sk.vm) HOOK.ram(atk, f); return true;
}
// 单体命中：可被闪避（近战/飞剑/子弹用）。AoE 直接调 hurt，不可闪避
function hitSingle(f, base, atk){
  if(f.dodgeT>0) return false;
  if(luckOrBlock(f)) return false;
  const v=rollDmg(base, atk); hurt(f, v); doReflect(f, v, atk); return true;
}

// 一方的平均剩余血量比例（含护盾，不算召唤物）
function teamFrac(team){ let s=0,n=0;
  for(const f of fighters) if(f.team===team && f.alive() && !f.isSummon){ s+=(f.hp+f.shield)/(f.maxHp+f.maxShield); n++; }
  return n? s/n : 0; }
let behind={}, COMEBACK=0.35;
let preFrac=null;       // 本帧开始时（= 上一帧结束时）双方的血量比例；锦标赛判平局时用
function update(dt){
  if(introT>0){ introT-=dt; return; }        // 开场标题卡期间冻结战斗
  if(!headless){ if(tour) preFrac={ L:teamFrac('L'), R:teamFrac('R') };
    // 每一队最多落后过多少（和当时血最多的对手比，按血量比例）：判断「丝血反杀」用，只影响画面
    const fr={}; for(const f of fighters) if(!f.isSummon && fr[f.team]===undefined) fr[f.team]=teamFrac(f.team);
    for(const t in fr){ let top=0; for(const o in fr) if(o!==t) top=Math.max(top,fr[o]); behind[t]=Math.max(behind[t]||0, top-fr[t]); } }
  recordWorld();
  for(const fl of floaters){ fl.t-=dt; fl.y-=26*dt; }
  floaters=floaters.filter(fl=>fl.t>0);
  // --- 冷却计时 ---
  for(const f of fighters){
    for(const k in f.cd){ const v=f.cd[k]; if(v>0) f.cd[k]=v>dt?v-dt:0; }
    for(const k in f.sk.swordCd){ const v=f.sk.swordCd[k]; if(v>0) f.sk.swordCd[k]=v>dt?v-dt:0; }
    if(f.slowT>0) f.slowT-=dt;
    if(f.slowT<=0) f.entTag=false;                // 缠绕结束，清蔓延标记
    if(f.stunT>0) f.stunT-=dt;                    // 石化定身
    if(f.boT>0) f.boT-=dt;                        // 代码角色给的临时增减益
    if(f.dodgeT>0) f.dodgeT-=dt;                  // 占卜闪避窗口
    if(f.markT>0) f.markT-=dt;                    // 魔印增伤
    if(f.counterT>0) f.counterT-=dt;              // 反震窗口
    if(f.silT>0) f.silT-=dt;                      // 封印
    if(f.cdSlowT>0) f.cdSlowT-=dt;                // 时空印记
    if(f.luckFlash>0) f.luckFlash-=dt; if(f.blockFlash>0) f.blockFlash-=dt;
    // 压制回血（光阴之外的毒）：这一帧涨回来的血只算一部分
    if(f.antiHealT>0){ f.antiHealT-=dt; if(f._hp0!==undefined && f.hp>f._hp0) f.hp=f._hp0+(f.hp-f._hp0)*(1-(f.antiHeal||0)); }
    f._hp0=f.hp;
    if(f.c.regen && f.hp>0 && !(f.downT>0) && f.hp<f.maxHp) f.hp=Math.min(f.maxHp, f.hp+f.maxHp*f.c.regen*dt);   // 自制角色的通用属性：每秒回血（放在上一行后面，压制回血的毒下一帧照样能压它）
    if(f.downT>0){                                // 倒地等复活：不能动、不能出手、谁也选不中他，时间到了站起来
      f.downT-=dt; f.stunT=Math.max(f.stunT,0.05); f.realm=-1;
      if(f.downT<=0){ f.realm=0; f.stunT=0; const d=f.c.def; if(d && d.onRise) d.onRise(f, f.c.skill); }
    }
    if(f.confT>0) f.confT-=dt;                    // 精神混乱：乱走
    if(f.c.unstoppable){ f.stunT=0; f.slowT=0; f.silT=0; f.kb=null; f.confT=0; }   // 不吃任何控制（杀人魔）
    f.weak=0;                                     // 领域压制每帧重算
    f.auraBuff=0;                                 // 光环每帧重算（由江南的 tick 填）
    if(f.dotT>0){ f.dotT-=dt; hurt(f, f.dot*dt); }// 缠绕持续伤害
    // 叶凡·越战越强：伤害随时间成长（同时提升撞击）
    if(f.c.growth){ const g=1+Math.min(f.c.growth.max, (battleT-(f.rew||0))*f.c.growth.rate);
      f.dmgMult=g; f.contact=f.baseContact*g; }
    // 召唤物寿命
    if(f.summonLife!==undefined){ f.summonLife-=dt; if(f.summonLife<=0) f.hp=0; }
  }
  for(const b of bolts){ b.t-=dt; } bolts=bolts.filter(b=>b.t>0);
  // --- 移动 + 墙壁反弹（恒速手感）+ 轻度索敌 ---
  for(const f of fighters){
    if(!f.alive()) continue;
    if(f.kb){                             // 被击退：快速滑出去，不是瞬间挪位置。滑行途中自己不能转向；撞到边界或障碍就停
      const k=f.kb; f.x+=k.vx*dt; f.y+=k.vy*dt; k.t-=dt;
      const vx0=f.vx, vy0=f.vy; let hit=confine(f); f.vx=vx0; f.vy=vy0;
      if(!hit && obstacleAt(f.x,f.y,f.r)){ resolveObstacles(f); f.vx=vx0; f.vy=vy0; hit=true; }
      if(hit || k.t<=0){ f.kb=null; if(hit && k.onSlam) k.onSlam(f); }
      continue;
    }
    if(f.stunT>0) continue;               // 石化：不动
    const e=f.nearestEnemy(), sp=f.curSpeed();
    if(f.player){                         // 玩家操控：按该玩家的方向键定方向，无输入则滑行
      const K=P_KEYS[f.pnum]||P_KEYS[1]; let dx=0,dy=0;
      if(keyState[K.up])dy-=1; if(keyState[K.down])dy+=1; if(keyState[K.left])dx-=1; if(keyState[K.right])dx+=1;
      const tv=touchVec[f.pnum]; if(tv && (tv.x||tv.y)){ dx=tv.x; dy=tv.y; }   // 触屏摇杆：任意角度
      if(ONLINE.lock){ dx=ONLINE.in[f.pnum].x; dy=ONLINE.in[f.pnum].y; }        // 联机操控：只认两边对过表的那份操作，本机按键不直接生效
      if(dx||dy){ const m=Math.hypot(dx,dy); f.vx=dx/m*sp; f.vy=dy/m*sp; }
      else { const m=Math.hypot(f.vx,f.vy)||1; f.vx=f.vx/m*sp; f.vy=f.vy/m*sp; }
    }
    else if(e){ let [dx,dy]=aiHeading(f,e,dt);     // 按各自AI求期望方向
      if(f.thinkT===undefined || f.thinkT<battleT) [dx,dy]=wallSlide(f,e,dx,dy);                 // 贴墙时别再往墙里顶，改为沿墙滑
      if(curMap && curMap.zones && curMap.zones.length) [dx,dy]=useGround(f,e,dx,dy);        // 治疗泉、泥沼（自制地图才有）
      [dx,dy]=avoidDanger(f,e,dx,dy);               // 带电的墙、熔岩：绕着走
      // 转向速率必须随速度提高，否则转弯半径(=速度/转向率)大过场地，单位只会绕圈撞不到人
      const turn=Math.max(f.seek, sp/TURN_RADIUS);
      const [nvx,nvy]=steer(f.vx,f.vy,dx,dy,sp,turn,dt); f.vx=nvx; f.vy=nvy; }
    else { const m=Math.hypot(f.vx,f.vy)||1; f.vx=f.vx/m*sp; f.vy=f.vy/m*sp; }
    f.x+=f.vx*dt; f.y+=f.vy*dt;
    const v0x=f.vx, v0y=f.vy;
    const hitEdge=confine(f);                 // 按场地形状约束（矩形/圆形/菱形）
    if(hitEdge && !f.player && e){            // AI 碰到边界不反弹，改成贴着边滑：反弹会让被追到墙边/角落的单位来回弹
      let sx=(v0x+f.vx)/2, sy=(v0y+f.vy)/2;   // 入射速度和反射速度的平均 = 沿墙的切向分量
      if(Math.hypot(sx,sy) < sp*0.2){ sx=-f.vy*f.strafe; sy=f.vx*f.strafe; }   // 正对着撞上去：沿墙挑一边
      const m=Math.hypot(sx,sy)||1; f.vx=sx/m*sp; f.vy=sy/m*sp;
    }
    if(hitEdge && curMap && curMap.edgeDamage)  // 带电边界：碰壁掉血
      damage(f, curMap.edgeDamage, f.cd, 'edge', 0.5, null);
    resolveObstacles(f);                      // 撞障碍物弹开
    { const kx=f.vx, ky=f.vy; if(confine(f)){ f.vx=kx; f.vy=ky; } }   // 障碍物贴着边界时可能把人顶出场外：再收回来一次（不改速度）
    if(curMap && curMap.hazards){             // 危险区持续掉血
      for(const hz of curMap.hazards)
        if(Math.hypot(f.x-hz.x, f.y-hz.y) < hz.r + f.r) hurt(f, hz.dps*dt);
    }
    if(curMap && curMap.zones){               // 特殊地面（自制地图才有）：球心踩进去才算
      f.zm=1; for(const z of curMap.zones) if(Math.hypot(f.x-z.x, f.y-z.y) < z.r){ if(z.kind==='heal'){ if(f.alive()) f.hp=Math.min(f.maxHp, f.hp+z.v*dt); } else if(z.v>1 || !f.c.unstoppable) f.zm*=z.v; }
    }
  }
  // --- 球球物理碰撞 + 接触伤害 ---
  for(let i=0;i<fighters.length;i++){
    for(let j=i+1;j<fighters.length;j++){
      const a=fighters[i], b=fighters[j];
      if(!a.alive()||!b.alive()) continue;
      if((a.realm||0)!==(b.realm||0)) continue;          // 鬼域内外互相穿过
      let dx=b.x-a.x, dy=b.y-a.y, min=a.r+b.r; if(dx*dx+dy*dy>min*min+1) continue;      // 离得远的先跳过，省得开方
      const d=Math.hypot(dx,dy);
      if(d<min && d>0){
        // 分离
        const nx=dx/d, ny=dy/d, overlap=(min-d)/2;
        a.x-=nx*overlap; a.y-=ny*overlap; b.x+=nx*overlap; b.y+=ny*overlap;
        // 秦云：看碰上那一刻双方的相对速度，所以要在弹开之前算
        if(a.team!==b.team){ const A=a.c.def, B=b.c.def, ka=A&&A.onClash, kb=B&&B.onClash; if(ka||kb){ const v=(a.vx-b.vx)*nx+(a.vy-b.vy)*ny; if(ka) A.onClash(a,b,v,a.c.skill); if(kb) B.onClash(b,a,v,b.c.skill); } }
        // 沿法线反射速度，再归一化回各自恒定速度。只反射"正在撞过去"的一方：
        // 已经在分开的球如果还重叠着就再反射一次，会被弹回去，两个贴身的近战就会每帧来回翻转、原地抖
        // 队友之间只推开、不弹：否则被队友挤在墙边的单位会在墙和队友之间来回弹，原地高频抖
        if(a.team!==b.team){
          if(a.vx*nx+a.vy*ny>0) reflect(a,nx,ny);
          if(b.vx*nx+b.vy*ny<0) reflect(b,-nx,-ny);
        }
        // 敌对 → 双方结算接触伤害（各自带冷却，防止贴脸瞬间清血）
        if(a.team!==b.team){
          // 风先生：撞进去多深就多疼。这一帧两个球重叠了多少像素，就额外造成多少伤害（速度越快一帧撞得越深）
          if(a.c.windRam) hurt(b, (min-d)*a.c.windRam*a.dmgMult*(a.ud||a.tb||1));
          if(b.c.windRam) hurt(a, (min-d)*b.c.windRam*b.dmgMult*(b.ud||b.tb||1));
          damage(b, a.gx===undefined ? a.contact : a.contact*a.gx.c, b.cd, 'ct_'+i, a.contactCD, a);
          damage(a, b.gx===undefined ? b.contact : b.contact*b.gx.c, a.cd, 'ct_'+j, b.contactCD, b);
        } else {
          // 同队相撞 → 蓝银缠绕蔓延：被缠者传染给未被缠的队友（0.8倍衰减，自限）
          if(a.entTag && a.slowT>0 && b.slowT<=0) spreadEnt(a,b);
          else if(b.entTag && b.slowT>0 && a.slowT<=0) spreadEnt(b,a);
          // 机制钩子：同队/同类相撞（如细胞融合）
          if(a.mechDef && a.mechDef.onAllyTouch && a.mechDef===b.mechDef) a.mechDef.onAllyTouch(a, b, a.mechP);
        }
      }
    }
  }
  // 机制在碰撞循环里登记的新单位，此刻统一并入战场（避免边遍历边改 fighters）
  if(pendingSpawns.length){ for(const u of pendingSpawns) fighters.push(u); pendingSpawns=[]; }
  // --- 技能（石化 / 被封印时无法施放）---
  for(const f of fighters){ if(f.alive() && f.stunT<=0 && f.silT<=0) tickSkill(f, f.cdSlowT>0 ? dt*f.cdSlowMul : dt); }   // 带时空印记的单位，技能时间走得慢
  // 少数机制在持有者阵亡后仍需每帧运行（春秋蝉要持续记录全场快照，
  // 否则他一死快照就停更，回溯深度会变成"退回我死的那一刻"而不是规定的 n 秒）
  for(const f of fighters){
    const d=f.c.def;
    if(d && d.tickAlways){ dmgK=f.c.atkMul||1; d.tickAlways(f, dt, f.c.skill); dmgK=1; }
  }
  // --- 投掷物（火莲/暗器）---
  updateProjectiles(dt);
  // --- 御剑激射 ---
  updateFlyingSwords(dt);
  // --- 左轮子弹 ---
  updateBullets(dt);
  // --- 爆炸 ---
  updateExplosions(dt);
  // --- 陨石 ---
  updateMeteors(dt);
  // --- 代码角色倒下的那一刻（可能炸一下，也可能把自己救回来） ---
  if(HOOK.die) for(const f of fighters) if(f.hp<=0 && f.sk.vm) HOOK.die(f);
  // --- 逆天改命：必须在结算之前，否则同帧就被判负了 ---
  for(const f of fighters){
    const rd=f.c.revive && f.c.def;
    if(f.hp<=0 && f.c.revive && (f.revives||0) < (f.c.revive.times||1) && (!rd || !rd.canRevive || rd.canRevive(f, f.c.skill))){   // times：能站起来几次（默认一次）；canRevive：技能自己再加条件
      f.revives=(f.revives||0)+1; f.revived=true; f.hp=f.maxHp*f.c.revive.hpFrac;
      f.dodgeT=Math.max(f.dodgeT,0.8);            // 复活瞬间短暂闪避
      const d=f.c.def; if(d && d.onRevive) d.onRevive(f, f.c.skill);
    }
  }
  // --- 胜负判定 ---
  battleT+=dt;
  if(!headless) checkEnd();   // 测试台自行判定，不走正式结算/不记录STATS
}

/* 贴墙滑行：逃跑/拉扯的 AI 想"远离敌人"，一旦背后是墙，期望方向就一直指向墙里——
   撞墙被弹回来、马上又转回去再撞，结果就是贴着边界每秒抖好几下，看上去像卡住不跑。
   这里把期望方向里"往墙里走"的分量去掉，只留沿墙的分量；如果正对着墙（分量几乎全没了），
   就挑一个沿墙、且更远离敌人的方向滑走。只影响 AI，不影响玩家操控。 */
function wallSlide(f, e, dx, dy){
  const m=f.r+34, cx=W/2, cy=H/2, s=arenaShape(), ns=[];   // ns：此刻贴着的每面墙的法线（指向场内）
  if(s==='circle'){
    const R=Math.min(W,H)/2-2, d=Math.hypot(f.x-cx,f.y-cy)||1;
    if(d > R-m) ns.push([(cx-f.x)/d, (cy-f.y)/d]);
  } else if(s==='diamond'){
    const a=W/2-2, b=H/2-2, ox=f.x-cx, oy=f.y-cy;
    if(Math.abs(ox)/a+Math.abs(oy)/b > 1-m*(1/a+1/b)){
      const gx=-(Math.sign(ox)||1)/a, gy=-(Math.sign(oy)||1)/b, g=Math.hypot(gx,gy)||1; ns.push([gx/g, gy/g]); }
  } else {
    if(f.x<m) ns.push([1,0]); else if(f.x>W-m) ns.push([-1,0]);
    if(f.y<m) ns.push([0,1]); else if(f.y>H-m) ns.push([0,-1]);
  }
  if(!ns.length) return [dx,dy];
  const len0=Math.hypot(dx,dy)||1;
  for(const [nx,ny] of ns){ const dot=dx*nx+dy*ny; if(dot<0){ dx-=dot*nx; dy-=dot*ny; } }
  if(Math.hypot(dx,dy) > 0.25*len0) return [dx,dy];
  // 正对着墙：沿墙挑一个方向。
  // 两面墙的墙角：顺着其中一面墙溜出去，挑离敌人更远的那一边，并且坚持一小会儿。
  // （以前是直接往场地中心走，等于迎着追兵冲回去再被顶回角落，看起来就是在角落里来回弹）
  if(ns.length>1){
    if(!(f.cornerT>battleT) || !f.cornerDir){
      const ax=f.x-e.x, ay=f.y-e.y, [n1,n2]=ns;
      const s1=n1[0]*ax+n1[1]*ay, s2=n2[0]*ax+n2[1]*ay;
      f.cornerDir = Math.abs(s1-s2)>4 ? (s1>s2? n1 : n2) : (f.strafe>0? n1 : n2);
      f.cornerT=battleT+0.7;
    }
    const c=f.cornerDir, o=(c===ns[0]||(c[0]===ns[0][0]&&c[1]===ns[0][1])) ? ns[1] : ns[0];
    return [c[0]+o[0]*0.15, c[1]+o[1]*0.15];
  }
  const [nx,ny]=ns[0]; let tx=-ny, ty=nx;
  const away=tx*(f.x-e.x)+ty*(f.y-e.y);
  const sgn = Math.abs(away)>1 ? Math.sign(away) : f.strafe;
  return [tx*sgn + nx*0.15, ty*sgn + ny*0.15];        // 略微带一点离墙的分量，免得贴着蹭
}
/* 躲地图上会掉血的东西（只影响 AI）：
   带电的边界（灼界）：离墙还有一段就把"往墙里走"的分量去掉，越近越往场内推，所以逃跑/拉扯是沿着墙内侧兜圈，不是撞上去。
   熔岩（熔岩坑）：路线要穿过熔岩就从边上绕；已经在里面就先出来。对手整个人站在熔岩里不出来时，才进去打。 */
function avoidDanger(f, e, dx, dy){
  if(!curMap) return [dx,dy];
  const len=Math.hypot(dx,dy)||1; dx/=len; dy/=len;
  if(curMap.edgeDamage){
    const sp=f.curSpeed(), M=f.r+46+sp*0.22, cx=W/2, cy=H/2, s=arenaShape(), ws=[];   // ws：[指向场内的法线, 离墙的距离]
    if(s==='circle'){ const R=Math.min(W,H)/2-2, d=Math.hypot(f.x-cx,f.y-cy)||1; ws.push([(cx-f.x)/d,(cy-f.y)/d,R-d]); }
    else if(s==='diamond'){ const a=W/2-2, b=H/2-2, ox=f.x-cx, oy=f.y-cy, gx=-(Math.sign(ox)||1)/a, gy=-(Math.sign(oy)||1)/b, g=Math.hypot(gx,gy)||1;
      ws.push([gx/g, gy/g, (1-Math.abs(ox)/a-Math.abs(oy)/b)/g]); }
    else { ws.push([1,0,f.x],[-1,0,W-f.x],[0,1,f.y],[0,-1,H-f.y]); }
    for(const [nx,ny,dist] of ws){ if(dist>=M) continue;
      const dot=dx*nx+dy*ny; if(dot<0){ dx-=dot*nx; dy-=dot*ny; }
      const w=Math.min(1,(M-dist)/(M-f.r))*1.6; dx+=nx*w; dy+=ny*w; }
    if(Math.hypot(dx,dy)<0.2){ const ax=cx-f.x, ay=cy-f.y, ad=Math.hypot(ax,ay)||1; dx=ax/ad; dy=ay/ad; }
  }
  if(curMap.hazards && curMap.hazards.length && !(e.c.skill.type==='chargeNuke' && f.aiOverride==='hunt')){   // 追蓄力秒杀的：绕路就来不及了，直接踩过去
    const HZ=curMap.hazards;
    // 每片熔岩留多宽的余量：平时 20px；夹在别的熔岩或墙之间的窄缝里就按缝有多宽来收，不然两边互相推，谁也过不去
    const padOf=hz=>{ let room=Math.min(f.x,W-f.x,f.y,H-f.y)-f.r; for(const h of HZ) if(h!==hz) room=Math.min(room, Math.hypot(f.x-h.x,f.y-h.y)-h.r-f.r); return f.r+Math.max(0,Math.min(20,room)); };
    const bad=(x,y,skip)=>{ const g=f.r+2; if(x<g || x>W-g || y<g || y>H-g || obstacleAt(x,y,f.r)) return true;
      for(const h of HZ) if(h!==skip && Math.hypot(x-h.x,y-h.y) < h.r+f.r-3) return true; return false; };
    let inside=false;
    for(const hz of HZ){                                             // 已经踩进去了：先出来；贴着边走时别往里蹭
      const R=hz.r+padOf(hz), ox=f.x-hz.x, oy=f.y-hz.y, od=Math.hypot(ox,oy)||1, ux=ox/od, uy=oy/od;
      if(od<Math.min(R, hz.r+f.r+6)){ dx=ux*2+dx*0.3; dy=uy*2+dy*0.3; inside=true; }
      else if(od<R+30){ const dot=dx*ux+dy*uy, w=Math.min(1,(R+30-od)/40); if(dot<0){ dx-=dot*ux*w; dy-=dot*uy*w; } dx+=ux*w*0.5; dy+=uy*w*0.5; }
    }
    // 路线要穿过熔岩：绕离得最近的那一片。拖太久（30 秒）就不绕了，直接踩过去拼命，免得隔着熔岩耗到超时
    if(!inside && battleT-(f.rew||0) < 30){
      const l2=Math.hypot(dx,dy)||1, hx=dx/l2, hy=dy/l2, look=Math.min(Math.hypot(e.x-f.x,e.y-f.y)+f.r, 260);
      const firstHit=(hx,hy,look,skip)=>{ let best=null, bt=1e9;
        for(const hz of HZ){ if(hz===skip) continue;
          if(Math.hypot(e.x-hz.x,e.y-hz.y) < hz.r-e.r) continue;     // 对手整个人站在这片里不出来：进去打
          const R=hz.r+padOf(hz), ox=f.x-hz.x, oy=f.y-hz.y, t=-(ox*hx+oy*hy); if(t<=0) continue;
          const pd=Math.hypot(ox+hx*t, oy+hy*t); if(pd>=R) continue;
          const ent=t-Math.sqrt(R*R-pd*pd); if(ent>look || ent>=bt) continue;
          bt=ent; best=hz; }
        return best; };
      const best=firstHit(hx,hy,look,null);
      const C=f.hzC && battleT<f.hzC.t ? f.hzC : null;               // 绕哪一边定了就坚持一会儿，不然会在原地左右摇摆
      if(!best){ f.hzC=null; }
      else {
        const side=(hz,k)=>{ const ox=f.x-hz.x, oy=f.y-hz.y, od=Math.hypot(ox,oy)||1, ux=ox/od, uy=oy/od, R=hz.r+padOf(hz), near=Math.max(0, Math.min(1, (R+40-od)/40));
          dx=-uy*k+ux*near*0.6; dy=ux*k+uy*near*0.6; };
        const blocked=(hz,k)=>{ const ox=f.x-hz.x, oy=f.y-hz.y, od=Math.hypot(ox,oy)||1, ux=ox/od, uy=oy/od, R=hz.r+f.r+1;
          for(const a of [0.45,0.9,1.35,1.8]){ const c=Math.cos(a), n=Math.sin(a)*k; if(bad(hz.x+(ux*c-uy*n)*R, hz.y+(uy*c+ux*n)*R, hz)) return true; } return false; };
        if(C && (C.h===best || C.force)){ C.t=Math.max(C.t, battleT+0.6); side(C.h, C.k); }
        else {
          const ox=f.x-best.x, oy=f.y-best.y, od=Math.hypot(ox,oy)||1, ux=ox/od, uy=oy/od;
          const sd=-uy*hx+ux*hy; let k = Math.abs(sd)<0.05 ? (f.strafe||1) : Math.sign(sd);   // 先挑和原方向更顺的一边
          const b1=blocked(best,k), b2=blocked(best,-k);
          if(b1 && !b2) k=-k;                                        // 这一边挤不过去（贴着墙，或者夹在两片熔岩中间）：走另一边
          if(b1 && b2){                                              // 两边都过不去（墙角的小熔泉对大个子就是死路）：掉头，绕着最大的那片从另一头过去
            let big=HZ[0]; for(const h of HZ) if(h!==best && h.r>big.r || big===best) big=h;
            const bx=f.x-big.x, by=f.y-big.y, bd=Math.hypot(bx,by)||1, kk=(-by/bd*ux + bx/bd*uy)>=0 ? 1 : -1;
            f.hzC={h:big, k:kk, t:battleT+2.5, force:true}; side(big, kk);
          } else { f.hzC={h:best, k, t:battleT+0.8}; side(best, k); }
        }
        // 绕着这一片走的路上又撞上另一片（比如沿大熔岩外圈走到墙角的小熔泉）：再绕一次，挑过得去的那边
        const cur=f.hzC ? f.hzC.h : best, m2=Math.hypot(dx,dy)||1, gx=dx/m2, gy=dy/m2, h2=firstHit(gx,gy,130,cur);
        if(h2){ const ox=f.x-h2.x, oy=f.y-h2.y, od=Math.hypot(ox,oy)||1, sd=-oy/od*gx+ox/od*gy; let k=sd>=0?1:-1;
          if(blocked(h2,k) && !blocked(h2,-k)) k=-k; side(h2,k); }
      }
    }
  }
  return [dx,dy];
}
/* 特殊地面怎么用（只影响 AI，只有带治疗泉或泥沼的自制地图才走这里）：
   治疗泉：掉了血就去抢，缺得越多、离得越近越想去；泉水上正有敌人的技能（或者正往那儿飞）就不去，已经站在里面就先躲开。
   泥沼：路线要穿过就从边上绕；对手自己站在里面时才进去。 */
function threatAt(f, x, y){                          // 这个位置有没有敌人的技能盖着。有就返回该往哪躲（从技能中心往外的方向）
  const out=(cx,cy,R)=>{ const dx=x-cx, dy=y-cy, d=Math.hypot(dx,dy); return d<R+f.r+6 ? (d>1 ? [dx/d,dy/d] : [f.strafe||1,0]) : null; }; let v;
  for(const m of meteors) if(m.team!==f.team && m.warn>0 && (v=out(m.x,m.y,m.range))) return v;
  for(const p of projectiles) if(p.team!==f.team){ const t=Math.max(0,Math.min(0.9,((x-p.x)*p.vx+(y-p.y)*p.vy)/((p.vx*p.vx+p.vy*p.vy)||1))), px=p.x+p.vx*t, py=p.y+p.vy*t; if(v=out(px,py,(p.aoeR||p.r)*0.8)) return v; }      // 火莲这种飞着的：看它接下来会经过哪
  for(const u of fighters){ if(u.team===f.team || !u.alive()) continue; const k=u.sk, s=u.c.skill;
    if(k.hole && (v=out(k.hole.x,k.hole.y,tier('range',s.range)))) return v;                                                     // 黑洞
    if(k.zones) for(const z of k.zones) if(v=out(z.x,z.y,s.radius)) return v;                                       // 剑阵
    if(k.clouds) for(const c of k.clouds) if(v=out(c.x,c.y,s.cloudR)) return v;                                     // 毒雾
    if(k.mines) for(const m of k.mines) if(!m.dead && (v=out(m.x,m.y,s.trigger))) return v;                         // 源纹
    if(k.wind){ const w=k.wind, c=Math.cos(w.a), n=Math.sin(w.a), a=(x-w.x)*c+(y-w.y)*n, b=(y-w.y)*c-(x-w.x)*n; if(a>-f.r && Math.abs(b)<(s.width||30)+f.r+6){ const q=b>=0?1:-1; return [-n*q,c*q]; } } }      // 一剑开天的那条线：往两侧躲
  return null; }
function useGround(f, e, dx, dy){
  if(f.confT>0 || f.go!==undefined) return [dx,dy]; const len=Math.hypot(dx,dy)||1; dx/=len; dy/=len;
  const miss=1-f.hp/f.maxHp, inIt=curMap.zones.some(z=>z.kind==='heal' && Math.hypot(f.x-z.x,f.y-z.y)<z.r+f.r);
  if(inIt){ const v=threatAt(f,f.x,f.y); if(v) return [v[0]*2+dx*0.3, v[1]*2+dy*0.3]; }                              // 站在泉水里挨技能：先躲
  if(miss>0.12 && !(e.c.skill.type==='chargeNuke' && f.aiOverride==='hunt')){ let best=null, bv=0;
    for(const z of curMap.zones){ if(z.kind!=='heal') continue; const d=Math.hypot(z.x-f.x,z.y-f.y), v=miss*(0.6+z.v/12)/(1+Math.max(0,d-z.r)/170); if(v>bv && !threatAt(f,z.x,z.y)){ bv=v; best=z; } }
    // 站在里面就近打：越靠中心拉力越小，够得着人就照常打；拖太久（30 秒）就不抢了，免得两边赖着不走
    if(best){ const ox=best.x-f.x, oy=best.y-f.y, d=Math.hypot(ox,oy)||1, w=Math.min(0.92, bv*2.1)*Math.min(1,d/(best.r*0.7))*(battleT-(f.rew||0)<30?1:0); dx=dx*(1-w)+ox/d*w; dy=dy*(1-w)+oy/d*w; } }
  if(!f.c.unstoppable) for(const z of curMap.zones){ if(z.kind!=='slow' || Math.hypot(e.x-z.x,e.y-z.y)<z.r) continue; const ox=f.x-z.x, oy=f.y-z.y, d=Math.hypot(ox,oy)||1; if(d<z.r) continue;      // 已经陷进去了就照直走出来
    const m=Math.hypot(dx,dy)||1, hx=dx/m, hy=dy/m, t=-(ox*hx+oy*hy); if(t<=0 || t>220 || t>Math.hypot(e.x-f.x,e.y-f.y)+z.r) continue; const sd=ox*hy-oy*hx, pd=Math.abs(sd), R=z.r+10; if(pd>=R) continue;
    const k=sd>=0?1:-1, w=(1-pd/R*0.5)*Math.min(1,R/Math.max(1,d-z.r*0.4)); dx=hx+hy*k*w*1.5; dy=hy-hx*k*w*1.5; }
  return [dx,dy]; }
// 把速度(vx,vy)朝目标方向(tx,ty)偏转，每帧最多转 rate*dt 弧度，保持速度大小
function steer(vx,vy,tx,ty,speed,rate,dt){
  const cur=Math.atan2(vy,vx), des=Math.atan2(ty,tx);
  let d=des-cur; while(d>Math.PI)d-=2*Math.PI; while(d<-Math.PI)d+=2*Math.PI;
  const na=cur+Math.max(-rate*dt, Math.min(rate*dt, d));
  return [Math.cos(na)*speed, Math.sin(na)*speed];
}
// 不同原型不同 AI：可在角色表用 ai 覆盖，否则按技能类型默认
// 往前推演：把 16 个方向各在脑子里走一秒多，挑结果最好的那个。每 0.1 秒想一次，不用随机数
// hunt  堵人：料到对方会往哪逃（会被墙挡住、只能贴着滑），挑能把距离压到最近的方向，所以会抄近路、往死角里赶
// evade 逃命：假设所有敌人都直扑过来，挑离最近的敌人最远、又不会跑进死角的方向
// keep  保持距离 D：对方扑过来就提前让开，又不退到自己打不着的地方
const AHEAD=7, STEP_T=0.18, CLAMP=[0,0], FAN=[-1.5,-0.75,0,0.75,1.5].map(a=>[Math.cos(a),Math.sin(a)]);
function clampPos(x, y, r){                          // 场地形状 + 柱子：走到这里实际会停在哪
  const s=arenaShape(), cx=W/2, cy=H/2;
  if(s==='circle'){ const R=Math.min(W,H)/2-r, dx=x-cx, dy=y-cy, d=Math.sqrt(dx*dx+dy*dy); if(d>R){ x=cx+dx/d*R; y=cy+dy/d*R; } }
  else if(s==='diamond'){ const a=W/2-r*1.3, b=H/2-r*1.3, q=Math.abs(x-cx)/a+Math.abs(y-cy)/b; if(q>1){ x=cx+(x-cx)/q; y=cy+(y-cy)/q; } }
  else { x=Math.max(r,Math.min(W-r,x)); y=Math.max(r,Math.min(H-r,y)); }
  const ob=curMap && curMap.obstacles; if(ob) for(const o of ob){
    if(o.r!==undefined){ const dx=x-o.x, dy=y-o.y, d=Math.sqrt(dx*dx+dy*dy)||1, m=o.r+r; if(d<m){ x=o.x+dx/d*m; y=o.y+dy/d*m; } }
    else { const hw=o.w/2+r, hh=o.h/2+r, dx=x-o.x, dy=y-o.y; if(Math.abs(dx)<hw && Math.abs(dy)<hh){ if(hw-Math.abs(dx)<hh-Math.abs(dy)) x=o.x+(dx<0?-hw:hw); else y=o.y+(dy<0?-hh:hh); } } }
  CLAMP[0]=x; CLAMP[1]=y; }
function foresee(f, e, mode, D){
  if(f.thinkT>battleT && f.thinkT-battleT<0.2 && f.think) return f.think;
  const rush=e.c.skill.type==='chargeNuke', sp=f.curSpeed()*STEP_T, hz=curMap && curMap.hazards, foes=mode==='evade' ? f.enemies() : [e], n=foes.length, X=new Array(n), Y=new Array(n); let best=-1e9, bx=1, by=0;
  for(let k=0;k<16;k++){ const a=k*Math.PI/8, ux=Math.cos(a), uy=Math.sin(a); let x=f.x, y=f.y, score=0; for(let i=0;i<n;i++){ X[i]=foes[i].x; Y[i]=foes[i].y; }
    for(let s=1;s<=AHEAD;s++){
      clampPos(x+ux*sp, y+uy*sp, f.r); x=CLAMP[0]; y=CLAMP[1]; let near=1e9;
      for(let i=0;i<n;i++){ const o=foes[i], q=(o.stunT>0 ? 0 : o.curSpeed()*STEP_T); let dx=x-X[i], dy=y-Y[i], d=Math.sqrt(dx*dx+dy*dy)||1;
        if(mode==='hunt'){ let bq=-1e9, nx=X[i], ny=Y[i];                                                 // 他逃：正后方、斜后方、两侧，哪边离我远、又不贴死角就往哪边
          for(let j=-2;j<=2;j++){ const co=FAN[j+2][0], si=FAN[j+2][1], ex=-(dx*co-dy*si)/d, ey=-(dx*si+dy*co)/d; clampPos(X[i]+ex*q, Y[i]+ey*q, o.r); const px=CLAMP[0], py=CLAMP[1], gx=x-px, gy=y-py, cx=px-W/2, cy=py-H/2, v=Math.sqrt(gx*gx+gy*gy)-0.3*Math.sqrt(cx*cx+cy*cy); if(v>bq){ bq=v; nx=px; ny=py; } }
          X[i]=nx; Y[i]=ny; }
        else { const m=Math.max(0,Math.min(q, d-f.r-o.r)); X[i]+=dx/d*m; Y[i]+=dy/d*m; }                       // 他追
        dx=x-X[i]; dy=y-Y[i]; d=Math.sqrt(dx*dx+dy*dy)-f.r-o.r; if(d<near) near=d; }
      if(near<0) near=0;
      score += mode==='hunt' ? -near*(0.5+s*0.12) : mode==='evade' ? Math.min(near,260)*(s===AHEAD?2:1) - (near<6?70:0) : -Math.abs(near-D);
      if(hz) for(const h of hz){ const dx=x-h.x, dy=y-h.y; if(dx*dx+dy*dy<(h.r+f.r)*(h.r+f.r)) score-=mode==='hunt' ? (rush?4:25) : 60; } }
    if(mode!=='hunt'){ const dx=x-W/2, dy=y-H/2; score-=Math.sqrt(dx*dx+dy*dy)*(mode==='evade'?0.9:0.35); }         // 别把自己走进墙角
    if(f.think) score+=(ux*f.think[0]+uy*f.think[1])*14;                                                         // 差不多好的时候别来回换方向
    if(score>best){ best=score; bx=ux; by=uy; } }
  f.think=[bx,by]; f.thinkT=battleT+0.1; return f.think; }
function aiHeading(f, e, dt){
  if(f.confT>0){ if(f.confA===undefined || Math.random()<dt*2.5) f.confA=Math.random()*6.283; return [Math.cos(f.confA), Math.sin(f.confA)]; }
  if(f.sk.vm){ const g=HOOK.heading(f); if(g) return g; }
  if(f.go!==undefined) return [Math.cos(f.go),Math.sin(f.go)];      // 代码角色的召唤物：主人指定了往哪走
  const vx=e.x-f.x, vy=e.y-f.y, d=Math.hypot(vx,vy)||1;
  const ux=vx/d, uy=vy/d, tx=-uy*f.strafe, ty=ux*f.strafe;   // 指向敌人 / 切向绕圈
  let ai = f.aiOverride || f.pick || f.c.ai || (f.c.def?f.c.def.ai:'') || 'chase';   // AI_PICK：js/aipick.js，每个角色实测胜率最高的走位
  // ---- 更讲究的走位，最后都落到 chase / kite / flee 三个基本动作上 ----
  // 对面是蓄力秒杀的（罗峰）：躲也活不了，不如全力压上去抢时间。身边有队友或召唤物挡刀的不用拼命
  if(e.c.skill.type==='chargeNuke' && ai!=='chase' && ai!=='hunt' && ai!=='evade' && !fighters.some(u=>u!==f && u.team===f.team && u.alive())) ai='chase';
  if(ai==='hunt' || ai==='evade') return foresee(f, e, ai, 0);
  if(ai==='keep') return foresee(f, e, 'keep', Math.max(6, tier('range', f.c.skill.range||'中')-f.r-10)*(1-0.8*Math.max(0,Math.min(1,(battleT-10)/14))));
  let kd=0, flank=0, pull=null;                     // kd：这次拉扯想保持的距离；flank：绕侧面的弧度；pull：想靠近的点
  const myCD=skillCD(f), hisCD=skillCD(e);
  const eReach = e.c.skill && e.c.skill.range ? tier('range', e.c.skill.range) : 60;
  if(ai==='stall'){                                 // 先避战：前几秒躲着走（手里的远程照打），到点再按本来的打法上
    // 只在对面是往上贴的打法时才躲；对面也在拉开的话，两边一起躲就没人打了，直接按本来的打法上
    const his=e.aiOverride || e.pick || e.c.ai || (e.c.def?e.c.def.ai:'') || 'chase';
    const hisClose = his==='chase' || his==='flank' || his==='cautious' || his==='phase';
    ai = (hisClose && (battleT-(f.rew||0)) < (f.c.stallT||9)) ? 'flee' : (f.c.ai || (f.c.def?f.c.def.ai:'') || 'chase');
  } else if(ai==='hitrun'){                         // 打了就跑：技能快好了才靠上去，冷却期间拉开
    ai = (!myCD || myCD.t < 0.4) ? 'chase' : 'kite';
  } else if(ai==='cautious'){                       // 残血保命：血少而且比对面更残时先拉开
    ai = (f.hp < f.maxHp*0.35 && f.hp/f.maxHp < e.hp/e.maxHp) ? 'kite' : 'chase';
  } else if(ai==='flank'){                          // 绕后：不走直线，兜一个大弧从侧面切进去
    ai='chase'; flank=0.9;
  } else if(ai==='dive'){                           // 收割：先拉扯消耗，等对面掉到四成血以下再扑上去
    ai = e.hp < e.maxHp*0.4 ? 'chase' : 'kite';
  } else if(ai==='bait'){                           // 骗技能：卡在对面刚好够不着的地方，等它技能进冷却再上
    if(hisCD && hisCD.total>0 && hisCD.t > hisCD.total*0.45) ai='chase'; else { ai='kite'; kd=eReach+e.r+f.r+30; }
  } else if(ai==='center'){                         // 占中：拉扯的同时往场地中间靠，不让自己被逼到墙角
    ai='kite'; pull=[W/2, H/2];
  } else if(ai==='guard'){                          // 抱团：贴着自己的召唤物或队友打，没有就正常拉扯
    const al=fighters.filter(u=>u!==f && u.team===f.team && u.alive());
    ai='kite'; if(al.length){ let cx=0,cy=0; for(const u of al){ cx+=u.x; cy+=u.y; } pull=[cx/al.length, cy/al.length]; }
  }
  const orbit = ai==='orbit';                       // 绕圈：卡在自己射程边上一直横着走，很少直进直退
  if(orbit) ai='kite';
  if(ai==='phase'){                                // 韩立：半血逃+回血，回满55%再战
    if(f.fleeing){ if(f.hp >= f.maxHp*0.55) f.fleeing=false; }
    else if(f.hp < f.maxHp*0.5) f.fleeing=true;
    if(f.fleeing){ f.hp=Math.min(f.maxHp, f.hp + (f.c.fleeHeal||16)*dt); ai='flee'; }
    else ai='chase';
  }
  // 紧迫度：打久了拉扯/逃跑逐渐转为进攻，避免"你追我跑"僵局到超时
  const urg=Math.max(0, Math.min(1, (battleT-8)/14));
  if(ai==='flee'){                                             // 逃：随紧迫度由逃转追
    const sgn=2*urg-1;                                         // urg0→-1远离, urg1→+1逼近
    const fw=0.6*(f.mv? f.mv.strafe : 1);
    return [ux*sgn + tx*fw*(1-urg), uy*sgn + ty*fw*(1-urg)];
  }
  if(ai==='kite'){                                             // 保持距离拉扯（紧迫时距离收缩）
    // 期望距离不能超过自己的有效射程，否则会站在自己打不到的地方（被长手风筝时尤其致命）
    const reach=f.c.skill && f.c.skill.range ? tier('range', f.c.skill.range) : 0;
    let D=kd || (f.c.kiteDist||175)*(f.mv? f.mv.kite : 1);
    if(reach && !kd) D=Math.min(D, reach*0.8);
    D*=(1-urg);
    const s=Math.max(-1,Math.min(1,(d-D)/(D||1)));
    // 切向只在"距离刚好"时最强；离期望距离越远越要直线逼近/逃离，别绕圈
    const off=Math.min(1, Math.abs(d-D)/(D||1));
    const tw=(orbit? 1.6 : 0.7)*(f.mv? f.mv.strafe : 1)*(1-urg)*(orbit? 1 : (1-off));
    if(pull){ const px=pull[0]-f.x, py=pull[1]-f.y, pd=Math.hypot(px,py)||1, w=Math.min(0.7, pd/160); return [ux*s + tx*tw + px/pd*w, uy*s + ty*tw + py/pd*w]; }
    return [ux*s + tx*tw, uy*s + ty*tw];
  }
  // chase：扑向敌人。远的时候带一点各自不同的弧线和左右晃动，贴近（约 90px 内）就收成直线，
  // 所以不会像固定切向那样绕圈"二人转"撞不到人
  if(!f.mv) return [ux, uy];
  const far=Math.max(0, Math.min(1, (d-90)/160));
  const side=(f.mv.curve + flank + f.mv.wAmp*Math.sin(battleT*f.mv.wFreq+f.mv.wPhase))*far;
  return [ux + tx*side, uy + ty*side];
}
function nearestEnemyPoint(x,y,team){
  let best=null,bd=1e9;
  for(const e of fighters){ if(e.alive()&&e.team!==team){ const d=(e.x-x)*(e.x-x)+(e.y-y)*(e.y-y); if(d<bd){bd=d;best=e;} } }
  return best;
}
// 击退：让目标在 dur 秒内朝 ang 方向滑 dist 这么远。onSlam(目标)：滑行途中撞到边界或障碍时调用
function knockback(tg, ang, dist, dur, onSlam){
  tg.kb={ vx:Math.cos(ang)*dist/dur, vy:Math.sin(ang)*dist/dur, t:dur, onSlam:onSlam||null };
}
/* ---------- 时光倒流：把整个战场原样拍下来，倒流时原样放回去 ----------
   拍的是全部东西：每个单位身上的所有字段（位置、血量、技能冷却、倒地计时、攒的层数、控制和增益…）和场上所有飞行物。
   不用每个技能自己声明要倒流什么，新角色写完就自动支持。场上有会倒流的人时才拍，每 0.05 秒一张，留最近 5.5 秒。 */
let worldHist=[], _histN=0;
const REW_FIX={c:1, mechDef:1, mechP:1, mv:1, player:1, pnum:1, castQueued:1, _u:1, mh0:1};          // 开打后不变的，和玩家操控相关的：不拍
const REW_KEEP={sk:1, rew:1, maxHp:1, speed:1, dmgMult:1, contact:1, baseContact:1, critChance:1, critMult:1, sap:1, maxShield:1};   // 发动倒流的人带着记忆回去：自己的技能状态和成长不倒流
function rewCopy(v, memo){          // 深拷贝；单位只记是谁，角色设定这类不变的也只记引用
  if(v===null || typeof v!=='object') return v;
  const a=Array.isArray(v), p=a?null:Object.getPrototypeOf(v), m=!a && v instanceof Map, s=!a && !m && v instanceof Set;
  if(!a && !m && !s && p!==Object.prototype && p!==null) return v;
  if(!a && !m && !s && v.skill && v.id) return v;
  const o0=memo.get(v); if(o0) return o0;
  const o = a ? new Array(v.length) : m ? new Map() : s ? new Set() : Object.create(p); memo.set(v,o);
  if(a) for(let i=0;i<v.length;i++) o[i]=rewCopy(v[i],memo);
  else if(m) for(const [k,x] of v) o.set(k, rewCopy(x,memo)); else if(s) for(const x of v) o.add(x);
  else for(const k in v) o[k]=rewCopy(v[k],memo);
  return o;
}
const rewKeeps=u=>u.c.skill.type==='chronoCicada';
function worldSnap(){
  const memo=new Map(), list=[];
  for(const u of fighters.concat(pendingSpawns)){ const o={}, keep=rewKeeps(u); for(const k in u) if(!REW_FIX[k] && !(keep && REW_KEEP[k])) o[k]=rewCopy(u[k],memo); const d=u.c.def; list.push([u, o, d && d.snapRew ? d.snapRew(u) : null]); }
  return { t:battleT, list, fly:[projectiles,swords,explosions,meteors,bullets,bolts].map(a=>rewCopy(a,memo)) };
}
function recordWorld(){
  if(!fighters.some(u=>{ const d=u.c.def; return d && d.rewinds && d.rewinds(u); })) return;
  if(_histN++%3) return;
  worldHist.push(worldSnap()); while(battleT-worldHist[0].t>5.5) worldHist.shift();
}
// 找 back 秒前的那张；from 之前的不认（倒流过一次之后要重新攒）
function worldAt(back, from){ let h=null; for(const s of worldHist){ if(battleT-s.t < back) break; if(s.t>=(from||0)) h=s; } return h; }
// 放回去。by 是发动的人；only 只倒这一个单位（不动飞行物，也不抹掉后来的单位）
function worldRestore(h, by, only){
  const memo=new Map(), ago=battleT-h.t, was=new Set();
  for(const [u,o,x] of h.list){
    was.add(u); if((only && u!==only) || !fighters.includes(u)) continue;
    const keep = u===by || rewKeeps(u), hp=o.hp;
    for(const k in u) if(!(k in o) && !REW_FIX[k] && !(keep && REW_KEEP[k])) u[k]=undefined;       // 那时还没有的状态
    for(const k in o) if(!(keep && REW_KEEP[k])) u[k]=rewCopy(o[k],memo);
    if(!keep){ u.rew=(o.rew||0)+ago; const d=u.c.def; if(x && d.restRew) d.restRew(u, x); }     // 按时间成长的用 battleT-rew 当自己的钟，这里把钟拨回去
    u.hp=Math.min(u.maxHp, hp); u._scd=false;
  }
  if(only) return;
  for(const u of fighters) if(!was.has(u)){ u.hp=0; if(u.sk.vm) u.sk.vm.dead=true; }          // 那一刻还没出生的：抹掉
  pendingSpawns=[]; [projectiles,swords,explosions,meteors,bullets,bolts]=h.fly.map(a=>rewCopy(a,memo));
}
// 新角色通用的普攻：冷却好了就打最近的敌人。opts 可以改射程 / 伤害 / 冷却。命中返回目标，否则返回 null
function basicAttack(f, dt, s, opts){
  const k=f.sk, o=opts||{};
  if(k.beam){ k.beam.t-=dt; if(k.beam.t<=0) k.beam=null; }
  k.t-=dt; if(k.t>0) return null;
  const tg=f.nearestEnemy();
  if(tg && Math.hypot(tg.x-f.x,tg.y-f.y) < (o.range!==undefined? o.range : tier('range',s.range))+tg.r && okCast(f)){
    if(f.player) f.castQueued=false;
    const ok=hitSingle(tg, (o.dmg!==undefined? o.dmg : tier('dmg',s.dmg))*f.dmgMult, f);
    k.beam={x:tg.x,y:tg.y,t:0.18}; k.t=o.cd||s.cd; return ok? tg : null;
  }
  if(!f.player) k.t=0.12;
  return null;
}
function reflect(f,nx,ny){
  const dot=f.vx*nx+f.vy*ny;
  f.vx-=2*dot*nx; f.vy-=2*dot*ny;
  const m=Math.hypot(f.vx,f.vy)||1, sp=f.curSpeed();
  f.vx=f.vx/m*sp; f.vy=f.vy/m*sp;
}

// 玩家操控时主动技能只在"按了技能键(castQueued) 且 冷却就绪"时释放；AI 永远自动释放。
// 关键：不清零冷却计时，所以按住技能键最多每个冷却放一次，杜绝极限连发。
function okCast(f){ return !f.player || f.castQueued; }
// 主动技能的冷却读数：{t:剩余, total:总时长}；无主动技能返回 null
function skillCD(f){ const s=f.c.skill, d=f.c.def; return d&&d.cd? d.cd(f,s) : null; }
// 把一份角色设定的伤害整体乘 k：按档位取的伤害在 tier 里乘；直接写成数字的伤害在这里乘。强制平衡和代码角色借技能都用它
function scaleSkill(h, k){ h.atkMul=k; if(h.windRam) h.windRam*=k; const ty=h.skill.type;
  for(const q in h.skill) if(typeof h.skill[q]==='number' && (['dps','burn','bite','poison','dot','bulletDmg','dmg0'].includes(q) || (ty==='deepBlue' && q==='dmgUp') || (['abyssSun','thirdEye'].includes(ty) && ['base','ramp','maxDps'].includes(q)))) h.skill[q]*=k;
  return h; }
function tickSkill(f, dt){ const s=f.c.skill, d=f.c.def; if(d&&d.tick){ dmgK=f.c.atkMul||1; d.tick(f,dt,s); dmgK=1; } }

function updateProjectiles(dt){
  for(const p of projectiles){
    const tg=nearestEnemyPoint(p.x,p.y,p.team);   // 轻微追踪
    if(tg){ const hm=(p.homing!==undefined?p.homing:2.2);
      const [vx,vy]=steer(p.vx,p.vy,tg.x-p.x,tg.y-p.y,p.speed,hm,dt); p.vx=vx; p.vy=vy; }
    p.x+=p.vx*dt; p.y+=p.vy*dt; p.life-=dt;
    let boom=false;
    // 撞墙/撞障碍爆炸
    if(outOfArena(p.x,p.y)||p.life<=0||obstacleAt(p.x,p.y,p.r)) boom=true;
    // 撞敌人爆炸
    if(!boom){
      for(const e of fighters){
        if(e.alive() && e.team!==p.team && Math.hypot(e.x-p.x,e.y-p.y)<e.r+p.r){ boom=true; break; }
      }
    }
    if(boom){ p.dead=true; explode(p.x,p.y,p.aoeR,p.aoeD,p.team); }
  }
  projectiles=projectiles.filter(p=>!p.dead);
}

function updateFlyingSwords(dt){
  for(const s of swords){
    const tg=nearestEnemyPoint(s.x,s.y,s.team);   // 御剑追踪
    if(tg){ const [vx,vy]=steer(s.vx,s.vy,tg.x-s.x,tg.y-s.y,s.speed,5,dt); s.vx=vx; s.vy=vy; }
    s.x+=s.vx*dt; s.y+=s.vy*dt; s.life-=dt;
    if(outOfArena(s.x,s.y)||s.life<=0){ s.dead=true; continue; }
    for(const e of fighters){
      if(e.alive() && e.team!==s.team && Math.hypot(e.x-s.x,e.y-s.y)<e.r+6){
        if(hitSingle(e, s.dmg)) s.dead=true;   // 命中则消失；被闪避则穿过
        else s.dead=true;                       // 简化：擦身也消失
        break;
      }
    }
  }
  swords=swords.filter(s=>!s.dead);
}

function updateBullets(dt){
  for(const b of bullets){
    const tg=nearestEnemyPoint(b.x,b.y,b.team);      // 轻微追踪
    if(tg){ const [vx,vy]=steer(b.vx,b.vy,tg.x-b.x,tg.y-b.y,b.speed,3,dt); b.vx=vx; b.vy=vy; }
    b.x+=b.vx*dt; b.y+=b.vy*dt; b.life-=dt;
    if(outOfArena(b.x,b.y)||b.life<=0||obstacleAt(b.x,b.y,3)){ b.dead=true; continue; }
    for(const e of fighters){
      if(e.alive() && e.team!==b.team && Math.hypot(e.x-b.x,e.y-b.y)<e.r+4){
        hitSingle(e, b.dmg); b.dead=true; break;    // 命中或被闪避都消失
      }
    }
  }
  bullets=bullets.filter(b=>!b.dead);
}
function explode(x,y,range,dmg,team){
  explosions.push({x,y,r:range,t:0,max:0.35});
  for(const e of fighters){
    if(e.alive() && e.team!==team && Math.hypot(e.x-x,e.y-y)<range+e.r){
      hurt(e, rollDmg(dmg));
    }
  }
}
function updateExplosions(dt){
  for(const ex of explosions){ ex.t+=dt; if(ex.t>=ex.max) ex.dead=true; }
  explosions=explosions.filter(e=>!e.dead);
}
function updateMeteors(dt){
  for(const m of meteors){
    if(m.warn>0){                       // 预警下落中
      m.warn-=dt;
      if(m.warn<=0){                    // 砸落：范围内敌人掉血 + 石化
        for(const e of fighters){
          if(e.alive() && e.team!==m.team && Math.hypot(e.x-m.x,e.y-m.y)<m.range+e.r){
            hurt(e, rollDmg(m.dmg)); e.stunT=m.petrify;
          }
        }
        m.flash=0.3;
      }
    } else { m.flash-=dt; if(m.flash<=0) m.dead=true; }
  }
  meteors=meteors.filter(m=>!m.dead);
}

function teamLabel(side){        // 队伍描述："纪宁×2+萧炎"
  const cnt={}; teams[side].forEach(id=>cnt[id]=(cnt[id]||0)+1);
  return Object.entries(cnt).map(([id,n])=> nm(id)+(n>1?'×'+n:'')).join('+') || L('空','empty');
}
// 召唤物不计入存活判定（否则一方靠随从"不死"）
function teamAlive(team){ return fighters.some(f=>f.team===team && f.alive() && !f.isSummon); }
// 大乱斗的结算：谁先倒下先记名次，剩一队（或到时间）就结束。返回名次最后写进 ffa.rank：[{i, id, t}]，第一名在前
function ffaCheck(){
  const live=[]; for(const t of ffa.names){
    if(teamAlive(t)){ live.push(t); delete ffa.out[t]; continue; }          // 被春秋蝉拉回来的，出局记录作废
    if(ffa.out[t]!==undefined) continue;
    for(const f of fighters) if(f.team===t && !f.isSummon){ const d=f.c.def; if(d && d.onWipe && d.onWipe(f, f.c.skill)) return; }
    ffa.out[t]=battleT; }
  const over=battleT>=FFA_TIME; if(live.length>1 && !over) return;
  running=false; lastWinSide=null;
  const frac=t=>{ let s=0,n=0; for(const f of fighters) if(f.team===t && f.alive() && !f.isSummon){ s+=(f.hp+f.shield)/(f.maxHp+f.maxShield); n++; } return n?s/n:0; };
  const all=ffa.names.map((t,k)=>{ const idx=ffa.team ? ffa.ids.map((x,i)=>i).filter(i=>String(ffa.team[i])===t) : [k]; return {i:idx[0], id:ffa.ids[idx[0]], team:t, idx, t:ffa.out[t], hp:frac(t)}; });
  all.sort((a,b)=> (b.t===undefined?1e9+b.hp:b.t)-(a.t===undefined?1e9+a.hp:a.t) || a.i-b.i);
  // 同一步倒下的分不出先后：并列。place 是名次，tie 表示有人和他并列
  all.forEach((r,k)=>{ const p=all[k-1]; r.place = p && p.t===r.t && p.hp===r.hp ? p.place : k+1; }); all.forEach(r=>{ r.tie=all.filter(x=>x.place===r.place).length>1; });
  ffa.rank=all;
  const w = live.length===0 ? L('同归于尽','Mutual destruction') : (over && live.length>1 ? L('时间到 · ','Time · ') : '')+(ffa.team ? teamNm(all[0].team) : nm(all[0].id))+(over && live.length>1 ? L(' 血量领先',' leads on HP') : '');
  ffa.draw = live.length===0;
  finishWith(live.length===1 ? live[0] : live.length ? undefined : null, w);
}
// 名次那几个字：第 1 名 / 并列第 1 名
function placeText(r){ return r.tie ? L('并列第 '+r.place+' 名　','Tied #'+r.place+'  ') : L('第 '+r.place+' 名　','#'+r.place+'  '); }
function checkEnd(){
  if(ffa) return ffaCheck();
  const lAlive=teamAlive('L');
  const rAlive=teamAlive('R');
  const timeout = battleT>=MATCH_MAX;
  if(lAlive&&rAlive&&!timeout) return;
  // 团灭挽救：某些技能（如春秋蝉）能在判负前逆转时间，把死者拉回来
  if(!timeout){
    for(const side of ['L','R']){
      if(side==='L'? lAlive : rAlive) continue;       // 这一方没被团灭
      for(const f of fighters){
        if(f.team!==side || f.isSummon) continue;     // 含已阵亡者：他自己也能被时间拉回
        const d=f.c.def;
        if(d && d.onWipe && d.onWipe(f, f.c.skill)) return;   // 挽回成功，比赛继续
      }
    }
  }
  running=false; lastWinSide=null;
  const nmL=L('左方 ','Left ')+teamLabel('L'), nmR=L('右方 ','Right ')+teamLabel('R');
  const TO=L('时间到 · ','Time · '), LEAD=L(' 血量领先',' leads on HP');
  let winner, wIds, lIds;
  if(lAlive&&rAlive){                    // 超时：比剩余血量%（含护盾）
    const frac=team=>{ let s=0,n=0; for(const f of fighters) if(f.team===team&&f.alive()){
      s+=(f.hp+f.shield)/(f.maxHp+f.maxShield); n++; } return n? s/n : 0; };
    const fl=frac('L'), fr=frac('R');
    if(Math.abs(fl-fr)<0.02){ winner=TO+L('平局','Draw'); wIds=[]; lIds=[...teams.L,...teams.R]; }
    else if(fl>fr){ winner=TO+nmL+LEAD; wIds=teams.L.slice(); lIds=teams.R.slice(); lastWinSide='L'; }
    else { winner=TO+nmR+LEAD; wIds=teams.R.slice(); lIds=teams.L.slice(); lastWinSide='R'; }
  }
  else if(lAlive){ winner=nmL; wIds=teams.L.slice(); lIds=teams.R.slice(); lastWinSide='L'; }
  else if(rAlive){ winner=nmR; wIds=teams.R.slice(); lIds=teams.L.slice(); lastWinSide='R'; }
  else { winner=L('双方同归于尽','Mutual destruction'); wIds=[]; lIds=[...teams.L,...teams.R]; }
  recordResult(wIds, lIds);
  // 最后一击的慢镜头；倍速下同样缩短（和结算卡一样最多按 2 倍缩）
  finishWith(timeout ? undefined : lastWinSide, winner);
}

/* =====================================================================
   6) 渲染
   ===================================================================== */
// 一个单位身上技能自带的画面（球体下层）。full：连身后的装束一起画
function skillArt(f, st, full){
    // 罗峰蓄力环 + 秒杀光束
    if(st.type==='chargeNuke'){
      const prog=Math.max(0,1-f.sk.t/st.chargeTime);
      ctx.beginPath(); ctx.arc(f.x,f.y,f.r+5+prog*12,0,6.283*prog);
      ctx.strokeStyle=`rgba(255,90,120,${0.35+0.6*prog})`; ctx.lineWidth=3; ctx.stroke();
    }
    if(full) FX.back(ctx, f);                                                   // 身后的装束（剑、翅膀、机甲、火焰……）
    // 技能自定义绘制：角色文件里的 draw(f,ctx,s) 钩子
    { const d=f.c.def; if(d && d.draw) d.draw(f, ctx, st); }
    // 机制自定义绘制：mechanics/*.js 里的 draw(f,ctx,p) 钩子
    if(f.mechDef && f.mechDef.draw) f.mechDef.draw(f, ctx, f.mechP);
    // 韩立重剑横扫
    if(st.type==='meleeSwing' && f.sk.swinging) FX.swing(ctx, f, st);
    // 石昊回血光环
    if(st.type==='regen' && f.hp<f.maxHp){
      ctx.beginPath(); ctx.arc(f.x,f.y,f.r+3,0,6.283);
      ctx.strokeStyle='rgba(120,230,150,.5)'; ctx.lineWidth=2; ctx.stroke();
    }
    // 护盾环（按剩余盾量画弧）
    if(st.type==='shield' && f.shield>0){
      ctx.beginPath(); ctx.arc(f.x,f.y,f.r+5,-Math.PI/2,-Math.PI/2+6.283*(f.shield/f.maxShield));
      ctx.strokeStyle='rgba(255,200,90,.9)'; ctx.lineWidth=4; ctx.stroke();
    }
    // 绕身飞剑（视觉，仅蓄力阶段显示）
    if(f.c.skill.type==='orbitSwords' && f.sk.phase==='orbit'){
      const s=f.c.skill;
      for(let k=0;k<s.count;k++){
        const ang=f.sk.ang+k*(Math.PI*2/s.count);
        const sx=f.x+Math.cos(ang)*s.orbitR, sy=f.y+Math.sin(ang)*s.orbitR;
        const g=Math.min(1,(s.orbitTime-f.sk.t)/0.3), u=1-(1-g)*(1-g);        // 剑尖朝外；刚长出来时从身边伸出去
        const px=f.x+(sx-f.x)*(0.5+0.5*u), py=f.y+(sy-f.y)*(0.5+0.5*u), tg=f.sk.t<0.25 ? f.nearestEnemy() : null;
        FX.arm(ctx, 'crystalSword', px, py, tg ? FX.turn(ang, Math.atan2(tg.y-py,tg.x-px), Math.min(1,(0.25-f.sk.t)/0.18)) : ang, 34*(0.3+0.7*u), u);      // 出手前先把剑尖转向敌人
      }
    }
}
// 画一张地图：底纹、边界、熔岩、特殊地面、障碍。对战和地图编辑器（js/mapmaker.js）都用它
function paintMap(ctx, m){
  const P=pal(), W=m.w, H=m.h, shp=m.shape||'rect', cx=W/2, cy=H/2;
  ctx.save();                                                // 非矩形时只在场地里画底纹
  if(shp==='circle'){ ctx.beginPath(); ctx.arc(cx,cy,Math.min(W,H)/2,0,6.283); ctx.clip(); }
  else if(shp==='diamond'){ ctx.beginPath(); ctx.moveTo(cx,0); ctx.lineTo(W,cy); ctx.lineTo(cx,H); ctx.lineTo(0,cy); ctx.closePath(); ctx.clip(); }
  ctx.strokeStyle=P.grid; ctx.lineWidth=1;
  for(let gx=0;gx<W;gx+=44){ ctx.beginPath();ctx.moveTo(gx,0);ctx.lineTo(gx,H);ctx.stroke(); }
  for(let gy=0;gy<H;gy+=44){ ctx.beginPath();ctx.moveTo(0,gy);ctx.lineTo(W,gy);ctx.stroke(); }
  ctx.restore();
  const eDmg=m.edgeDamage;                                   // 带电边界画成红色虚线
  ctx.strokeStyle = eDmg ? 'rgba(255,90,70,.9)' : P.edge; ctx.lineWidth = eDmg ? 3 : 2; if(eDmg) ctx.setLineDash([8,6]);
  if(shp==='circle'){ ctx.beginPath(); ctx.arc(cx,cy,Math.min(W,H)/2-1,0,6.283); ctx.stroke(); }
  else if(shp==='diamond'){ ctx.beginPath(); ctx.moveTo(cx,2); ctx.lineTo(W-2,cy); ctx.lineTo(cx,H-2); ctx.lineTo(2,cy); ctx.closePath(); ctx.stroke(); }
  else ctx.strokeRect(1,1,W-2,H-2);
  ctx.setLineDash([]);
  if(m.zones) for(const z of m.zones){                       // 治疗泉（绿，加号）、泥沼（褐，横纹）、加速带（青，箭头）
    const c={heal:'90,220,130', slow:'170,130,80', haste:'80,200,255'}[z.kind]; ctx.save(); ctx.beginPath(); ctx.arc(z.x,z.y,z.r,0,6.283); ctx.fillStyle='rgba('+c+',.16)'; ctx.fill(); ctx.strokeStyle='rgba('+c+',.6)'; ctx.lineWidth=2; ctx.stroke(); ctx.clip(); ctx.strokeStyle='rgba('+c+',.45)'; ctx.lineWidth=2.5; ctx.beginPath();
    for(let y=z.y-z.r+14;y<z.y+z.r;y+=26) for(let x=z.x-z.r+14+(Math.round((y-z.y+z.r)/26)%2?13:0);x<z.x+z.r;x+=28){ if(z.kind==='heal'){ ctx.moveTo(x-4,y); ctx.lineTo(x+4,y); ctx.moveTo(x,y-4); ctx.lineTo(x,y+4); } else if(z.kind==='slow'){ ctx.moveTo(x-7,y); ctx.quadraticCurveTo(x-3,y-4,x,y); ctx.quadraticCurveTo(x+3,y+4,x+7,y); } else { ctx.moveTo(x-4,y+3); ctx.lineTo(x,y-2); ctx.lineTo(x+4,y+3); } }
    ctx.stroke(); ctx.restore(); }
  if(m.hazards) for(const hz of m.hazards){
    ctx.beginPath(); ctx.arc(hz.x,hz.y,hz.r,0,6.283);
    ctx.fillStyle='rgba(200,60,40,.18)'; ctx.fill();
    ctx.strokeStyle='rgba(255,110,70,.55)'; ctx.setLineDash([6,6]); ctx.lineWidth=2; ctx.stroke(); ctx.setLineDash([]);
  }
  if(m.obstacles) for(const o of m.obstacles){
    ctx.beginPath();
    if(o.r!==undefined) ctx.arc(o.x,o.y,o.r,0,6.283); else ctx.rect(o.x-o.w/2, o.y-o.h/2, o.w, o.h);
    ctx.fillStyle=P.obs; ctx.fill(); ctx.strokeStyle=P.obsEdge; ctx.lineWidth=2; ctx.stroke();
  }
}
function draw(){
  const P=pal(); FX.sync();                 // 特效都在 js/fx.js：只画，不影响胜负

  ctx.save(); ctx.translate(0,PT);
  ctx.fillStyle=P.bg; fillAll();
  if(ko){ const z=koZoom(); ctx.save(); ctx.translate(Math.max(W-W*z,Math.min(0,W/2-ko.x*z)), Math.max(H-H*z,Math.min(0,H/2-ko.y*z))); ctx.scale(z,z); }      // 镜头推近，边上不会露白
  paintMap(ctx, curMap||{w:W,h:H});
  for(const ex of explosions) FX.explosion(ctx, ex);
  for(const m of meteors) FX.meteor(ctx, m);                         // 陨石（预警 → 冲击）
  for(const p of projectiles) FX.lotus(ctx, p.x, p.y, p.r*1.5, battleT*4, 1);
  for(const b of bolts) if(b.el!==undefined) FX.element(ctx, b); else FX.bolt(ctx, b.x1, b.y1, b.x2, b.y2, '150,215,255', b.t/0.22, (b.x2+b.y2)|0, 3);
  for(const b of bullets) FX.bullet(ctx, b);
  for(const s of swords) FX.flyingSword(ctx, s);
  // 蓝银缠绕连线（画在球体下层）
  for(const f of fighters){
    if(f.alive() && f.c.skill.type==='entangle' && f.sk.tetherT>0 && f.sk.tether && f.sk.tether.alive()){
      FX.vine(ctx, f.x, f.y, f.sk.tether.x, f.sk.tether.y, 0.9, 1);
    }
  }
  // 结算卡：只压暗场地，站着的人画在上面，保持原来的亮度
  { const a=outroAlpha(); if(a>0){ ctx.save(); ctx.globalAlpha=a*0.62; ctx.fillStyle=P.bg; fillAll(); ctx.restore(); } }
  if(HOOK.ghosts) HOOK.ghosts(ctx, 0);                                 // 代码角色借来的技能，画在球体下层
  // 角色
  for(const f of fighters){
    if(!f.alive()) continue;
    const st=f.c.skill;
    skillArt(f, st, true);
    // 被缠绕标记
    if(f.slowT>0){ ctx.beginPath(); ctx.arc(f.x,f.y,f.r+2,0,6.283);
      ctx.strokeStyle='rgba(120,180,255,.6)'; ctx.setLineDash([4,4]); ctx.lineWidth=2; ctx.stroke(); ctx.setLineDash([]); }
    // 球体（body：本体不是球的，自己画）
    if(f.c.def && f.c.def.body && !f.skin) f.c.def.body(f, ctx, st);
    else {
    ctx.beginPath(); ctx.arc(f.x,f.y,f.r,0,6.29);
    ctx.fillStyle=(f.skin?f.skin.color:f.c.color) || f.color; ctx.fill();          // 角色专属主色
    ctx.strokeStyle=f.color; ctx.lineWidth=3.5; ctx.stroke(); // 外圈=阵营色（蓝左/红右）
    if(f.c.emblem) drawEmblem(ctx, f.skin?f.skin.emblem:f.c.emblem, f.x, f.y, f.r*0.62, 'rgba(15,18,26,.82)'); // 图腾
    }
    FX.front(ctx, f);                                                  // 手里的武器、机甲的胳膊
    // 石化：灰岩覆盖
    if(f.stunT>0){ ctx.beginPath(); ctx.arc(f.x,f.y,f.r,0,6.283);
      ctx.fillStyle='rgba(140,140,155,.6)'; ctx.fill(); }
    // 被封印：金色锁环 + 一道斜杠（技能停摆）
    if(f.silT>0){ ctx.beginPath(); ctx.arc(f.x,f.y,f.r+6,0,6.283);
      ctx.setLineDash([2,4]); ctx.strokeStyle='rgba(255,215,120,.95)'; ctx.lineWidth=3; ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(f.x-f.r*.7,f.y-f.r*.7); ctx.lineTo(f.x+f.r*.7,f.y+f.r*.7);
      ctx.strokeStyle='rgba(255,215,120,.85)'; ctx.lineWidth=3; ctx.stroke(); }
    // 时空印记：青色钟面刻度
    if(f.cdSlowT>0){ ctx.beginPath(); ctx.arc(f.x,f.y,f.r+8,0,6.283);
      ctx.setLineDash([1,7]); ctx.strokeStyle='rgba(120,235,235,.9)'; ctx.lineWidth=4; ctx.stroke(); ctx.setLineDash([]); }
    // 气运落空 / 星魂挡下：一闪而过的环
    if(f.luckFlash>0 || f.blockFlash>0){ ctx.beginPath(); ctx.arc(f.x,f.y,f.r+5,0,6.283);
      ctx.strokeStyle = f.luckFlash>0 ? 'rgba(255,215,90,.9)' : 'rgba(200,220,255,.95)'; ctx.lineWidth=3; ctx.stroke(); }
    // 占卜闪避：紫色虚影光环
    if(f.dodgeT>0){ ctx.beginPath(); ctx.arc(f.x,f.y,f.r+4,0,6.283);
      ctx.setLineDash([3,5]); ctx.strokeStyle='rgba(190,130,255,.85)'; ctx.lineWidth=2.5; ctx.stroke(); ctx.setLineDash([]); }
    // 玩家操控标记：白色光环 + "你"
    if(f.player && ONLINE.drv && f.pnum!==ONLINE.drv.num){ ctx.fillStyle=f.color; ctx.font='bold 11px sans-serif'; ctx.textAlign='center'; ctx.fillText(ONLINE.drv.no(f.pnum)+L('号',''), f.x, f.y-f.r-18); }     // 联机大乱斗：别人只标号码，不露冷却
    else if(f.player){
      ctx.beginPath(); ctx.arc(f.x,f.y,f.r+7,0,6.283);
      ctx.strokeStyle='#fff'; ctx.lineWidth=2.5; ctx.stroke();
      ctx.fillStyle='#fff'; ctx.font='bold 11px sans-serif'; ctx.textAlign='center';
      ctx.fillText(ONLINE.lock ? L('你','YOU') : pvpMode? ('P'+f.pnum) : L('你','YOU'), f.x, f.y-f.r-14);
      // 技能冷却环：转满=就绪(绿)，充能中(金)+剩余秒数
      const cd=skillCD(f);
      if(cd){
        const prog = cd.total>0 ? Math.max(0,Math.min(1, 1-cd.t/cd.total)) : 1;
        ctx.beginPath(); ctx.arc(f.x,f.y,f.r+11,-Math.PI/2,-Math.PI/2+6.283*prog);
        ctx.strokeStyle = cd.t<=0 ? 'rgba(120,255,150,.95)' : 'rgba(255,205,90,.85)';
        ctx.lineWidth=3.5; ctx.stroke();
        ctx.fillStyle='rgba(255,255,255,.9)'; ctx.font='bold 10px sans-serif';
        ctx.fillText(cd.t<=0? L('就绪','READY') : cd.t.toFixed(1), f.x, f.y+f.r+18);
      }
    }
    // 名字
    // 名字画在球下方（不挡图腾）；录制模式下加大加描边，视频里看得清
    const fs = recMode? 15 : 12;
    ctx.font='bold '+fs+'px sans-serif'; ctx.textAlign='center';
    ctx.lineWidth=3; ctx.strokeStyle=P.textOut;
    ctx.strokeText(cShort(f.c), f.x, f.y+f.r+fs+1);
    ctx.fillStyle=P.text; ctx.fillText(cShort(f.c), f.x, f.y+f.r+fs+1);
    // 血条：每 20 血一格（像王者荣耀的分段），固定每格 6px 好数
    const SEG=20, PX=6, bh=6;
    const segs=Math.max(1, Math.ceil(f.maxHp/SEG));
    const bw=Math.min(120, segs*PX), bx=f.x-bw/2, by=f.y-f.r-11;
    ctx.fillStyle='#000a'; ctx.fillRect(bx,by,bw,bh);                 // 底
    ctx.fillStyle= TEAM_COL[f.team]||f.color;                         // 已有血量
    ctx.fillRect(bx,by,bw*Math.max(0,Math.min(1,f.hp/f.maxHp)),bh);
    ctx.strokeStyle='rgba(0,0,0,.9)'; ctx.lineWidth=1;               // 分格刻度
    for(let k=1;k<segs;k++){ const gx=bx+bw*(k*SEG/f.maxHp);
      ctx.beginPath(); ctx.moveTo(gx,by); ctx.lineTo(gx,by+bh); ctx.stroke(); }
    ctx.strokeStyle='rgba(255,255,255,.45)'; ctx.strokeRect(bx,by,bw,bh); // 边框
    if(f.ud){ ctx.font='bold 10px sans-serif'; ctx.textAlign='left'; ctx.fillStyle='rgba(255,200,90,.95)'; ctx.fillText(L('决一死战 ×','Last Stand ×')+f.ud, bx+bw+4, by+6); ctx.textAlign='center'; }
    // 护盾条（金色，画在血条上方）
    if(f.maxShield>0){
      const sy=by-4;
      ctx.fillStyle='#000a'; ctx.fillRect(bx,sy,bw,3);
      ctx.fillStyle='rgba(255,200,90,.95)';
      ctx.fillRect(bx,sy,bw*Math.max(0,Math.min(1,f.shield/f.maxShield)),3);
    }
  }
  // 羁绊：开局两秒在伙伴之间连一道金线
  if(battleT<2 && !ko) for(const f of fighters) if(f.bond && f.alive()) for(const id of f.bond){ const o=fighters.find(x=>x.team===f.team && x.c.id===id && !x.isSummon); if(!o || o.c.id<f.c.id) continue;
    ctx.save(); ctx.globalAlpha=Math.min(1,(2-battleT)/0.6)*0.75; ctx.strokeStyle='#ffd45e'; ctx.lineWidth=2.5; ctx.setLineDash([9,6]); ctx.lineDashOffset=-battleT*40; ctx.beginPath(); ctx.moveTo(f.x,f.y); ctx.lineTo(o.x,o.y); ctx.stroke(); ctx.restore(); }
  // 盖在球体上层的技能绘制：角色文件里的 drawOver(f,ctx,s) 钩子（例如牢笼的栅栏要压在被关的人身上）
  for(const f of fighters){ const d=f.c.def; if(d && d.drawOver && f.alive()) d.drawOver(f, ctx, f.c.skill); }
  if(HOOK.ghosts) HOOK.ghosts(ctx, 1);
  if(HOOK.paint) HOOK.paint(ctx);
  FX.over(ctx);                                                        // 出手、命中、火星
  if(ko){ ctx.restore(); if(outroT<=0) drawKo(); }
  if(recMode || introT>0) drawRecOverlay();
  if(outroT>0 && outroInfo || outroKeep) drawOutro();
  ctx.restore();
}

/* ---------- 录制模式的叠加层：飘字 + 开场标题卡 ---------- */
/* 每场之间的"某某获胜"卡：画在画布上，所以录屏和 P 键截图都带得上 */
// 结算卡的浓淡：进场 / 退场各淡一下，避免硬切
function outroAlpha(){ const o=outroInfo||outroKeep; if(!o || (outroT<=0 && !outroKeep)) return 0;
  return Math.min(1, ((o.dur||1.15)-outroT)/0.18) * (outroKeep ? 1 : Math.min(1, outroT/0.25)); }
function drawOutro(){
  const o=outroInfo||outroKeep, P=pal(), a=outroAlpha();

  ctx.save();
  const cy=H/2;
  ctx.globalAlpha = a*0.8;                      // 只垫住文字那一条，免得字和球叠在一起
  ctx.fillStyle = P.bg; ctx.fillRect(0, cy-46, W, 89);
  const col = (o.draw || o.rematch || (o.single && !o.side)) ? '#c9d1e0'
            : ((ROSTER.find(h=>h.id===o.w)||{}).color || (o.side==='L'?'#5b8cff':'#ff5d6c'));

  // 一条横向色带，让胜者的颜色本身成为信息
  ctx.globalAlpha = a*0.9;
  ctx.fillStyle = col;
  ctx.fillRect(0, cy-46, W, 3);
  ctx.fillRect(0, cy+40, W, 3);

  ctx.globalAlpha = a;
  ctx.textAlign='center'; ctx.textBaseline='middle';

  // 文字太长就缩小字号，直到放得下
  const fit=(txt, px, weight)=>{ let f=px; do{ ctx.font=weight+' '+f+'px "PingFang SC",-apple-system,sans-serif'; f-=2; }
    while(ctx.measureText(txt).width>W-28 && f>=12); };
  if(o.champ){
    ctx.fillStyle=col; fit(nm(o.champ), 34, 800);
    ctx.fillText(nm(o.champ), W/2, cy-12);
    ctx.fillStyle=P.text; ctx.globalAlpha=a*0.9;
    ctx.font='700 20px "PingFang SC",-apple-system,sans-serif';
    ctx.fillText(L('夺冠','CHAMPION'), W/2, cy+19);
  } else if(o.single){
    if(o.side){
      ctx.fillStyle=col; fit(o.label, 34, 800);
      ctx.fillText(o.label, W/2, cy-12);
      ctx.fillStyle=P.text; ctx.globalAlpha=a*0.85;
      ctx.font='700 18px "PingFang SC",-apple-system,sans-serif';
      ctx.fillText(L((o.side==='L'?'左方':'右方')+' 获胜', (o.side==='L'?'Left':'Right')+' wins'), W/2, cy+18);
    } else {
      ctx.fillStyle=P.text; fit(o.text, 26, 700);
      ctx.fillText(o.text, W/2, cy-3);
    }
  } else if(o.rematch){
    ctx.fillStyle=P.text;
    ctx.font='700 27px "PingFang SC",-apple-system,sans-serif';
    ctx.fillText(L('平局 · 加赛','Draw · Rematch'), W/2, cy-3);
  } else if(o.draw){
    ctx.fillStyle=P.text;
    ctx.font='700 24px "PingFang SC",-apple-system,sans-serif';
    ctx.fillText(o.how==='hp' ? L('再次平局 · 血量占优晋级','Draw again · advances on HP')
                              : L('再次平局 · 随机晋级','Draw again · random advance'), W/2, cy-8);
    ctx.fillStyle=col; ctx.globalAlpha=a*0.8;
    ctx.font='600 17px "PingFang SC",-apple-system,sans-serif';
    ctx.fillText(nm(o.w), W/2, cy+20);
  } else {
    ctx.fillStyle=col;
    ctx.font='800 34px "PingFang SC",-apple-system,sans-serif';
    ctx.fillText(nm(o.w), W/2, cy-12);
    ctx.fillStyle=P.text; ctx.globalAlpha=a*0.85;
    ctx.font='700 18px "PingFang SC",-apple-system,sans-serif';
    ctx.fillText(L('获胜 · 晋级','WINS · advances'), W/2, cy+18);
    // 被淘汰的人压小压暗放在下面，一眼看出谁出局
    ctx.globalAlpha=a*0.42;
    ctx.font='400 13px "PingFang SC",-apple-system,sans-serif';
    ctx.fillText(nm(o.loser)+L(' 淘汰',' eliminated'), W/2, cy+62);
  }
  ctx.restore();
}

function drawRecOverlay(){
  // 飘伤害数字
  for(const fl of floaters){
    const a=Math.min(1, fl.t/0.85);
    ctx.font='bold 15px sans-serif'; ctx.textAlign='center';
    ctx.lineWidth=3; ctx.strokeStyle=`rgba(6,8,12,${a*.9})`;
    ctx.strokeText('-'+Math.round(fl.v), fl.x, fl.y);
    ctx.fillStyle=`rgba(255,225,120,${a})`;
    ctx.fillText('-'+Math.round(fl.v), fl.x, fl.y);
  }
  // 开场标题卡：左方 VS 右方
  if(introT>0 && introInfo){
    const p=Math.min(1, introT/0.4);                    // 最后0.4秒淡出
    ctx.fillStyle=`rgba(6,8,12,${(introInfo.cards?0.9:0.82)*p})`; fillAll();
    if(introInfo.cards){ drawIntroCards(p); return; }
    ctx.textAlign='center';
    ctx.fillStyle=`rgba(255,255,255,${p})`;
    ctx.font='bold 22px sans-serif';
    ctx.fillText(introInfo.title||'', W/2, H*0.28);
    ctx.font='bold 26px sans-serif';
    ctx.fillStyle=`rgba(120,180,255,${p})`; ctx.fillText(introInfo.L, W/2, H*0.44);
    ctx.fillStyle=`rgba(255,255,255,${p*0.75})`; ctx.font='bold 20px sans-serif';
    ctx.fillText('VS', W/2, H*0.52);
    ctx.fillStyle=`rgba(255,120,130,${p})`; ctx.font='bold 26px sans-serif';
    ctx.fillText(introInfo.R, W/2, H*0.60);
    if(introInfo.sub){ ctx.fillStyle=`rgba(180,190,205,${p})`; ctx.font='13px sans-serif';
      ctx.fillText(introInfo.sub, W/2, H*0.70); }
  }
}

/* =====================================================================
   7) 结算 & 控制
   ===================================================================== */
// 在画布上放一张结算卡（画在画布上所以录得进视频），放完调 next
function showOutro(info, dur, next){
  ko=null; outroInfo=Object.assign({dur:dur}, info); outroT=dur; outroNext=next; outroKeep=tour ? null : outroInfo;
  if(!turbo){ lastT=performance.now(); cancelAnimationFrame(animId); animId=requestAnimationFrame(loop); }
}
function showResult(winner){
  ONLINE.done(winner);
  if(tour){ tourAdvance(lastWinSide); return; }   // 锦标赛：无缝进下一场
  if(rec || turbo){
    // 正在录像：结算页是网页元素、录不进去，所以先在画布上放一张「谁赢了」的卡，录完这张再收尾
    if(ffa){ showOutro(ffa.draw || ffa.team ? {single:true, side:null, text:winner+(ffa.draw?'':L(' 获胜',' wins'))} : {champ:ffa.rank[0].id, w:ffa.rank[0].id}, 1.8, ()=>{ recStop(300); turboStop(0.3); showResultDom(winner); }); return; }
    const ids = lastWinSide ? teams[lastWinSide] : [];
    showOutro({ single:true, side:lastWinSide, text:winner,
                label: lastWinSide ? teamLabel(lastWinSide) : null,
                w: (lastWinSide && new Set(ids).size===1) ? ids[0] : null },
              1.8, ()=>{ recStop(300); turboStop(0.3); showResultDom(winner); });
    return;
  }
  showResultDom(winner);
}
function showResultDom(winner){
  hideBracket();                                  // 普通对局：别把上一次的对阵树留在结算页
  $('#battle').style.display='none';
  $('#result').style.display='flex';
  $('#winnerText').textContent = winner+(ffa && ffa.draw ? '' : L(' 获胜',' wins'));
  $('#rematch').style.display = ONLINE.drv ? 'none' : '';
  { const b=$('#sharematch'); if(b) b.style.display = window.SHARE && !tour && !ONLINE.drv ? '' : 'none'; }
  const same=window.SHARE ? SHARE.check() : null, shared=$('#sharedNote');       // 从链接重放的：说明和分享的那一局对不对得上
  if(shared){ shared.style.display=same===null?'none':''; shared.textContent=same===null ? '' : same ? L('和分享的那一局结果一致','Same result as the shared match') : L('和分享的那一局结果不一样（浏览器不同）','Different result from the shared match (different browser)'); }
  if(ffa){ const box=$('#statLine'); box.innerHTML='';                       // 大乱斗：列名次，不算进胜率（人数不同，胜率没法和 1v1 放一起比）
    ffa.rank.forEach((r,k)=>{ const d=document.createElement('div'); d.style.cssText='display:flex;gap:10px;justify-content:center;align-items:center;margin:3px 0';
      const me=ONLINE.drv && r.idx.includes(ONLINE.drv.num-1); const dot=document.createElement('span'); dot.style.cssText='flex:0 0 10px;height:10px;border-radius:50%;background:'+TEAM_COL[r.team];
      const t=document.createElement('span'); if(me||r.place===1) t.style.cssText='font-weight:700;color:var(--text)';
      const who=i=>nm(ffa.ids[i])+(ONLINE.drv ? (ONLINE.drv.num===i+1 ? L('（你）',' (you)') : i>=ONLINE.drv.men() ? L('（人机）',' (bot)') : L('（'+ONLINE.drv.no(i+1)+'号）',' (player '+ONLINE.drv.no(i+1)+')')) : '');
      t.textContent=placeText(r)+(ffa.team ? teamNm(r.team)+L('：',': ') : '')+r.idx.map(who).join(L('、',', '))+(r.t===undefined ? '' : L('　撑了 '+r.t.toFixed(1)+' 秒','  lasted '+r.t.toFixed(1)+'s'));
      d.appendChild(dot); d.appendChild(t); box.appendChild(d); });
    return; }
  const idsShown=[...new Set([...teams.L,...teams.R])];
  $('#statLine').innerHTML = idsShown.map(id=>{
    const wr=winRate(id);
    return L(nm(id)+'：'+stat(id).games+'场 / 胜率 '+(wr!==null?(wr*100).toFixed(0)+'%':'-'),
             nm(id)+': '+stat(id).games+' games / '+(wr!==null?(wr*100).toFixed(0)+'%':'-')+' WR');
  }).join('　·　');
}
$('#pause').onclick=()=>{ paused=!paused; $('#pause').textContent=paused?L('继续','Resume'):L('暂停','Pause'); recSync(); };
function setSpeed(m){ if(ONLINE.lock) m=1; speedMul=m; $('#speed').textContent=L('倍速 ×','Speed ×')+m; }
$('#speed').onclick=()=>setSpeed(speedMul===1?2:speedMul===2?4:speedMul===4?8:1);
$('#back').onclick=()=>backToSelect();
$('#rematch').onclick=()=> startMatch();
$('#rechoose').onclick=()=>backToSelect();
// 导出对阵树：离屏 2 倍重画，直接得到一张能发的高清图，不用手动截屏
$('#dlbracket').onclick=()=>{
  const off=document.createElement('canvas');
  drawBracket(off, 2);
  const a=document.createElement('a');
  a.download='bracket-'+Date.now()+'.png';
  a.href=off.toDataURL('image/png');
  a.click();
};
function backToSelect(){
  endTok++; ko=null; if(turbo) turbo.freezeFn=null;
  ONLINE.quit();                           // 联机对局中途退出：告诉对方，并把随机数换回平常的
  recStop(0); turboStop(0);                // 中途退出：已录的部分照样存盘
  running=false; cancelAnimationFrame(animId); keyState={}; players={1:null,2:null};
  tour=null; ffa=null; introT=0; tailLeft=0; outroT=0; outroInfo=null; outroNext=null; outroKeep=null;
  floaters=[]; hideBracket(); hudHidden=false; $('#hud').style.display='flex';
  $('#battle').style.display='none'; $('#result').style.display='none';
  $('#select').style.display='flex';
  renderList('L'); renderList('R'); refreshRaw();   // 刷新胜率显示
}
const MOVE_KEYS=['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'];
document.addEventListener('keydown',e=>{
  if($('#battle').style.display!=='flex') return;
  const k=e.key.toLowerCase();
  if(MOVE_KEYS.includes(k)){ keyState[k]=true; if(k.startsWith('arrow'))e.preventDefault(); return; }
  if(ONLINE.lock && (k==='j' || k==='/')){ e.preventDefault(); ONLINE.castLocal=true; return; }   // 联机操控：先记下，跟着操作一起发给对方
  if(k==='j'){ if(players[1]) players[1].castQueued=true; return; }        // P1 放技能
  if(k==='/'){ e.preventDefault(); if(players[2]) players[2].castQueued=true; return; } // P2 放技能
  if(e.code==='Space'){ e.preventDefault(); $('#pause').click(); }
  else if(e.key==='1') setSpeed(1);
  else if(e.key==='2') setSpeed(2);
  else if(e.key==='4') setSpeed(4);
  else if(e.key==='8') setSpeed(8);
  else if(k==='r'){ recMode=!recMode; hudHidden=recMode;
                    $('#recmode').checked=recMode; $('#hud').style.display=hudHidden?'none':'flex'; }
  else if(k==='p'){ e.preventDefault(); saveShot(2); }   // P = 存一张 2 倍高清截图
});
/* 截图：把当前这一帧按 scale 倍重新渲染一遍再导出。
   注意不是把小图放大——是真的用 2 倍分辨率重画，所以线条和文字是清晰的。 */
function saveShot(scale){
  scale = scale || 2;
  const w = cv.width, h = cv.height;
  const off = document.createElement('canvas');
  off.width = w*scale; off.height = h*scale;
  try{
    const octx = off.getContext('2d');
    octx.setTransform(scale,0,0,scale,0,0);
    ctx = octx;                           // 暂时把全局 ctx 指向离屏画布
    draw();
  } finally { ctx = screenCtx; }          // 出错也一定还原，否则屏幕会黑掉
  const a = document.createElement('a');
  a.download = 'shot-' + Date.now() + '.png';
  a.href = off.toDataURL('image/png');
  a.click();
}
document.addEventListener('keyup',e=>{ const k=e.key.toLowerCase(); if(MOVE_KEYS.includes(k)) keyState[k]=false; });

/* =====================================================================
   锦标赛：全角色单败淘汰，自动一场接一场跑完 —— 一期视频就是一个赛季
   ===================================================================== */
let tour=null;          // {round, queue, next, matchN, mode}
const TOUR_SIZE=32;     // 锦标赛参赛人数上限（角色总数超过它时随机抽这么多人）
let matchupWR=null;     // 克制矩阵：matchupWR[a][b] = a 打 b 的胜率(0~1)
let strengthRank=null;  // 综合强度排序（强→弱）

// 需要矩阵时：内置角色之间的胜率是提前打好随游戏带着的（js/winrates.js，每张地图、每一对各 20 局），直接用。
// 只有表里没有的对阵（自制角色）才现场打，每对 QUICK_REPS 局；数值改过、表对不上了，就全部现场打。
const QUICK_REPS = 10;
let matrixMap='';        // 现在这份矩阵是哪张地图的
// 数值指纹：平衡表、克制表、打法表、角色参数有任何一处变了，它就变，旧的胜率表自动作废
function statKey(){
  const own=o=>Object.keys(o).filter(k=>!k.includes('u_')).sort().map(k=>k+o[k]).join(), s=own(BALANCE_HP)+own(MATCHUP.maps)+own(AI_PICK)+own(SOLOBAL)
    +ROSTER.filter(c=>!c.custom).map(c=>JSON.stringify([c.id,c.size,c.hp,c.hpRaw,c.hpMul,c.speed,c.speedMul,c.contact,c.contactRaw,c.contactCD,c.skill,c.revive,c.ai])).sort().join();
  let h=2166136261; for(let i=0;i<s.length;i++){ h^=s.charCodeAt(i); h=Math.imul(h,16777619); } return (h>>>0).toString(36); }
const WINRATES_TEAM={};        // 2v2 到 10v10 的表：js/winrates/NvN.js 加载后自己填进来
function loadTeamRates(ts){ if(ts<2 || WINRATES_TEAM[ts] || typeof WINRATES==='undefined') return Promise.resolve();
  return new Promise(ok=>{ const s=document.createElement('script'); s.src='js/winrates/'+ts+'v'+ts+'.js'+(typeof VERSION==='undefined' ? '' : '?v='+VERSION); s.onload=s.onerror=()=>ok(); document.head.appendChild(s); }); }      // 加载不到就现场打
let _bakedKey=null;
function bakedMatrix(ts, lend){                       // lend：自制地图没有现成胜率，锦标赛排签表时拿最像的地图估一下
  const D = !ts || ts===1 ? (typeof WINRATES==='undefined' ? null : WINRATES) : WINRATES_TEAM[ts];
  const id=curMap && (lend ? balId() : curMap.id); if(!D || !curMap || !D.maps[id]) return null;
  if(_bakedKey===null) _bakedKey=statKey(); if(D.key!==_bakedKey+(ts>1?'.'+TEAMBAL.ver:'')) return null;
  const ids=D.ids, t=D.maps[id], m={}; ids.forEach(a=>{ m[a]={}; }); let p=0;
  for(let i=0;i<ids.length;i++) for(let j=i+1;j<ids.length;j++){ m[ids[i]][ids[j]]=(t.charCodeAt(p++)-65)/D.reps; m[ids[j]][ids[i]]=(t.charCodeAt(p++)-65)/D.reps; }   // 一对两个字母：各赢了几局（A=0）
  return m; }
function tourIds(){ const withCustom = typeof CUSTOM!=='undefined' && CUSTOM.tourOn(); return activeRoster().filter(c=>!c.custom || withCustom).map(c=>c.id); }
function ensureMatrix(cb){
  const ids=tourIds(), lack=()=>{ const out=[]; for(let i=0;i<ids.length;i++) for(let j=i+1;j<ids.length;j++) if(!matchupWR[ids[i]] || matchupWR[ids[i]][ids[j]]===undefined) out.push([ids[i],ids[j]]); return out; };
  if(!matchupWR || matrixMap!==curMap.id){ matchupWR=bakedMatrix(1,true)||{}; matrixMap=curMap.id; }
  const done=()=>{ const avg=a=>{ let s=0,n=0; for(const b of ids) if(b!==a){ s+=matchupWR[a][b]; n++; } return n?s/n:0; }, k={}; ids.forEach(a=>{ k[a]=avg(a); }); strengthRank=ids.slice().sort((a,b)=>k[b]-k[a]); cb(); };
  const todo=lack(); if(!todo.length){ done(); return; }
  const btn=$('#tourney'), old=btn.textContent; let p=0; btn.disabled=true;
  (function chunk(){ const t0=performance.now();
    while(p<todo.length && performance.now()-t0<30){ const [a,b]=todo[p++]; let x=0,y=0; for(let r=0;r<QUICK_REPS;r++){ const w=r%2 ? runHeadlessMatch(b,a,1) : runHeadlessMatch(a,b,1); if(w===a) x++; else if(w===b) y++; }
      (matchupWR[a]=matchupWR[a]||{})[b]=x/QUICK_REPS; (matchupWR[b]=matchupWR[b]||{})[a]=y/QUICK_REPS; }
    btn.textContent=L('分析对局中 ','Analysing ')+Math.round(p/todo.length*100)+'%';
    if(p<todo.length) setTimeout(chunk,0); else { btn.textContent=old; btn.disabled=false; done(); } })();
}
// 两两配对：按模式决定谁碰谁
function makePairs(list, mode, first){
  const pool=list.slice(), pairs=[];
  if(mode==='seed' && strengthRank){
    // 强弱分区：最强 vs 最弱，让顶尖种子尽量晚相遇（决赛才是最强对决）
    pool.sort((a,b)=>strengthRank.indexOf(a)-strengthRank.indexOf(b));
    while(pool.length>=2) pairs.push([pool.shift(), pool.pop()]);
  } else if(mode==='close' && matchupWR){
    // 势均力敌：贪心挑出胜率最接近 50% 的组合，每场都有悬念
    while(pool.length>=2){
      let bi=0,bj=1,best=1e9;
      for(let i=0;i<pool.length;i++) for(let j=i+1;j<pool.length;j++){
        const wr=(matchupWR[pool[i]]||{})[pool[j]];
        // 带逆风补偿的对阵是完克局（补完也只有两成左右），不算势均力敌：排到最后，实在没别的可配才用。
        // 不这么做的话，8 局的小样本里碰巧打成 4:4 的完克局会被当成五五开挑出来
        const d=(udMult(pool[i],pool[j])||udMult(pool[j],pool[i])) ? 1 : (wr===undefined)?0.5:Math.abs(wr-0.5);
        if(d<best){ best=d; bi=i; bj=j; }
      }
      const a=pool[bi], b=pool[bj];
      pool.splice(bj,1); pool.splice(bi,1); pairs.push([a,b]);
    }
  } else {
    for(let i=pool.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [pool[i],pool[j]]=[pool[j],pool[i]]; }
    while(pool.length>=2) pairs.push([pool.shift(), pool.shift()]);
  }
  // 第一轮任何签表都不排决一死战；势均力敌签表后面几轮也尽量不排。
  // 上面是一对一对挑的，挑到最后可能只剩完克局，所以排完再拿它和别的对阵换人，换到没有为止
  if(first || mode==='close'){
    const bad=(a,b)=>!!(udMult(a,b)||udMult(b,a));
    const gap=(a,b)=>{ const w=mode==='close' && matchupWR && (matchupWR[a]||{})[b]; return typeof w==='number' ? Math.abs(w-0.5) : 0; };
    for(let g=0; g<200; g++){
      const i=pairs.findIndex(p=>bad(p[0],p[1])); if(i<0) break;
      const [a,b]=pairs[i]; let best=null, bs=1e9;
      for(let j=0;j<pairs.length;j++){ if(j===i) continue; const [c,d]=pairs[j];
        for(const [p,q] of [[[a,c],[d,b]],[[a,d],[c,b]]]){ if(bad(p[0],p[1])||bad(q[0],q[1])) continue;
          const s=Math.max(gap(p[0],p[1]),gap(q[0],q[1])); if(s<bs){ bs=s; best=[j,p,q]; } } }
      if(best){ pairs[i]=best[1]; pairs[best[0]]=best[2]; continue; }
      if(!first || pairs.length<3) break;                                  // 人太少，换不开
      const j=(i+1+Math.floor(Math.random()*(pairs.length-1)))%pairs.length, [c,d]=pairs[j]; pairs[i]=[a,c]; pairs[j]=[d,b];      // 一步换不开：先随便换一次再试
    }
  }
  return {pairs, bye: pool.length? pool[0] : null};   // 奇数人时剩一个轮空
}
const TOUR_EVEN_KEY='ctdz_tour_even';
function tourEven(){ const b=$('#toureven'); return !!(b && b.checked); }
(function(){ const b=document.getElementById('toureven'); if(!b) return;
  try{ b.checked = localStorage.getItem(TOUR_EVEN_KEY)==='1'; }catch(e){}
  b.onchange=()=>{ try{ localStorage.setItem(TOUR_EVEN_KEY, b.checked?'1':'0'); }catch(e){} }; })();
function tourStart(mode){
  const m = mode || ($('#tourmode')? $('#tourmode').value : 'close');
  const run=()=>{
    // 参赛名额固定 TOUR_SIZE 人：角色比这多时每届随机抽，保证签表永远是满的（5 轮、没有轮空）
    let ids, r;
    for(let tries=0; tries<40; tries++){                   // 抽到的 32 人偶尔怎么配都躲不开完克局：重抽，保证第一轮没有决一死战
    ids=tourIds();                                         // 自制角色默认不参加锦标赛，勾了才进
    if(ids.length>TOUR_SIZE){
      // 默认更出名的（更早的弹）更容易入选：每个角色的权重是下一弹角色的两倍。勾了"平均抽取"就人人一样
      // 带权不放回抽样：每人算 random^(1/权重)，取最大的 TOUR_SIZE 个
      const even=tourEven(), last=Math.max(...packList());
      const key={}; for(const c of activeRoster()) key[c.id]=Math.pow(Math.random(), 1/(even||c.custom ? 1 : Math.pow(2, last-heroPack(c))));   // 自制角色按最新一弹的权重算
      ids.sort((x,y)=>key[y]-key[x]);
      ids=ids.slice(0,TOUR_SIZE);
      for(let i=ids.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [ids[i],ids[j]]=[ids[j],ids[i]]; }
    }
    r=makePairs(ids, m, true);
    if(!r.pairs.some(([a,b])=>udMult(a,b)||udMult(b,a))) break; }
    // log: 每场比赛一条 {round,a,b,w}；byes: 每轮轮空的人。结束后靠这两样重建对阵树
    tour={ round:1, mode:m, pairs:r.pairs, idx:0, next:r.bye?[r.bye]:[], matchN:0,
           log:[], byes:{}, total:ids.length };
    if(r.bye) tour.byes[1]=r.bye;
    recMode=true; $('#recmode').checked=true;
    recBegin('tournament', isTurbo=>{ if(!tour){ recStop(0); turboStop(0); return; } tourNextMatch(); if(isTurbo) turboLoop(); });
  };
  if(m==='random') run(); else ensureMatrix(run);
}
function tourNextMatch(){
  if(!tour) return;
  // 本轮打完 → 结算晋级者，开下一轮
  if(tour.idx>=tour.pairs.length){
    if(tour.next.length===1){ tourFinish(tour.next[0]); return; }
    const r=makePairs(tour.next, tour.mode);
    tour.pairs=r.pairs; tour.idx=0; tour.next=r.bye?[r.bye]:[]; tour.round++;
    if(r.bye) tour.byes[tour.round]=r.bye;
    if(!tour.pairs.length){ tourFinish(tour.next[0]); return; }
  }
  const [a,b]=tour.pairs[tour.idx++];
  tour.cur=[a,b]; tour.matchN++; tour.rematched=false;
  // 先把要显示的数据取出来：startBattle 之后 tour 可能已被 tourFinish 置空
  const roundNo=tour.round, matchNo=tour.matchN;
  const rn = (tour.pairs.length-tour.idx)*2 + tour.next.length + 2;   // 场上还剩多少人
  // 有矩阵就把预测胜率打在开场卡上——观众一眼知道这场是不是胶着
  let odds='';
  if(matchupWR && matchupWR[a] && matchupWR[a][b]!==undefined && !udMult(a,b) && !udMult(b,a)){     // 完克局不打预测胜率：8 局的样本对它不准，卡上已经写了决一死战
    const p=Math.round(matchupWR[a][b]*100);
    odds='　'+p+'% vs '+(100-p)+'%';
  }
  teams.L=[a]; teams.R=[b];
  startBattle();
  setIntro(L('第'+roundNo+'轮 · 第'+matchNo+'场','Round '+roundNo+' · Match '+matchNo),
           L('还剩 '+rn+' 人','  '+rn+' left')+odds);
}
// 平局加赛：同一对、同一场次，原地重打
function tourRematch(){
  if(!tour) return;
  const [a,b]=tour.cur, roundNo=tour.round, matchNo=tour.matchN;
  teams.L=[a]; teams.R=[b];
  startBattle();
  setIntro(L('第'+roundNo+'轮 · 第'+matchNo+'场 · 加赛','Round '+roundNo+' · Match '+matchNo+' · Rematch'),
           L('上一场平局，重打一场','Last game was a draw. Play it again'));
  introT=2.0;                               // 加赛的两个人刚介绍过，开场卡不用再停那么久
}
function tourFinish(champId){
  // 先在画布上放一张冠军卡（录得进视频），放完再回到这里出结算页
  if(tour && !tour.champShown){ tour.champShown=true;
    showOutro({ champ:champId, w:champId }, 2.4, ()=>tourFinish(champId)); return; }
  const champ=champId;
  // 先把赛程存下来再清空 tour，否则对阵树就没数据了
  lastBracket = { log:tour.log.slice(), byes:Object.assign({},tour.byes),
                  champ:champ, total:tour.total, mode:tour.mode };
  tour=null;
  recStop(300); turboStop(0.3);            // 冠军卡放完，再留一点尾帧收尾
  $('#battle').style.display='none'; $('#result').style.display='flex';
  $('#winnerText').textContent=nm(champ)+L(' 夺冠',' is the champion');
  $('#statLine').textContent=L('锦标赛结束','Tournament complete');
  showBracket();
}

/* =====================================================================
   锦标赛自动录像：不用屏幕录制，直接把画布录成一个视频文件
   —— 另开一块高清离屏画布，每帧用 draw() 重画一遍（和 saveShot 同一个做法：
      是真的按高分辨率重画，不是把 400px 的小画布拉大），
      再交给 captureStream + MediaRecorder 编码。
   —— 只录画布，所以下面那排 HUD 按钮不会进视频。
   —— 录的是"你看到的画面"：开 8 倍速，录出来就是 8 倍速。
   ===================================================================== */
/* 录像对所有对局生效（单场 1v1 / NvN / 锦标赛），由选人界面的「自动录视频」勾选框控制。
   recBegin 负责按设置起录，然后调 go(isTurbo)：isTurbo=true 时调用方要自己接着跑 turboLoop()。 */
let recKind='match';    // 存盘文件名前缀：match（单场）/ tournament（锦标赛）
function recBegin(kind, go){
  recKind=kind;
  if(!autoRec){ go(false); return; }
  // 有人在操控（操控模式 / 本地 PvP）时必须按真实时间跑，不能用极速
  if(turboRec && TURBO_OK && !controlMode && !pvpMode){
    turboStart().then(ok=>{ if(!ok) recStart(); go(ok); });   // 编码器不支持就退回实时录制
    return;
  }
  recStart(); go(false);
}
// 开一场普通对局（开始对战 / 再战）
function startMatch(seed){
  // 自动对战都用带种子的随机数：同样的阵容、地图、种子打出来是同一局，分享链接靠它（js/share.js）。有人操控的局做不到
  if(!ONLINE.sim){ if(!controlMode && !pvpMode) ONLINE.solo(typeof seed==='number' ? seed : undefined); if(window.SHARE) SHARE.mark(); }
  recBegin('match', isTurbo=>{ startBattle(); if(isTurbo) turboLoop(); });
}
const AUTOREC_KEY='ctdz_autorec';
const REC_OK = !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream);
let autoRec = REC_OK && (()=>{ try{ return localStorage.getItem(AUTOREC_KEY)==='1'; }catch(e){ return false; } })();
let rec=null;           // 正在录时：{mr, cv, ctx, chunks}

// 优先 mp4(H.264)：视频号/抖音/剪辑软件都直接认；浏览器不支持再退到 webm
function recMime(){
  const c=['video/mp4;codecs=avc1','video/mp4','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'];
  for(const m of c){ try{ if(MediaRecorder.isTypeSupported(m)) return m; }catch(e){} }
  return '';
}
/* 成片的画面：竖长的地图出标准 9:16，场地放在中间，左右各留 6%。
   视频号、抖音在长屏手机上会把竖视频放大到铺满，左右各裁掉一条；留了边，裁掉的就只有空白。方的地图平台不裁，照旧铺满。 */
const tallMap=()=>W/VH()<0.8;
function filmSize(s, l){ if(tallMap()) return [s,l]; const k=Math.min(s/Math.min(W,VH()), l/Math.max(W,VH())); return [Math.floor(W*k/2)*2, Math.floor(VH()*k/2)*2]; }      // 宽高取偶数（H.264 的硬要求）
function filmFrame(g, c){
  const tall=c.height>c.width*1.7 && tallMap(), k=tall ? Math.min(c.width*0.88/W, c.height*0.97/VH()) : 0, w=tall ? W*k : c.width, h=tall ? VH()*k : c.height, x=(c.width-w)/2, y=(c.height-h)*0.42;
  g.save(); g.setTransform(1,0,0,1,0,0); if(tall){ g.beginPath(); g.rect(x,y,w,h); g.clip(); }
  g.setTransform(w/W,0,0,h/VH(),x,y);
  try{ ctx=g; draw(); } finally { ctx=screenCtx; g.restore(); }
  if(tall){ g.setTransform(1,0,0,1,0,0); const px=Math.ceil(x)+2, py=Math.ceil(y)+2, X=Math.ceil(x), Y=Math.ceil(y), R=Math.floor(x+w), B=Math.floor(y+h);      // 四边补上场地角落那一点的颜色：开场变暗、KO 黑边时跟着一起变，看不出接缝
    for(const [a,b,e,f] of [[0,0,c.width,Y],[0,B,c.width,c.height-B],[0,Y,X,B-Y],[R,Y,c.width-R,B-Y]]) g.drawImage(c,px,py,1,1,a,b,e,f); }
}
function recStart(){
  if(rec || !REC_OK) return;
  const c=document.createElement('canvas'); [c.width,c.height]=filmSize(1080,1920);
  const opt={ videoBitsPerSecond:8e6 }, mime=recMime();
  if(mime) opt.mimeType=mime;
  let mr;
  const st=c.captureStream(60), at=window.SFX && SFX.stream();       // 背景音乐和音效：开着哪个就录进哪个
  try{ if(at){ const m2=['video/mp4;codecs=avc1.64002a,mp4a.40.2','video/webm;codecs=vp9,opus','video/webm'].find(m=>MediaRecorder.isTypeSupported(m)); st.addTrack(at); mr=new MediaRecorder(st, Object.assign({},opt,{mimeType:m2, audioBitsPerSecond:128e3})); } else mr=new MediaRecorder(st, opt); }
  catch(e){ try{ mr=new MediaRecorder(c.captureStream(60), opt); }catch(e2){ console.warn('auto-record unavailable:', e2); return; } }
  const r={ mr:mr, cv:c, ctx:c.getContext('2d'), chunks:[], kind:recKind };
  mr.ondataavailable=e=>{ if(e.data && e.data.size) r.chunks.push(e.data); };
  mr.onstop=()=>{
    mr.stream.getTracks().forEach(t=>t.stop());
    if(!r.chunks.length) return;
    const type=mr.mimeType||mime||'video/webm';
    const url=URL.createObjectURL(new Blob(r.chunks,{type:type}));
    const a=document.createElement('a');
    a.download=r.kind+'-'+Date.now()+(type.indexOf('mp4')>=0?'.mp4':'.webm');
    a.href=url; a.click();
    setTimeout(()=>URL.revokeObjectURL(url), 60000);
  };
  mr.start(1000);
  rec=r;
  const d=$('#recdot'); if(d) d.style.display='';
}
// 主循环每出一帧就调一次：把同一帧按录像分辨率再画一遍
function recFrame(){
  if(!rec) return;
  filmFrame(rec.ctx, rec.cv);
}
// 游戏暂停 / 标签页切到后台时录像也停表，否则视频里会多出一段定格
function recSync(){
  if(!rec) return;
  const hold = paused || document.hidden;
  try{
    if(hold && rec.mr.state==='recording') rec.mr.pause();
    else if(!hold && rec.mr.state==='paused') rec.mr.resume();
  }catch(e){}
}
document.addEventListener('visibilitychange', recSync);
// 收尾并存盘。tailMs：最后一帧再多留多久
function recStop(tailMs){
  if(!rec) return;
  const r=rec; rec=null;
  const d=$('#recdot'); if(d) d.style.display='none';
  setTimeout(()=>{ try{ if(r.mr.state==='paused') r.mr.resume(); if(r.mr.state!=='inactive') r.mr.stop(); }catch(e){} }, tailMs||0);
}
(()=>{
  const box=$('#autorec'); if(!box) return;
  box.checked=autoRec;
  if(!REC_OK){ box.disabled=true; box.parentNode.title='MediaRecorder / captureStream not supported in this browser'; }
  box.onchange=e=>{ autoRec=e.target.checked; try{ localStorage.setItem(AUTOREC_KEY, autoRec?'1':'0'); }catch(err){} };
})();

/* =====================================================================
   极速录制：不按真实时间跑，而是「算一帧 → 画一帧 → 编码一帧」尽快往前推，
   每帧固定代表 1/30 或 1/60 秒的游戏时间，所以出来的视频仍是正常 1 倍速、帧间隔绝对均匀。
   用 WebCodecs 的 VideoEncoder 编 H.264，再自己封成标准 MP4（零依赖，见 turboMux）。
   浏览器没有 VideoEncoder 时这个选项不可用，自动退回上面的实时录制。
   ===================================================================== */
const TURBO_KEY='ctdz_turborec';
const TURBO_OK = !!(window.VideoEncoder && window.VideoFrame);
let turboRec = TURBO_OK && (()=>{ try{ return localStorage.getItem(TURBO_KEY)==='1'; }catch(e){ return false; } })();
let turbo=null;         // 正在极速录制时：{enc, cv, ctx, fps, frames, samples, desc, freezeT, freezeFn, err}
// 慢在编码，不在比赛：算和画能跑到 100 多倍速，但显卡的视频编码器一秒只吃得下两三百帧。所以快慢只看一秒视频有多少帧、每帧多大
const TURBO_Q={ hd30:{s:1080,l:1920,fps:30,br:8e6}, sd30:{s:720,l:1280,fps:30,br:5e6}, hd60:{s:1080,l:1920,fps:60,br:8e6} }, TURBOQ_KEY='ctdz_turboq';
let turboQ=(()=>{ try{ const v=localStorage.getItem(TURBOQ_KEY); return TURBO_Q[v]?v:'hd30'; }catch(e){ return 'hd30'; } })();

async function turboStart(){
  if(turbo || !TURBO_OK) return false;
  const Q=TURBO_Q[turboQ], [w,h]=filmSize(Q.s,Q.l);
  let cfg=null;
  for(const codec of ['avc1.64002a','avc1.640032','avc1.640033','avc1.4d002a','avc1.4d0033','avc1.42002a','avc1.420033']){
    const c={ codec:codec, width:w, height:h, bitrate:Q.br, framerate:Q.fps, avc:{format:'avc'} };
    try{ const r=await VideoEncoder.isConfigSupported(c); if(r && r.supported){ cfg=c; break; } }catch(e){}
  }
  if(!cfg) return false;
  const c=document.createElement('canvas'); c.width=w; c.height=h;
  const T={ cv:c, ctx:c.getContext('2d'), fps:Q.fps, frames:0, samples:[], desc:null,
            freezeT:0, freezeFn:null, err:null, snd:[], t0:performance.now(), kind:recKind };
  try{
    T.enc=new VideoEncoder({
      output:(chunk, meta)=>{
        if(meta && meta.decoderConfig && meta.decoderConfig.description){
          const d=meta.decoderConfig.description;
          T.desc=new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset+d.byteLength) : d.slice(0));
        }
        const buf=new Uint8Array(chunk.byteLength); chunk.copyTo(buf);
        T.samples.push({ data:buf, key:chunk.type==='key', ts:chunk.timestamp });
      },
      error:(e)=>{ T.err=e; console.warn('turbo-record encoder error:', e); }
    });
    T.enc.configure(cfg);
  }catch(e){ console.warn('turbo-record unavailable:', e); return false; }
  turbo=T; if(window.PLAYER) PLAYER.mark();
  const d=$('#recdot'); if(d){ d.style.display=''; d.textContent=L('● 极速录制','● TURBO REC'); }
  return true;
}
// 把当前这一帧画到录像画布并送进编码器
function turboFrame(){
  const T=turbo; if(!T || T.err) return;
  filmFrame(T.ctx, T.cv);
  turboPush(T);
  if(T.frames%6===0){                                  // 屏幕上每 6 帧刷新一次，让你看得到进度
    draw();
    const d=$('#recdot');
    const sp=(T.frames/T.fps/((performance.now()-T.t0)/1000)).toFixed(1)+'×';          // 实际几倍速
    if(d) d.textContent = tour ? L('● 极速录制 '+sp+' 第','● TURBO REC '+sp+' match ')+tour.matchN+'/'+(tour.total-1)+L('场','')
                               : L('● 极速录制 ','● TURBO REC ')+sp;
  }
}
function turboPush(T){
  const us=1e6/T.fps;
  const vf=new VideoFrame(T.cv, { timestamp:Math.round(T.frames*us), duration:Math.round(us) });
  try{ T.enc.encode(vf, { keyFrame: T.frames%(T.fps*2)===0 }); } finally { vf.close(); }   // 每 2 秒一个关键帧，方便拖进度条
  T.frames++;
}
// 让出主线程一下（界面能刷新、按钮能点）。用 MessageChannel 而不是 setTimeout：标签页在后台时不会被限速
const turboYield=(()=>{ let ch=null, q=[];
  return ()=>new Promise(r=>{ if(!ch){ ch=new MessageChannel(); ch.port1.onmessage=()=>{ const f=q.shift(); if(f) f(); }; }
    q.push(r); ch.port2.postMessage(0); }); })();
// 极速主循环：和 loop() 走同样的三个阶段（对战 / 定格 / 结算卡），只是时间由帧数决定
async function turboLoop(){
  const T=turbo; if(!T) return;
  // 比赛永远按 1/60 秒一步算（换帧率不影响结果），30 帧的视频就是每两步画一帧
  const dt=1/60, sub=Math.round(60/T.fps); let n=0;
  const step=()=>{                                     // 往前走一步；没有事可做了返回 false
    if(outroT>0){ outroT-=dt; tailStep(dt); if(outroT<=0) return ()=>{ const go=outroNext; outroNext=null; outroInfo=null; if(go) go(); }; }
    else if(T.freezeT>0){ T.freezeT-=dt; tailStep(dt); if(T.freezeT<=0) return ()=>{ const fn=T.freezeFn; T.freezeFn=null; if(fn) fn(); }; }
    else if(running) update(dt);
    else return false;                                 // 冠军已产生，或被中途打断
    return true; };
  while(turbo===T && !T.err){
    if(paused){ await new Promise(r=>setTimeout(r,100)); continue; }
    let r=true; for(let s=0;s<sub && r===true;s++) r=step();
    if(r===false) break;
    turboFrame(); if(typeof r==='function') r();       // 换场面要等这一帧画完
    // 编码器跟不上时等它一下，否则待编码的帧会在内存里越堆越多
    while(turbo===T && !T.err && T.enc.encodeQueueSize>6) await turboYield();
    if(++n%3===0) await turboYield();
  }
  if(turbo===T && T.err){                              // 编码器中途出错：停止录制，比赛改回实时继续跑
    turboStop(0);
    if(tour || running || outroT>0){ lastT=performance.now(); cancelAnimationFrame(animId); animId=requestAnimationFrame(loop); }
  }
}
// 收尾：补尾帧 → 等编码器吐完 → 封装 MP4 → 下载
function turboStop(tailSec){
  const T=turbo; if(!T) return;
  turbo=null;
  const d=$('#recdot');
  if(T.freezeFn){ const fn=T.freezeFn; T.freezeFn=null; setTimeout(fn,0); }   // 被打断时别把结算流程吞掉
  if(T.err || !T.frames){ if(d){ d.style.display='none'; d.textContent='● REC'; } try{ T.enc.close(); }catch(e){} return; }
  try{ for(let i=0;i<Math.round((tailSec||0)*T.fps);i++) turboPush(T); }catch(e){}
  if(d) d.textContent=L('● 正在保存视频…','● Saving video…');
  T.enc.flush().then(()=>window.SFX ? SFX.encode(T.snd, T.frames/T.fps) : null).then(au=>{
    try{ T.enc.close(); }catch(e){}
    const blob=turboMux(T, au);
    if(blob){
      const url=URL.createObjectURL(blob), a=document.createElement('a');
      a.download=T.kind+'-'+Date.now()+'.mp4'; a.href=url; a.click();
      setTimeout(()=>URL.revokeObjectURL(url), 60000);
    }
  }).catch(e=>console.warn('turbo-record save failed:', e))
    .then(()=>{ if(d && !rec && !turbo){ d.style.display='none'; d.textContent='● REC'; } });
}
/* 最小 MP4 封装器：H.264 视频轨 + 可选的 AAC 音轨（au={samples,desc,rate}），moov 在前（faststart），画面和声音每秒交错一块。
   只写播放必需的 box：ftyp / moov(mvhd, trak(tkhd, mdia(mdhd, hdlr, minf(vmhd, dinf, stbl)))) / mdat */
function turboMux(T, au){
  const S=T.samples, n=S.length;
  if(!n || !T.desc) return null;
  const u32=v=>new Uint8Array([(v>>>24)&255,(v>>>16)&255,(v>>>8)&255,v&255]);
  const u16=v=>new Uint8Array([(v>>>8)&255,v&255]);
  const zeros=k=>new Uint8Array(k);
  const str=t=>new Uint8Array([...t].map(ch=>ch.charCodeAt(0)));
  const cat=arr=>{ let len=0; for(const a of arr) len+=a.length; const o=new Uint8Array(len); let p=0;
    for(const a of arr){ o.set(a,p); p+=a.length; } return o; };
  const box=(type, ...parts)=>{ const body=cat(parts); return cat([u32(body.length+8), str(type), body]); };
  const full=(type, ver, flags, ...parts)=>box(type, new Uint8Array([ver,(flags>>16)&255,(flags>>8)&255,flags&255]), ...parts);
  const TS=T.fps*100, DELTA=100, dur=n*DELTA;          // 时间刻度：每帧 100 个单位
  const w=T.cv.width, h=T.cv.height;
  const matrix=cat([u32(0x10000),u32(0),u32(0), u32(0),u32(0x10000),u32(0), u32(0),u32(0),u32(0x40000000)]);
  // 编码器若做了帧重排（B 帧），解码顺序和显示顺序不同，需要 ctts；没有重排就不写
  const us=1e6/T.fps; let reorder=false, minOff=0;
  const offs=S.map((s,i)=>{ const o=Math.round(s.ts/us)-i; if(o!==0) reorder=true; if(o<minOff) minOff=o; return o; });
  if(au && !(au.samples.length && au.desc)) au=null;
  const secs=Math.ceil(n/T.fps), cut=(len,per)=>{ const o=[]; let p=0; for(let s=1;s<=secs;s++){ const e=s===secs?len:Math.min(len,Math.round(s*per)); o.push(e-p); p=e; } return o; };      // 每一秒放几个样本
  const vn=cut(n,T.fps), an=au ? cut(au.samples.length, au.rate/1024) : [];
  const runs=ns=>{ const o=[]; ns.filter(c=>c>0).forEach((c,i)=>{ if(!o.length || o[o.length-1][1]!==c) o.push([i+1,c]); }); return o; };
  const stsc=ns=>{ const r=runs(ns); return full('stsc',0,0, u32(r.length), ...r.map(x=>cat([u32(x[0]),u32(x[1]),u32(1)]))); };
  const order=[], vo=[], ao=[]; { let p=0, i=0, j=0; for(let s=0;s<secs;s++){ if(vn[s]){ vo.push(p); for(let k=0;k<vn[s];k++){ order.push(S[i].data); p+=S[i++].data.length; } } if(an[s]){ ao.push(p); for(let k=0;k<an[s];k++){ order.push(au.samples[j]); p+=au.samples[j++].length; } } } }
  const stco=(os,base)=>full('stco',0,0, u32(os.length), cat(os.map(o=>u32(base+o))));
  const stbl=[
    full('stsd',0,0, u32(1),
      box('avc1', zeros(6), u16(1), zeros(16), u16(w), u16(h), u32(0x00480000), u32(0x00480000), zeros(4), u16(1),
          zeros(32), u16(0x0018), u16(0xFFFF), box('avcC', T.desc))),
    full('stts',0,0, u32(1), u32(n), u32(DELTA)),
    full('stss',0,0, ...(()=>{ const ks=[]; S.forEach((s,i)=>{ if(s.key) ks.push(u32(i+1)); }); return [u32(ks.length), ...ks]; })()),
    stsc(vn),
    full('stsz',0,0, u32(0), u32(n), cat(S.map(s=>u32(s.data.length)))),
  ];
  if(reorder) stbl.push(full('ctts',0,0, u32(n), cat(offs.map(o=>cat([u32(1), u32((o-minOff)*DELTA)])))));
  const ftyp=box('ftyp', str('isom'), u32(0x200), str('isom'), str('iso2'), str('avc1'), str('mp41'));
  const build=(chunkOffset)=>box('moov',
    full('mvhd',0,0, u32(0),u32(0), u32(TS), u32(dur), u32(0x10000), u16(0x0100), zeros(10), matrix, zeros(24), u32(au?3:2)),
    box('trak',
      full('tkhd',0,7, u32(0),u32(0), u32(1), u32(0), u32(dur), zeros(8), u16(0),u16(0),u16(0),u16(0), matrix, u32(w<<16), u32(h<<16)),
      box('mdia',
        full('mdhd',0,0, u32(0),u32(0), u32(TS), u32(dur), u16(0x55c4), u16(0)),
        full('hdlr',0,0, u32(0), str('vide'), zeros(12), str('VideoHandler'), zeros(1)),
        box('minf',
          full('vmhd',0,1, zeros(8)),
          box('dinf', full('dref',0,0, u32(1), full('url ',0,1))),
          box('stbl', ...stbl, stco(vo,chunkOffset))))),
    au ? audioTrak(chunkOffset) : zeros(0));
  const audioTrak=base=>{ const m=au.samples.length, ad=m*1024, D=au.desc, tag=(t,...b)=>{ const x=cat(b); return cat([new Uint8Array([t,x.length]),x]); };
    const esds=full('esds',0,0, tag(3, u16(2), zeros(1), tag(4, new Uint8Array([0x40,0x15,0,0,0]), u32(128000), u32(128000), tag(5, D)), tag(6, new Uint8Array([2]))));
    return box('trak', full('tkhd',0,7, u32(0),u32(0), u32(2), u32(0), u32(Math.min(dur,Math.round(ad/au.rate*TS))), zeros(8), u16(0),u16(0),u16(0x0100),u16(0), matrix, u32(0), u32(0)),
      box('mdia', full('mdhd',0,0, u32(0),u32(0), u32(au.rate), u32(ad), u16(0x55c4), u16(0)), full('hdlr',0,0, u32(0), str('soun'), zeros(12), str('SoundHandler'), zeros(1)),
        box('minf', full('smhd',0,0, zeros(4)), box('dinf', full('dref',0,0, u32(1), full('url ',0,1))),
          box('stbl', full('stsd',0,0, u32(1), box('mp4a', zeros(6), u16(1), zeros(8), u16(2), u16(16), zeros(4), u16(au.rate), u16(0), esds)), full('stts',0,0, u32(1), u32(m), u32(1024)),
            stsc(an), full('stsz',0,0, u32(0), u32(m), cat(au.samples.map(s=>u32(s.length)))), stco(ao,base))))); };
  let total=0; for(const s of order) total+=s.length;
  if(total+8 > 0xFFFFFFF0) return null;                // 超过 4GB 的情况不处理（8Mbps 下要录一个多小时）
  const moov=build(ftyp.length + build(0).length + 8); // moov 长度与偏移值无关，先量长度再填真实偏移
  return new Blob([ftyp, moov, u32(total+8), str('mdat'), ...order], {type:'video/mp4'});
}
(()=>{
  const box=$('#turborec'); if(!box) return;
  const q=$('#turboq'); if(q){ q.value=turboQ; q.disabled=!TURBO_OK; q.onchange=()=>{ turboQ=q.value; try{ localStorage.setItem(TURBOQ_KEY, turboQ); }catch(e){} }; }
  box.checked=turboRec;
  if(!TURBO_OK){ box.disabled=true; box.parentNode.title='VideoEncoder (WebCodecs) not supported in this browser'; }
  box.onchange=e=>{ turboRec=e.target.checked; try{ localStorage.setItem(TURBO_KEY, turboRec?'1':'0'); }catch(err){}
    // 极速录制是自动录制的一种方式：勾它就顺手把自动录制也打开
    const a=$('#autorec'); if(turboRec && a && !a.checked && !a.disabled){ a.checked=true; a.onchange({target:a}); } };
})();

/* =====================================================================
   对阵树：锦标赛结束后画一张完整赛程总览
   —— 停在结算页不会自己消失，也可以直接下载 PNG
   ===================================================================== */
let lastBracket=null;

function hideBracket(){
  const box=$('#bracketBox'), btn=$('#dlbracket');
  if(box) box.style.display='none';
  if(btn) btn.style.display='none';
}
function showBracket(){
  const box=$('#bracketBox'), btn=$('#dlbracket');
  if(!box || !lastBracket) return;
  drawBracket($('#bracket'), 1);
  box.style.display='block';
  if(btn){ btn.style.display='inline-block'; }
}

// scale=2 时按两倍分辨率重画（不是把小图放大），用于导出高清 PNG
function drawBracket(canvas, scale){
  const B=lastBracket; if(!B) return;
  scale = scale || 1;

  // 按轮次分组
  const rounds=[];
  B.log.forEach(m=>{ (rounds[m.round-1] = rounds[m.round-1] || []).push(m); });
  const nR = rounds.length;
  if(!nR) return;

  const P = pal();
  // HEAD 要留够：标题(y=30) + 副标题(y=52) + 轮次标题(y=HEAD-16) 三条基线不能撞
  // FOOT 要留够：最长那一列底下可能还有一行"轮空晋级"
  const COL_W=196, GAP_X=26, BOX_H=54, GAP_Y=12, PAD=26, HEAD=92, FOOT=36;
  const maxRows = Math.max.apply(null, rounds.map(r=>r.length));
  const W_ = PAD*2 + nR*COL_W + (nR-1)*GAP_X;
  const H_ = HEAD + maxRows*(BOX_H+GAP_Y) - GAP_Y + FOOT + PAD;

  canvas.width = W_*scale; canvas.height = H_*scale;
  canvas.style.width = W_+'px'; canvas.style.height = H_+'px';
  const c = canvas.getContext('2d');
  c.setTransform(scale,0,0,scale,0,0);

  c.fillStyle = P.bg; c.fillRect(0,0,W_,H_);

  // 标题
  c.fillStyle = P.text; c.textBaseline='middle'; c.textAlign='left';
  c.font = '700 21px "PingFang SC","Hiragino Sans GB",sans-serif';
  c.fillText(L('锦标赛赛程','Tournament Bracket'), PAD, 30);
  c.fillStyle = P.edge;
  c.font = '13px -apple-system,"PingFang SC",sans-serif';
  const modeName = B.mode==='close' ? L('势均力敌配对','Closest-matchup seeding')
                 : B.mode==='seed'  ? L('强弱分区','Seeded') : L('纯随机','Random');
  c.fillText(B.total+L(' 人单败淘汰 · ',' heroes, single elimination · ')+modeName, PAD, 52);

  const colX = i => PAD + i*(COL_W+GAP_X);

  for(let i=0;i<nR;i++){
    const x = colX(i), ms = rounds[i];

    // 轮次表头
    c.fillStyle = P.edge; c.textAlign='left';
    c.font = '600 12px -apple-system,"PingFang SC",sans-serif';
    const isFinal = (i===nR-1);
    c.fillText(isFinal ? L('决赛','Final') : L('第'+(i+1)+'轮','Round '+(i+1)), x+2, HEAD-16);

    for(let j=0;j<ms.length;j++){
      const m = ms[j], y = HEAD + j*(BOX_H+GAP_Y);
      const cA = (ROSTER.find(h=>h.id===m.a)||{}).color || '#888';
      const cB = (ROSTER.find(h=>h.id===m.b)||{}).color || '#888';

      // 外框
      c.fillStyle = P.obs; c.strokeStyle = P.obsEdge; c.lineWidth = 1;
      roundRectPath(c, x, y, COL_W, BOX_H, 7); c.fill(); c.stroke();

      // 两行：胜者亮色 + 左侧色条，败者压暗并划掉
      [[m.a,cA,0],[m.b,cB,1]].forEach(row=>{
        const id=row[0], col=row[1], k=row[2];
        const ry = y + 14 + k*26, win = (id===m.w);

        c.fillStyle = col;
        c.globalAlpha = win ? 1 : 0.35;
        c.fillRect(x+8, ry-7, 4, 14);

        c.fillStyle = P.text;
        c.globalAlpha = win ? 1 : 0.34;
        c.font = (win?'700 ':'400 ')+'13px "PingFang SC",-apple-system,sans-serif';
        c.textAlign='left';
        const label = nm(id);
        c.fillText(label, x+18, ry);

        if(!win){   // 败者划一道删除线
          const w = c.measureText(label).width;
          c.strokeStyle = P.text; c.lineWidth = 1;
          c.beginPath(); c.moveTo(x+18, ry); c.lineTo(x+18+w, ry); c.stroke();
        }
        c.globalAlpha = 1;

        if(win){ const X=x+COL_W-19, Y=ry; c.fillStyle='#7de08a'; c.beginPath(); c.moveTo(X,Y-5); c.lineTo(X+9,Y); c.lineTo(X,Y+5); c.closePath(); c.fill(); }      // 画出来的三角：打字符的话手机会显示成 emoji
      });
    }

    // 该轮轮空的人
    const bye = B.byes[i+1];
    if(bye){
      const y = HEAD + ms.length*(BOX_H+GAP_Y);
      c.fillStyle = P.edge; c.font='italic 12px "PingFang SC",sans-serif';
      c.textAlign='left';
      c.fillText(nm(bye)+L('（轮空晋级）',' (bye)'), x+8, y+14);
    }
  }

  // 冠军：放右下角。左下角是最长那一列的"轮空"行，会撞；右下角决赛列下方是空的
  const champTxt = nm(B.champ);
  const champSub = L('夺冠','CHAMPION');
  const GOLD = '#ffd34d';
  c.font = '800 25px "PingFang SC",-apple-system,sans-serif';
  const tw = c.measureText(champTxt).width;
  c.font = '700 12px -apple-system,sans-serif';
  const sw = c.measureText(champSub).width;

  const bw = Math.max(tw + 74, sw + 74, 178), bh = 74;
  const bx = W_ - PAD - bw, by = H_ - PAD - bh;

  c.save();
  c.fillStyle = P.obs; c.strokeStyle = GOLD; c.lineWidth = 2;
  roundRectPath(c, bx, by, bw, bh, 10); c.fill(); c.stroke();

  c.textBaseline='middle'; c.textAlign='left';
  c.font = '26px -apple-system,sans-serif';
  { // 冠军标记：一颗金色五角星（纯矢量，不用 emoji）
    const sx=bx+30, sy=by+bh/2, R1=13, R2=5.4; c.beginPath();
    for(let i=0;i<10;i++){ const ang=-Math.PI/2+i*Math.PI/5, rr=i%2?R2:R1;
      i? c.lineTo(sx+Math.cos(ang)*rr, sy+Math.sin(ang)*rr) : c.moveTo(sx+Math.cos(ang)*rr, sy+Math.sin(ang)*rr); }
    c.closePath(); c.fillStyle=GOLD; c.fill(); }

  const champCol = (ROSTER.find(h=>h.id===B.champ)||{}).color || GOLD;
  c.fillStyle = champCol;
  c.font = '800 25px "PingFang SC",-apple-system,sans-serif';
  c.fillText(champTxt, bx+56, by+30);

  c.fillStyle = GOLD;
  c.font = '700 12px -apple-system,sans-serif';
  c.fillText(champSub, bx+56, by+53);
  c.restore();
}

function roundRectPath(c,x,y,w,h,r){
  if(c.roundRect){ c.beginPath(); c.roundRect(x,y,w,h,r); return; }
  c.beginPath();
  c.moveTo(x+r,y); c.lineTo(x+w-r,y); c.quadraticCurveTo(x+w,y,x+w,y+r);
  c.lineTo(x+w,y+h-r); c.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
  c.lineTo(x+r,y+h); c.quadraticCurveTo(x,y+h,x,y+h-r);
  c.lineTo(x,y+r); c.quadraticCurveTo(x,y,x+r,y);
  c.closePath();
}
// 每场结束后由 showResult 调用，隔一会自动开下一场
function tourAdvance(winnerSide){
  if(!tour) return false;
  /* 平局规则：
       第一次平局 → 同一对原地加赛一场（只有这一次重赛机会）
       加赛还是平局 → 比倒下前一帧的血量比例，高的晋级；连这个都一样才随机 */
  let w, how=null;
  if(winnerSide){ w = winnerSide==='L'? tour.cur[0] : tour.cur[1]; }
  else if(!tour.rematched){
    tour.rematched=true;
    outroInfo = { rematch:true, draw:true };
    outroT = 1.15;
    outroNext = tourRematch;
    lastT = performance.now(); cancelAnimationFrame(animId); animId = requestAnimationFrame(loop);
    return true;
  } else {
    const d = preFrac ? preFrac.L-preFrac.R : 0;
    if(Math.abs(d)>1e-9){ w = d>0 ? tour.cur[0] : tour.cur[1]; how='hp'; }
    else { w = Math.random()<0.5 ? tour.cur[0] : tour.cur[1]; how='luck'; }
  }
  tour.next.push(w);
  tour.log.push({ round:tour.round, a:tour.cur[0], b:tour.cur[1], w:w, draw:!winnerSide, rematch:!!tour.rematched, how:how });
  // 结算卡：让人看清这场谁赢了，再进下一场。时长随倍速缩短（见 loop）
  const loser = (w===tour.cur[0]) ? tour.cur[1] : tour.cur[0];
  outroInfo = { w:w, loser:loser, draw:!winnerSide, how:how,
                side:(w===tour.cur[0])?'L':'R',
                left:tour.next.length + (tour.pairs.length-tour.idx)*2 };
  outroT = 1.15;
  outroNext = tourNextMatch;
  // 必须在这里重新起主循环。checkEnd 里 running 已置 false，而 showResult 是被
  // setTimeout 延后调用的 —— 等它执行到这里时，loop 早就因为 running=false 退出了，
  // 没人再排帧，outroT 永远不会递减，锦标赛直接卡死。
  // cancelAnimationFrame 是防御：万一还有残留的帧在排队，避免叠成双倍速。
  lastT = performance.now();
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
  return true;
}

/* ---------- 角色包勾选 UI ---------- */
function renderPacks(){
  for(const F of [listFilter.L,listFilter.R]) if(F.pack && packsOff.includes(F.pack)) F.pack=0;
  renderFilters();
  const box=$('#packs'); if(!box) return;
  const CN=['零','一','二','三','四','五','六','七','八','九','十'];
  box.innerHTML='';
  const packs=packList();
  box.parentNode.style.display = packs.length>1 ? '' : 'none';    // 只有一个包时这一行没意义，不显示
  packs.forEach(n=>{
    const lab=document.createElement('label'); lab.className='toggle';
    const cb=document.createElement('input'); cb.type='checkbox'; cb.checked=!packsOff.includes(n);
    const cnt=ROSTER.filter(c=>heroPack(c)===n).length;
    cb.onchange=()=>{
      const off=packsOff.filter(x=>x!==n); if(!cb.checked) off.push(n);
      if(off.length>=packs.length){ cb.checked=true; return; }     // 至少留一个包开着
      packsOff=off; try{ localStorage.setItem(PACK_KEY, JSON.stringify(packsOff)); }catch(e){}
      matchupWR=null; strengthRank=null;                          // 参赛名单变了，克制矩阵要重算
      renderList('L'); renderList('R');
    };
    lab.appendChild(cb);
    lab.appendChild(document.createTextNode(' '+L('第'+(CN[n]||n)+'弹','Set '+n)+' ('+cnt+')'));
    box.appendChild(lab);
  });
}

/* ---------- 地图选择 UI ---------- */
function renderMaps(){
  const box=$('#maplist'); if(!box) return;
  box.innerHTML='';
  MAPS.forEach(m=>{ if(m.remote && m!==curMap) return;            // 别人的地图只在正用着的时候露面
    const b=document.createElement('button');
    b.textContent=mName(m);
    if(curMap && curMap.id===m.id) b.className='primary';
    b.onclick=()=>{ applyMap(m); renderMaps(); };
    box.appendChild(b);
  });
  const d=$('#mapdesc');
  if(d && curMap) d.textContent = LANG==='en' && curMap.descEn ? curMap.descEn : (curMap.desc||'');
}

// 初始化：所有 characters/*.js 与 maps/*.js 加载完毕后由 index.html 调用
function boot(){
  applyTheme();
  if(MAPS.length) applyMap(MAPS[0]);
  renderMaps();
  renderTeam('L'); renderTeam('R'); renderList('L'); renderList('R'); refreshStart();
  applyLang();   // 按保存的语言初始化界面
  if(window.SHARE) SHARE.open();             // 从分享链接进来的
}

// ---- 联机对战的确定性：开局和每一步模拟都用带种子的随机数、固定 1/60 秒的步长 ----
// 包在最外面，这样实时循环、极速录制、重赛走的都是同一条路，两边算出来的才会一样
{ const _sb=startBattle, _up=update;
  ONLINE.core=()=>[_sb,_up,Fighter,hurt,rollDmg,checkEnd,applyMatchup,applyTeamBalance,applyBonds,BONDS.LIST,BONDS.mult].map(String).join('');              // 分享链接用它判断打法有没有变过
  startBattle=function(){ if(!ONLINE.sim) return _sb.apply(this, arguments);
    ONLINE.seeded=ONLINE.rng(ONLINE.seed); ONLINE.acc=0; ONLINE.useSeeded(); try{ return _sb.apply(this, arguments); } finally { ONLINE.useNative(); } };
  update=function(dt){ if(!ONLINE.sim) return _up(dt);
    ONLINE.useSeeded(); try{ return _up(1/60); } finally { ONLINE.useNative(); } };
}
