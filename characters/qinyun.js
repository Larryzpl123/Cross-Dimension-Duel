// characters/qinyun.js  秦云《飞剑问道》：元神不是人形也不是球，就是一把剑。拿剑尖去戳人，相对速度越快戳得越深
registerSkill('soulSword', {
  ai:'chase', state:()=>({g:0, face:null, hit:null}),
  badges:(s,L,T)=>[L('越撞越疼','Hurts by closing speed'), L('一直在成长','Always growing')],
  // 两边正在靠近时碰上：closing 是双方沿连线方向的相对速度，对面冲得越快，自己扎得越深
  stab(f, e, closing, s, sure){
    const k=f.sk, c=Math.max(0,closing)/100, amt=s.power*c*Math.sqrt(c)*f.dmgMult;           // 相对速度翻倍，伤害将近三倍
    if(sure) hurt(e, amt*(f.c.atkMul||1)*(f.ud||f.tb||1)); else if(!damage(e, amt*(f.c.atkMul||1), e.cd, 'stab_'+fighters.indexOf(f), s.gap, f)) return;
    k.hit={x:e.x, y:e.y, a:Math.atan2(e.y-f.y,e.x-f.x), t:0.24, p:Math.min(1,closing/900)}; },
  onClash(f, e, closing, s){ if(f.stunT<=0 && f.silT<=0) SKILLS.soulSword.stab(f, e, closing, s); },
  // 成长放在 tickAlways：一直长，没有上限；被定住、被封印的时候也在长。
  tickAlways(f, dt, s){ const k=f.sk; if(!f.alive()) return; if(k.hit){ k.hit.t-=dt; if(k.hit.t<=0) k.hit=null; }
    k.g+=dt; f.speed+=s.accel*dt;
    f.hp=Math.min(f.maxHp, f.hp+f.maxHp*(s.heal+s.healUp*k.g)*dt);
    // 孟川那种化成雷光从身上穿过去的：等于自己往剑尖上撞
    for(const e of f.enemies()){ const b=e.sk.trail; if(!b || b.t<0.25 || b.x1===undefined || e.c.skill.type!=='thunderDash') continue; const dx=b.x1-b.x0, dy=b.y1-b.y0, u=Math.max(0,Math.min(1,((f.x-b.x0)*dx+(f.y-b.y0)*dy)/(dx*dx+dy*dy||1)));
      if(Math.hypot(f.x-b.x0-dx*u, f.y-b.y0-dy*u) < f.r+e.r) SKILLS.soulSword.stab(f, e, s.rushSpeed, s, true); }
    // 剑尖朝哪：离得近或正冲着人去时对准敌人，飞远了顺着飞的方向
    const e=f.nearestEnemy(); let a=Math.atan2(f.vy,f.vx); if(e){ const dx=e.x-f.x, dy=e.y-f.y; if(dx*f.vx+dy*f.vy>0 || Math.hypot(dx,dy)<e.r+f.r+60) a=Math.atan2(dy,dx); }
    if(k.face===null) k.face=a; let d=a-k.face; while(d>Math.PI) d-=6.283185; while(d<-Math.PI) d+=6.283185; k.face+=d*Math.min(1,dt*16); },
  draw(f, ctx, s){                                                   // 身后的烟雨剑气，越快拖得越长
    const k=f.sk, sp=Math.hypot(f.vx,f.vy)||1, ux=f.vx/sp, uy=f.vy/sp, L0=Math.min(120, 16+sp*0.16); ctx.lineCap='round';
    for(let i=-3;i<=3;i++){ const o=i*3.4, q=((battleT*2.6+i*0.37)%1+1)%1, l=L0*(1-Math.abs(i)*0.17), x=f.x-uy*o-ux*(6+q*8), y=f.y+ux*o-uy*(6+q*8);
      const g=ctx.createLinearGradient(x,y,x-ux*l,y-uy*l); if(g && g.addColorStop){ g.addColorStop(0,'rgba(150,205,235,'+(0.5-Math.abs(i)*0.1)+')'); g.addColorStop(1,'rgba(150,205,235,0)'); ctx.strokeStyle=g; } else ctx.strokeStyle='rgba(150,205,235,.3)';
      ctx.lineWidth=2.6-Math.abs(i)*0.5; ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x-ux*l,y-uy*l); ctx.stroke(); }
    ctx.lineCap='butt'; },
  body(f, ctx, s){                                                   // 本体：一把剑，剑格和剑身描边用阵营色
    const k=f.sk, r=f.r, glow=Math.min(1,k.g/40); ctx.save(); ctx.translate(f.x,f.y); ctx.rotate(k.face===null ? Math.atan2(f.vy,f.vx) : k.face);
    const P=(pts,fill,st,w)=>{ ctx.beginPath(); pts.forEach((p,i)=>i?ctx.lineTo(p[0]*r,p[1]*r):ctx.moveTo(p[0]*r,p[1]*r)); ctx.closePath(); if(fill){ ctx.fillStyle=fill; ctx.fill(); } if(st){ ctx.lineJoin='round'; ctx.strokeStyle=st; ctx.lineWidth=w; ctx.stroke(); } };
    const B=[[1.75,0],[1.3,-0.27],[-0.62,-0.33],[-0.62,0.33],[1.3,0.27]];
    P(B,null,'rgba(150,215,245,'+(0.22+0.3*glow).toFixed(2)+')',9+5*glow); P(B,'#dcecf6',f.color,3);
    P([[1.62,0],[1.25,-0.05],[-0.6,-0.08],[-0.6,0.08],[1.25,0.05]],'#7fb4d2');                                   // 剑脊
    P([[-0.5,-0.72],[-0.68,-0.8],[-0.86,-0.3],[-0.86,0.3],[-0.68,0.8],[-0.5,0.72]],'#d9b45c',f.color,2);            // 剑格
    P([[-0.86,-0.15],[-1.45,-0.15],[-1.45,0.15],[-0.86,0.15]],'#4b5a78'); ctx.beginPath(); ctx.arc(-1.55*r,0,0.2*r,0,6.283); ctx.fillStyle='#d9b45c'; ctx.fill();
    ctx.restore(); },
  drawOver(f, ctx, s){ const h=f.sk.hit; if(!h) return; const u=1-h.t/0.24, l=(34+50*h.p)*(0.4+0.6*Math.min(1,u*3)); ctx.save(); ctx.translate(h.x,h.y); ctx.rotate(h.a); ctx.globalAlpha=1-u;      // 扎穿的那道剑光
    ctx.beginPath(); ctx.moveTo(l,0); ctx.lineTo(0,-(3+6*h.p)); ctx.lineTo(-l*0.7,0); ctx.lineTo(0,3+6*h.p); ctx.closePath(); ctx.fillStyle='#fff'; ctx.fill(); ctx.strokeStyle='rgba(120,195,235,.95)'; ctx.lineWidth=2.5; ctx.stroke(); ctx.restore(); }
});
registerHero({ id:'qinyun', pack:3, color:'#a9d8ec', emblem:'flysword', name:'秦云', src:'飞剑问道',
  size:'小', hp:'中', speed:'中', contact:'低',
  skill:{type:'soulSword', power:3, gap:0.4, accel:24, heal:0.004, healUp:0.005, rushSpeed:900},
  desc:'烟雨飞剑：他的元神就是一把剑，本体直接去戳人。戳多疼看的是双方的相对速度，自己飞得快疼，对面冲过来也疼。速度一直在涨，没有上限；每秒回血也越来越快。',
  i18n:{name:'Qin Yun', src:'Seeking the Flying Sword Path',
    desc:'Misty Rain Sword: his soul is a sword, so his body is the weapon. A stab hurts by closing speed: his own speed counts, and so does the enemy charging in. His speed grows with no cap, and he heals faster and faster.'} });
