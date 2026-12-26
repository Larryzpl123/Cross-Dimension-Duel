<p align="center">
  <img src="figures/logo-wordmark.png" alt="超时空对战 · Cross-Dimension Duel" width="620">
</p>

<h1 align="center">超时空对战 · Cross-Dimension Duel</h1>

**▶️ [Play in your browser](https://larryzpl123.github.io/Cross-Dimension-Duel/) · 点这里直接在浏览器里玩**

A dependency-free, build-free **ball-battle auto-simulator** in the style of the viral WeChat/Bilibili "little ball" fight videos, except every ball is a **simplified skill kit of a character**: mostly web-novel characters (protagonists and a few others), plus a handful of originals. Balls bounce around an arena, use their abilities, and fight until one side is left standing.

一个**零依赖、零构建**的小球对战模拟器，灵感来自微信视频号 / B 站上火的小球对战视频，只不过每个小球都是一个**角色的技能简化版**：大多是网文里的人物（主角为主，也有别的角色），还有几个原创角色。小球在竞技场里弹跳、放技能，直到一方获胜。

> Built with plain HTML + Canvas + vanilla JavaScript. No build step, no libraries, no server, no package manager. Just open `index.html`.
> 纯 HTML + Canvas + 原生 JS，无需构建、无依赖、无服务器、无包管理器，打开 `index.html` 即可。
> Modular by design: one file per hero, one per map, one per pluggable mechanic. Content is listed in a single `manifest.js`, so **adding a hero never touches `index.html`**.
> 结构是模块化的：一角色一文件、一地图一文件、复杂机制一文件。所有内容登记在单个 `manifest.js` 里，**加角色永远不用动 `index.html`**。

---

## ▶️ Run / 运行

Open **`index.html`** in any modern browser (double-click it), or just visit the GitHub Pages site. That's it.
用任意现代浏览器打开 **`index.html`**（双击即可），或直接访问 GitHub Pages 页面。

- Language: click the **EN / 中** button (top-right) to switch UI language. Your choice is remembered.
- 语言：点右上角 **EN / 中** 一键切换，会记住上次选择。

---

## 📸 Screenshots / 截图

<p align="center">
  <img src="figures/shot-select.png" alt="选人界面 / Hero select" width="420">
  <img src="figures/ui-en-d.png" alt="选人界面 / Hero select" width="420"> <br/>
  <img src="figures/shot-battle.png" alt="混战 / Battle" width="420">
</p>
<p align="center"><i>上：每个角色都有独有的配色与图腾 &nbsp;·&nbsp; 下：录制模式下的混战</i></p>
<p align="center"><i>Above: every character has a unique color scheme and totem &nbsp;·&nbsp; Below: a brawl in recording mode</i></p>

## ✨ Features / 功能

- **80+ heroes, each with a distinct mechanic, in three sets**: contact ram, sword volley, AoE lotus, melee sweep, self-heal, bind/DoT-spread, charge one-shot, self-shield + falling-peak stun, revolver + divination dodge, life-drain, chain lightning, execute, self-nova + scaling growth, summons, blink-strike + revive, whole-field rewind, skill-sealing silence, a 13-arrow limited quiver, a black-hole pull, random pills, HP-cost strikes, a telegraphed full-arena slash, and **mitosis** (a community-contributed pluggable mechanic). Set 2 adds cages, turrets, ground arrays, mines, decoys, leashes, delayed damage, stat theft, luck, hit-count shields and more. Each set has its own checkbox on the select screen, and switched-off sets are left out of the hero list, tournaments and the test lab.
- **Tournament mode (🏆)**: a 32-hero single-elimination bracket that runs itself: 5 rounds, 31 matches, no byes. With more than 32 heroes enabled, each tournament draws 32 of them at random. Default seeding uses the counter-matchup matrix to make every pairing as close to 50/50 as possible. Round 1 never contains a Last Stand pairing, whichever seeding is used. A drawn match is replayed once; if the replay is drawn too, whoever had more HP on the frame before both fell advances (random only if that is equal as well). When it ends, a **full bracket** is drawn on the result screen (losers struck through, byes marked, champion highlighted) and can be exported as a 2× PNG. Tick **Auto-record video** on the select screen and any match (a single 1v1, an NvN team fight or a whole tournament run) is captured straight from the canvas into a video file (short side 1080 px; MP4 where the browser can encode it, otherwise WebM) that downloads when the match or tournament ends. No screen recorder needed. **Turbo record** renders frame by frame as fast as the encoder allows (not in real time) and still produces a normal-speed MP4 (1080p or 720p, 30 or 60 fps; encoding is the bottleneck, so fewer pixels and frames finish sooner); it is skipped automatically when a human is playing (control mode / local PvP). Every recorded match opens with a card that names both sides and gives each hero's skill in one line, and ends with a winner card (a champion card for tournaments), so the video explains itself.
- **Skill cooldown UI**: a ring around your controlled hero fills as the skill charges; green + "READY" when castable, with a seconds countdown.
- **Team builder & NvN mix**: build each side from any mix of heroes (repeats and different heroes allowed), 1v1 up to large team fights.
- **Control mode & local PvP**: drive a hero yourself (WASD + J), or **1v1 two-player local PvP** on one keyboard (P1 WASD+J / P2 arrows + /). Skills respect cooldown and are manual-only; basic attacks (e.g. Klein's revolver) stay automatic.
- **Archetype AI**: melee chases, ranged kites, chargers flee, and one hero ("Han Li") flees & heals below half HP then re-engages.
- **Randomness**: crits, damage variance, and lotus-radius variance swing individual matches.
- **Strength Test Lab (⚙️)**: round-robin every hero vs every hero, 10/20/100 runs each, at 1v1–5v5, run instantly in the background into a power ranking. Exports JSON incl. a **counter-matchup matrix**. Scored separately from your real win-rate data.

<p align="center">
  <img src="figures/shot-testlab.png" alt="强度测试台 / Strength test lab" width="520">
</p>
<p align="center"><i>强度榜不是拍脑袋定的：300 组配对 × 每组数百局，跑的是真实游戏代码</i></p>

- **Segmented HP bars** (one notch = 20 HP), shield bars, **1×–8× speed**, pause, and a 60s timeout rule so no match stalls forever.
- **Win-rate tracking**: stores only match count + wins (compact). Copy / export / import as JSON.
- **Movement AI picked by results**: eleven movement styles (chase, kite, hit-and-run, stall, orbit, cautious, flank, dive, bait, hold-centre, guard), plus one fixed rule: against a charge-up executioner, a hero with nobody to hide behind goes all in. `js/aipick.js` records, for each hero, the style that measured best across all matchups; heroes not listed keep their default.
- **Free for all**: tick it and every hero picked on either side fights alone, up to 10 at once, on any map; the last one standing wins and the result page lists the full ranking. Works with keyboard control and local two-player too.
- **Online brawl** (Online button, top right): 2 to 10 players in one room, one hero each, everyone for themselves. Picks stay hidden until the match starts. Rooms can be public (listed, and joined by Quick match) or private (5-letter code only). Two modes: auto-battle, or every player controls their own hero. The server never simulates anything: it hands out one random seed and, in control mode, relays everyone's input on a fixed beat, so each device computes the same match. Players who leave mid-match are taken over by the AI. The host sets the rule for custom heroes, and the public room list shows it: auto-balanced (default; HP, then damage, is tuned until the hero wins about half its matches against the built-in roster, and heroes that stay too strong at the lowest setting are refused), not allowed, or no limits. Quick match never joins a no-limits room. Custom heroes are always labelled as custom next to their name, so they cannot pass for a built-in one.
- **Same result in every browser**: during online matches the trigonometry is computed by the game's own code (`js/dmath.js`), because browsers disagree on the last digits of sin / cos / atan2. Checked on Chromium, Firefox and WebKit.
- **Custom heroes**: the Custom heroes button opens a designer. Pick any built-in hero's mechanic as a template, then change the name, colour, emblem, size, speed, HP, the mechanic's numbers (each within half to double the template's value), the AI playstyle (twelve movement styles, with a button that tries them all and keeps the best), a few general traits (one revive, control immunity, dodge, damage reduction, regeneration, reflect, a cap on single-hit damage, crit chance) and the description. Auto-balance plays it against every built-in hero and tunes its HP multiplier towards a 50% win rate. Heroes are saved in the browser, can be downloaded as a `.hero.json` file and imported from one. A template hero file is data only: it names a template and numbers, every field is checked on import, and nothing in it is executed. Custom heroes stay out of tournaments unless ticked in, and in online rooms their definitions travel with the team so the other side can run the same match.
- **Coded heroes**: for a mechanic no template has, write it as code. Describe the hero, copy the prompt into any AI, paste its answer back, press Check and test, auto-balance and save. The code is a small subset of JavaScript run by the game's own interpreter (`js/script.js`), never by the browser: no `eval`, no access to the page, storage or network, a work limit per step, and only the functions the game offers. That is why hero files from other people are safe to import and why coded heroes work in online rooms. A runtime error stops the hero's skill and shows the line number, and one button copies the error for the AI to fix. Web version only. Coded heroes can split into real copies that run the same code (HP is conserved), give summons a brain of their own, keep notes on any unit, and change other units' speed, damage and max HP within fixed limits. They can also borrow almost any other hero's skill at a chosen strength, for themselves or for a summon.
- **Mod folders**: import a whole folder (or drop it on the designer), one hero per `.js` or `.json` file. The folder becomes a pack that can be switched on or off, downloaded as one file, or deleted; import it again after editing to update it.
- **Search**: by name, source, English name or pinyin (`deng ken`, `dengken`, `dk`).
- **Strength test**: rankings between built-in heroes, from 1v1 to 10v10, come from saved results, so they appear at once; only custom heroes are played live. A checkbox replays everything.
- **Phones and touch screens**: on a narrow screen the two team lists stack and open one at a time, the Start button stays pinned to the bottom, and control mode gets an on-screen stick and a skill button (two sets, one at each end of the phone, for local PvP).
- **Map hazards are avoided**: on Searing Bounds the AI keeps off the electrified walls and circles inside them; on Lava Pit it routes around the lava pools instead of walking through, steps out if pushed in, and only cuts across when a fight has dragged past 30 seconds.
- **Tournament draw weighting**: with more than 32 heroes enabled, earlier sets are favoured by default (each hero is twice as likely to be drawn as one from the next set); a checkbox makes the draw even.
- **Team battle online (watch the same match)**: from the same Online button, one player creates a team room and gets a 4-letter code, the other joins; the host picks the left team and the map, the guest picks the right team, and both devices then play out the identical auto-battle. Nothing is streamed: only the teams, the map and a random seed are exchanged, and each side simulates with the same seed at a fixed timestep. Both players should use the same browser engine and game version; results are cross-checked at the end.
- **Team battle online (play it)**: in a room the host can tick "play it": the host then controls Left's first hero and the guest controls Right's first, each on their own device (WASD or arrows + J, or the on-screen stick). The two browsers open a direct WebRTC link (the room mailbox only carries the handshake), send each other their input for every 1/60s step, and advance a step only when both inputs are in, so both still compute the same match. Input lands 4 steps (about 0.07s) late to absorb the network; if the direct link cannot be made, only the watch mode is available.
- **Music player** (on by default; can be turned off in Settings): play songs from your own device during matches. Shuffle, in order or repeat one, search, seek, even loudness across songs, media keys. Chrome and Edge remember the folder. Songs are never uploaded. A checkbox decides whether videos get your song or the game's own music.
- **Hero filter**: chips at the top of each hero list filter that side by set and by role (melee, ranged, summoner, scaling, control, tank).
- **Underdog buff (1v1 only)**: some matchups are hard counters where one side never wins. `js/matchup.js` holds one table per map, because the same pairing can go very differently on another map. It covers every 1v1 pairing whose measured win rate on that map was under 20% and gives the weaker side an HP and damage multiplier that brings it to about 20% (capped at ×2.5; pairings that cannot land near 20% are left alone). The target is 20/80, not an even fight, and a pairing never buffs both sides. The table is measured after the balance table and has to be rerun whenever balance, heroes or mechanics change. The buff is shown on the intro card and next to the health bar as "Last Stand ×N".
- **Sound**: an original 150 BPM synth track plus hit sounds, all generated live with the Web Audio API (no audio files). Each has its own switch in Settings, and whatever is on is also recorded into videos.
- **Settings (the gear, top right)**: language, theme (light / dark / follow the system / follow the clock), music, hit sounds, KO slow motion, exact numbers on hero cards and all video options in one panel. The language follows the system on first visit.
- **KO slow motion**: the final blow slows down and the camera zooms in, in live matches and in recorded videos. It plays after the result is decided, so it never changes who wins. "Clutch KO" only shows when the winner was at least 35% of HP behind at some point and finished with 10% or less.
- **Share links**: "Share this match" on the result screen copies a link that replays the same match (same teams, map and seed). Custom heroes travel inside the link, so no server is involved; each custom hero also has its own share link. Matches with a player in control only share the line-up.
- **Bonds**: heroes who fought side by side in the novels (same book, or crossovers by the same author) get +4% HP and damage with one partner on the team, +7% with two or more. The list is in `js/bonds.js`.
- **Fits the window**: when the window is too short or narrow, the arena scales down proportionally so the whole field and the buttons stay on screen.
- **8 maps** with distinct shapes: rectangles, a circle, a diamond, cross-shaped corridors, plus hazard zones and an electrified boundary.

---

## 🎮 Controls / 操作

| Key | Action |
|---|---|
| **Space** | Pause / resume |
| **1 / 2 / 4 / 8** | Speed ×1 / ×2 / ×4 / ×8 |
| **WASD** / **J** | P1: move / cast skill *(control & PvP)* |
| **Arrows** / **/** | P2: move / cast skill *(local PvP)* |
| **R** | Recording mode: hides all UI, big names, floating damage numbers |
| **P** | Save a 2× high-res PNG screenshot of the current frame |

---

## 🦸 Heroes / 角色

| Hero | Source | Mechanic |
|---|---|---|
| 基石 Cornerstone | Pure Stats | Fast, tanky contact ram, can ram through shields |
| 纪宁 Ji Ning | 莽荒纪 Desolate Era | Six orbiting swords charge → homing volley → regen → repeat |
| 萧炎 Xiao Yan | 斗破苍穹 Battle Through the Heavens | Fire-lotus projectile, explodes on hit/wall, large AoE |
| 韩立 Han Li | 凡人修仙传 A Mortal's Journey | Slow heavy-blade sweep; "run & heal" 2nd phase below half HP |
| 石昊 Shi Hao | 完美世界 Perfect World | Manifests another self that rams alongside him for 4s, then merges back and returns its remaining HP |
| 唐三 Tang San | 斗罗大陆 Douluo Dalu | Bind: slow + DoT that **spreads** to allies on contact |
| 罗峰 Luo Feng | 吞噬星空 Swallowed Star | Long charge → one-shot; **charges faster with more enemies**, floored at 6.66s |
| 克莱恩 Klein | 诡秘之主 Lord of the Mysteries | Revolver + divination → brief dodge of single-target attacks (not AoE) |
| 磐岳 Panyue | 原创 Original | Thick self-refreshing shield + falling-peak petrify |
| 赵千夜 Zhao Qianye | 永夜君王 Nightfall King | Progenitor Blood Core: damage converts into own HP |
| 林雷 Linley | 盘龙 Coiling Dragon | Earth, fire, water and wind in turn: a strike chains up to 3 times, changing element and decaying with each jump |
| 方里 Fang Li | 直死无限 Infinite Death Perception | Execute: erases enemies below 35% HP (pierces shields) |
| 叶凡 Ye Fan | 遮天 Shrouding the Heavens | Self-centred AoE nova + damage grows over the match |
| 秦牧 Qin Mu | 牧神记 Records of the Human Emperor | Summons temporary herd spirits to fight |
| 王林 Wang Lin | 仙逆 Renegade Immortal | Blink-strike + revives once at half HP |
| 古尘沙 Gu Chensha | 龙符 Dragon Talisman | Enshrine: every enemy death permanently stacks +22% damage |
| 陆离 Lu Li | 不灭龙帝 Immortal Dragon Emperor | Rage: the lower his HP the harder he hits, plus knockback |
| 李七夜 Li Qiye | 帝霸 Emperor Domination | Undying: any single hit capped at 12% max HP; piercing line attack |
| 时宇 Shi Yu | 不科学御兽 Unscientific Beast Taming | One permanent pet that evolves the longer it lives |
| 张衍 Zhang Yan | 大道争锋 Dao Contention | Counter window: reflects 100% of incoming damage |
| 苏铭 Su Ming | 求魔 Beseech the Devil | Turns an enemy's life into a candle for 3s: while lit, that enemy takes +50% damage from ALL sources |
| 江南 Jiang Nan | 帝尊 Di Zun | Aura: allies within radius deal +20% damage |
| 方寒 Fang Han | 永生 Immortality | Eternal: max HP keeps growing all match |
| 李越 Li Yue | 超时空穿越 Cross-Time Traveller | Time rewind: snaps HP & position back 4 seconds |
| 古月方源 Fang Yuan | 蛊真人 Reverend Insanity | Spring Autumn Cicada: rewinds the WHOLE field 5→4→3→2→1s (5 uses): positions, HP, cooldowns, stacks, revive timers, status effects and projectiles, **reviving anyone who died in that window** and erasing summons/split cells that did not exist yet; he starts at 80% strength but his own +7%/s growth is never undone, and each use costs him 3% crit chance |
| 细胞博士 Dr. Cell | 原创·哈利 Original by Harry | Mitosis: takes damage normally; every time the colony has lost another 20% of its starting HP, its healthiest cell splits into two (HP is conserved), up to 4 splits / 5 cells. AoE clears the colony fast; single-target attackers have to pick the cells off one by one. A community-contributed hero + the first **pluggable mechanic** |
| 孟浩 Meng Hao | 我欲封天 I Shall Seal the Heavens | Seal: a hit silences the target for 1s: it cannot use its skill, only move and ram |
| 宁缺 Ning Que | 将夜 Nightfall | Thirteen arrows: only 13 for the whole match; straight, non-homing, blocked by obstacles, and they hit harder the farther they fly. Out of arrows = weak ram only |
| 林动 Lin Dong | 武动乾坤 Wu Dong Qian Kun | Devour: opens a black hole under the nearest enemy that drags enemies toward its centre and damages them over time |
| 白小纯 Bai Xiaochun | 一念永恒 A Will Eternal | Alchemy: eats a random pill every 2s: heal / haste / power, or the furnace backfires (AoE around him, and he loses HP too) |
| 李火旺 Li Huowang | 道诡异仙 Dao of the Bizarre Immortal | Pain for power: every strike costs 7% of his own current HP; the lower his HP, the harder the strike |
| 陈平安 Chen Ping'an | 剑来 Sword of Coming | Sky-splitting sword: a telegraphed slash (the line turns red when it locks) that cuts from him to the far edge of the arena, ignoring obstacles |
| 瓦伦·尼古拉斯（韩东） Valen Nicholas (Han Dong) | 我的细胞监狱 My Cell Prison | *Set 2.* Prison: cages the target in a ring it cannot leave while he lashes it from outside |
| 高文·塞西尔 Gawain Cecil | 黎明之剑 Sword of Daybreak | *Set 2.* Homestead: builds up to 3 stationary arcane turrets that fire on their own |
| 陈长生 Chen Changsheng | 择天记 Way of Choices | *Set 2.* Sword array: lays damaging sword fields on the ground, two at a time |
| 楚风 Chu Feng | 圣墟 The Sacred Ruins | *Set 2.* 50 shackles: snaps 10 each time his HP drops a tier (5 times), getting stronger and cleansing debuffs |
| 张若尘 Zhang Ruochen | 万古神帝 Ancient God Emperor | *Set 2.* Spacetime mark: strikes ignore range, and the marked enemy's cooldowns run at about half speed |
| 莫凡 Mo Fan | 全职法师 Versatile Mage | *Set 2.* Element rotation: Fire (burn), Thunder (brief stun), Shadow (he dodges single-target hits) |
| 秦羽 Qin Yu | 星辰变 Stellar Transformations | *Set 2.* Meteoric Tear: part of every hit he takes flows back as healing over a few seconds |
| 滕青山 Teng Qingshan | 九鼎记 Nine Cauldrons | *Set 2.* Hidden force: hits do nothing on contact, then burst 1.2s later; layers stack |
| 东伯雪鹰 Dongbo Xueying | 雪鹰领主 Lord Xue Ying | *Set 2.* Heart domain: enemies near him move slower and deal less damage |
| 辰南 Chen Nan | 神墓 Shen Mu | *Set 2.* Sky-binding chain: leashes an enemy so it cannot get away from him |
| 张小凡 Zhang Xiaofan | 诛仙 Zhu Xian | *Set 2.* Soul devour: every hit steals a slice of the target's damage for himself |
| 许七安 Xu Qi'an | 大奉打更人 Guardians of the Dafeng | *Set 2.* Fortune: 40% crit, 20% of single-target hits on him miss; a big finishing blade that leaves him exhausted |
| 周元 Zhou Yuan | 元尊 Yuan Zun | *Set 2.* Source runes: draws up to 4 rune mines between himself and the enemy |
| 林铭 Lin Ming | 武极天下 Martial World | *Set 2.* Piercing thrust: knocks the enemy back; hitting a wall or obstacle adds damage and a stun |
| 杜维 Du Wei | 恶魔法则 Law of the Devil | *Set 2.* Instant volley: banks up to 3 spell charges and unloads them all at once |
| 吕树 Lü Shu | 大王饶命 Spare Me, Great Lord! | *Set 2.* Grudge points: earns points for hitting and being hit, and spends them on permanent stat fruit |
| 李长寿 Li Changshou | 我师兄实在太稳健了 My Senior Brother Is Too Steady | *Set 2.* Paper Daoists: decoys soak up attacks and burst into poison clouds while he hides at long range |
| 宋书航 Song Shuhang | 修真聊天群 Cultivation Chat Group | *Set 2.* Group assist: a random chat-group member helps (line slash / heal / a dog that bites) |
| 秦问天 Qin Wentian | 太古神王 Ancient Godly Monarch | *Set 2.* Astral guard: three orbiting souls, each fully blocks one single-target hit, then recharge |
| 林枫 Lin Feng | 绝世武神 Peerless Martial God | *Set 2.* Nine Dragons Devouring: nine homing dragons whose bites also eat the target's max HP |
| 钟岳 Zhong Yue | 人道至尊 Ren Dao Zhi Zun | *Set 2.* Fuxi's third eye: a locked beam that burns harder the longer it stays on one target |
| 孟奇 Meng Qi | 一世之尊 Yi Shi Zhi Zun | *Set 2.* Demon-Buddha: more damage dealt and taken above half HP; damage reduction and regeneration below |
| 路胜 Lu Sheng | 极道天魔 Way of the Devil | *Set 2.* Deep Blue points: starts weak; every 0.1s one random stat gains a point, with no cap, and crit above 100% can crit again |
| 魏合 Wei He | 十方武圣 Martial Saint of the Ten Directions | *Set 2.* Breakthrough bead: every few seconds he breaks through and all his stats jump a tier, up to 4 times |
| 伊恩 Ian | 高天之上 Above the High Heavens | *Set 2.* Prophet: periodically foresees and dodges the next single-target attack, then counters |
| 槐诗 Huai Shi | 天启预报 Apocalypse Forecast | *Set 2.* Abyssal Sun: a black sun rises and burns every enemy on the field, harder over time |
| 方平 Fang Ping | 全球高武 Global Martial Arts | *Set 2.* Vitality: max HP and damage rise steadily for the whole fight |
| 李耀 Li Yao | 修真四万年 Forty Millenniums of Cultivation | *Set 2.* Crystal armor: starts with a thick shield and reforges it after a few seconds out of combat |
| 任小粟 Ren Xiaosu | 第一序列 The First Order | *Set 2.* Mind palace: completes small tasks (3 hits in a row, 2.5s unhurt) for permanent stat rewards |
| 雷林·法雷尔 Leylin Farlier | 巫界术士 Warlock of the Magus World | *Set 2.* Chip analysis: scans the nearest enemy; once analysed it takes more damage from him and deals less |
| 杨戬 Yang Jian | 人间如狱 Hell on Earth | *Set 2.* Ghost realm: pulls himself and one enemy into a sealed duel that outsiders cannot target |
| 许青 Xu Qing | 光阴之外 Outside of Time | *Set 2.* Poison: stacks never fade, and a poisoned target heals at half rate |
| 易辰 Yi Chen | 终末的绅士 The Gentleman of the End | *Set 3.* Chains of pain: HP he loses becomes Pain that powers his axe and chain; the chain pins a target, and at full Pain it bleeds 20% of its max HP |
| 威廉·贝伦斯 William Behrens | 终末的绅士 The Gentleman of the End | *Set 3.* William Cells and the Flip: lost HP grows back as new cells; every 8s he flips for 1.6s and hits taken heal him |
| 麦克尔·麦尔斯 Michael Myers | 终末的绅士 The Gentleman of the End | *Set 3.* Moonlight killer: slow, immune to all control, stalks one marked prey, and gets back up once |
| 原祖 Yuan Zu | 吞噬星空 Swallowed Star | *Set 3.* Will of the origin: a repelling field around him, and arena edges (any shape) that burn enemies |
| 元 Yuan | 雪鹰领主 Lord Xue Ying | *Set 3.* Array technique: each attack splits into parallel bolts, more of them the longer the fight |
| 乱古大帝 Emperor Luangu | 遮天 Shrouding the Heavens | *Set 3.* Beaten but unbowed: weakest at the start, banks a revive every 5s, and rises stronger each time with no cap |
| 无始大帝 Emperor Wushi | 遮天 Shrouding the Heavens | *Set 3.* Wushi Bell: a toll that throws back and stuns nearby enemies while he is briefly untouchable |
| 狠人大帝 The Ruthless Empress | 遮天 Shrouding the Heavens | *Set 3.* Heaven-Devouring Art: gains permanent damage whenever any enemy loses HP |
| 霍雨浩 Huo Yuhao | 斗罗大陆2 Soul Land 2 | *Set 3.* Spirit shock: confuses the target so it wanders at random |
| 天衍 Tianyan | 原创 Original | *Set 3.* Deduction: counters the opponent's movement style and sidesteps skills as they come out |
| 风先生 Mr. Wind | 原创·哈利 Original by Harry | *Set 3.* Gale: accelerates without limit; ram damage scales with how deep he sinks into the target |
| 孟川 Meng Chuan | 沧元图 Cang Yuan Tu | *Set 3.* Thunder: dashes through his target as lightning and lands behind it |
| 邓肯·艾布诺马尔 Duncan Abnomar | 深海余烬 Deep Sea Embers | *Set 3.* Spirit fire: burns heroes, and turns any summon it touches to his side |
| 范闲 Fan Xian | 庆余年 Joy of Life | *Set 3.* Sniper: a telegraphed heavy shot at any range that the first body on the line absorbs |
| 韩萧 Han Xiao | 超神机械师 The Legendary Mechanic | *Set 3.* Mech: fights inside a mech that explodes when destroyed and is rebuilt on a timer |
| 牧尘 Mu Chen | 大主宰 The Great Ruler | *Set 3.* Immortal golden body: periodically becomes a bigger, harder-hitting, tougher giant |
| 郑吒 Zheng Zha | 无限恐怖 Terror Infinity | *Set 3.* Gene lock: every 20% of HP lost unlocks a stage (four in all) of damage, speed and dodge that never locks again |
| 秦云 Qin Yun | 飞剑问道 Seeking the Flying Sword Path | *Set 3.* Misty Rain Sword: his body is a sword, a stab hurts by the closing speed of both sides, and his speed and healing keep growing |

Adding a hero = one new file in `characters/` + **one line in `manifest.js`** (never touch `index.html`). See **Project structure** below.
加角色 = `characters/` 里加一个文件 + **在 `manifest.js` 里加一行**（不用动 index.html），详见下方「项目结构」。

---

## ⚖️ Unified measurement system / 统一度量衡

Every hero's stats come from fixed tiers (edit the `M` object to rebalance globally):

| Tier | Size (r px) | HP | Damage | Range | Speed (px/s) |
|---|---|---|---|---|---|
| Low / 小·低·慢 | 19 | 80 | 9 | 45 | 95 |
| Mid / 中 | 26 | 150 | 17 | 85 | 160 |
| High / 大·高·快 | 34 | 260 | 29 | 135 | 235 |

Per-unit fine-tuning fields: `speedMul`, `hpMul`, `contactCD`, `critChance` / `critMult`.

---

## 🗺️ Roadmap / 路线图

**Done:** 80+ heroes / 80+ mechanics in three sets · 8+ maps (rect / circle / diamond / cross, obstacles, hazards, electrified bounds) plus a map maker (draw it or write it as code) · modular architecture · mixed NvN · archetype AI · crits & randomness · control mode & local PvP · skill-cooldown UI · per-map 1v1 and team balance · online rooms with bots and teams (up to 10v10, 3v3v3, 2v2v2v2) and barred heroes · codex with counters · one sound per skill · EN/中 i18n · strength test lab.

**Next:**
1. More skill effects and sound polish.

📄 **[`tech_debrief.md`](tech_debrief.md)**: retrospective on four design calls I got wrong, and what caught each one (geometry bug disguised as an AI bug · balance that had fitted itself to that bug · a metric that measured the wrong thing · reasoning that got "fun" backwards).
📄 **[`技术复盘.md`](技术复盘.md)**: 同一篇复盘的中文版。

---

## 📁 Project structure / 项目结构

```
index.html          ← 冻结不动：只有 HTML/CSS + 引擎标签 + manifest + 加载器
manifest.js         ← 唯一要改的清单：列出所有机制/地图/角色的文件名
js/engine.js        ← 引擎：物理 / 循环 / 渲染 / AI / 伤害 / UI / 插件钩子
js/emblems.js       ← 角色图腾（纯 Canvas 矢量，零素材）
js/balance.js       ← 平衡微调表：角色 id → 血量倍率（强度测试自动收敛得到）
js/solobalance.js   ← 1v1 每张地图各一份的血量倍率：每张图上每个角色的胜率都在 41% 到 59%
js/online.js        ← 带种子的随机数和固定步长：让一局能在别的设备上原样重演
js/rooms.js         ← 联机房间：2 到 10 个真人加人机，各打各的或分 2 到 5 队（最多 10v10）；公开列表、快速匹配
js/mapmaker.js      ← 自制地图：画图编辑器、代码导入、给 AI 的提示词
js/direct.js        ← 操控模式的直连：能直连就直连，连不上走服务器
js/bans.js          ← 禁令：不许上场的角色名单，本地和联机房间都用
js/player.js        ← 可选模块：放自己电脑里的歌。默认开着，设置里能关；删掉也不影响游戏
js/codex.js         ← 百科：每个角色的应对方法和评价
js/dmath.js         ← 联机专用的三角函数：保证各家浏览器算得一模一样
js/winrates.js      ← 提前打好的胜率表（锦标赛排签和强度测试用），自动生成
js/touch.js         ← 手机 / 触屏：选人界面折叠、操控模式的摇杆和技能键
js/fx.js            ← 战斗特效：每个角色的装束、出手、命中、爆炸（只画，不影响胜负）
js/custom.js        ← 自制角色：设计器、本机保存、导出 / 导入文件
js/script.js        ← 代码角色：自带的解释器、给代码用的功能、给 AI 的提示词
js/pinyin.js        ← 拼音表（搜索用），自动生成
js/winrates/*.js    ← 2v2 到 10v10 的胜率表（强度测试用），自动生成，点到才加载
js/tags.js          ← 角色分类标签（选人界面的筛选用）
js/aipick.js        ← 走位选择表：角色 id → 实测胜率最高的走位
js/matchup.js       ← 逆风补偿表：1v1 里被完克的一方的血量和伤害倍率（每张地图一张，自动测出来的）
js/bgm.js           ← 背景音乐：Web Audio 现场合成，零音频文件
js/sfx.js           ← 打击音效：Web Audio 现场合成，每个技能一种；极速录制时离线合成进视频
js/settings.js      ← 右上角的设置面板
js/share.js         ← 分享链接：重放同一局、带上自制角色
js/bonds.js         ← 羁绊表：谁和谁同队有加成
mechanics/*.js      ← 可插拔机制（如 mitosis 细胞分裂），用引擎钩子实现，不改引擎
characters/*.js     ← 一个角色一个文件（数据 + 英文翻译 + 自己的技能实现）
maps/*.js           ← 一张地图一个文件 × 8

404.html            ← 网址打错时显示，3 秒后回主页
cover.html          ← 工具：生成 itch.io 封面图（不是游戏的一部分）
logo.html           ← 工具：生成 logo / 字标 / favicon
```
> 加载靠 `manifest.js` + index.html 里一个 `document.write` 加载器，不用打包器。
> 顺序：emblems → engine → manifest → 机制 → 地图 → 角色 → `boot()`。
> 之所以用 `document.write` 而非动态注入：它在解析期插入的就是静态标签，
> 和手写 `<script>` 逐字等价，双击（file://）打开零兼容风险。

**加一个角色** = 新建 `characters/<id>.js` + 在 `manifest.js` 的 `characters` 数组加一行。不用碰引擎、不用碰 index.html：

```js
// characters/example.js
registerSkill('myMechanic', {
  ai:'kite',                                   // 默认AI原型 chase/kite/flee/phase
  init:(s)=>s.cd,                              // 冷却计时初值
  cd:(f,s)=>({t:f.sk.t, total:s.cd}),          // 冷却环读数
  badges:(s,L,T)=>[L('中文','English')],        // 选人卡标签
  tick(f, dt, s){ /* 每帧逻辑，okCast(f) 判断玩家是否按了技能键 */ }
});
registerHero({ id:'example', name:'示例', src:'某小说', size:'中', hp:'中',
  speed:'中', contact:'低', skill:{type:'myMechanic', cd:2.0},
  desc:'中文描述', i18n:{name:'Example', src:'Some Novel', desc:'English description'} });
```

**加一张地图** = 新建 `maps/<id>.js`：

```js
registerMap({ id:'x', name:'名字', nameEn:'Name', w:400, h:600,
  obstacles:[{x:120,y:180,r:32}],        // 圆形障碍：挡投射物、弹开小球
  hazards:[{x:200,y:300,r:105,dps:11}],  // 危险区：站里面每秒掉血
  desc:'中文', descEn:'English' });
```

> 用的是传统 `<script>` 标签而非 ES modules，这样双击 `index.html` 就能玩。ES modules 在 `file://` 下会被 CORS 拦死，必须起本地服务器。

## 🗺️ Maps / 地图

**8 张地图**，形状与规则各不相同：

| 地图 | 尺寸/形状 | 特点 |
|---|---|---|
| 竞技场 Arena | 400×620 矩形 | 空旷，纯拼强度 |
| 四柱厅 Four Pillars | 560×520 矩形 | 四根粗柱挡投射物、断视线 |
| 窄廊 Corridor | 240×720 细长 | 两道错位隔墙切成三段，躲无可躲 |
| 熔岩坑 Lava Pit | 520×520 矩形 | 中央大熔岩 + 对角两处小熔泉，站进去掉血 |
| 灼界 Searing Bounds | 460×560 矩形 | **四壁带电，碰墙掉血**，逼所有人往中间打 |
| 圆形斗技场 Round Pit | 540 圆形 | 无墙角可卡，中央一根巨柱 |
| 菱形擂台 Diamond Ring | 560 菱形 | 四个尖角是死亡陷阱，中央有灼烧区 |
| 十字回廊 Cross Halls | 520 十字 | 四角封死成十字通道 + 中心四根小方柱 |

## 🛠️ Tech / 技术

- No dependencies, no build step.
- Circle-circle collision (no physics engine needed, since balls are circles).
- Deterministic-enough simulation; the headless test loop reuses the exact game update code, so the balance lab matches real play.

---

## 📜 License / 许可

Copyright (C) 2026 Peilin Larry Zhong and Henry Zhong.

The code and the original characters are free software under the **GNU General Public License, version 3** (see [`LICENSE`](LICENSE)). You may use, modify and share them; any version you distribute has to stay under the same license, with its source available. There is no warranty.
代码和原创角色以 **GNU 通用公共许可证第 3 版（GPL-3.0）** 发布（见 [`LICENSE`](LICENSE)）。可以自由使用、修改和分享；你发布的任何改版都必须沿用同一许可证并公开源码。不提供任何担保。

This is an unofficial fan-made hobby project. The names and settings of characters taken from published works belong to their respective authors and publishers and are not covered by the license above. Skills here are heavily simplified, non-canonical interpretations for a toy game.
这是一个非官方的同人兴趣项目。出自已发表作品的角色，其名字和设定归各自的作者与版权方所有，不在上述许可证的范围内。这里的技能是为小游戏做的大幅简化，不代表原作设定。
