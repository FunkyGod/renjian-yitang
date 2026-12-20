/* 人间一趟 · 界面与流程（小红书小工具 / TapTap Play 共用）
 * 美术：绢本档案（编辑排版/水墨印章）× 像素人生（像素场景/头像/HUD） */
(function () {
  'use strict';

  var E = window.LifeEngine;
  var $ = function (id) { return document.getElementById(id); };
  function hasClass(el, c) { return el.className.indexOf(c) >= 0; }
  function addClass(el, c) { if (el && !hasClass(el, c)) el.className = (el.className ? el.className + ' ' : '') + c; }
  function removeClass(el, c) { if (el) el.className = el.className.replace(new RegExp('(^|\\s)' + c + '(?=\\s|$)', 'g'), ' ').replace(/\s+/g, ' ').replace(/^ | $/g, ''); }
  function elCreate(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; }

  /* ============================================================
   * 平台桥接
   * ============================================================ */
  var IN_FEED = false;
  try { IN_FEED = window.parent !== window; } catch (e) { IN_FEED = true; }
  var XHS = (typeof window.xhs !== 'undefined' && window.xhs && window.xhs.miniTool) ? window.xhs : null;

  function send(type, payload) {
    if (!IN_FEED) return;
    try {
      var msg = { __g: 1, type: type };
      if (payload) { for (var k in payload) if (Object.prototype.hasOwnProperty.call(payload, k)) msg[k] = payload[k]; }
      parent.postMessage(msg, '*');
    } catch (e) {}
  }
  var feed = { mode: IN_FEED ? 'ai' : 'human', running: !IN_FEED, ready: false, visit: null, muted: false };

  /* ---------- 存档 ---------- */
  var SAVE_KEY = '14e1.v1';
  var records = { lives: 0, bestAge: 0, records: [] };
  var tapStore = null;
  if (IN_FEED) {
    var raw = {};
    try { raw = JSON.parse(window.name || '{}').feedStore || {}; } catch (e) { raw = {}; }
    tapStore = raw;
  }
  function readBuildVersion(launchOptions) {
    var env = launchOptions && launchOptions.miniToolEnv;
    var value = env && env.buildVersion;
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (!/^[1-9]\d{6,}$/.test(String(value))) return null;
    var n = Number(value);
    return isFinite(n) ? n : null;
  }
  function getBuildVersion() {
    return new Promise(function (resolve) {
      if (!XHS) { resolve(null); return; }
      var sync = readBuildVersion(XHS.launchOptions);
      if (sync !== null) { resolve(sync); return; }
      if (typeof XHS.miniTool.getLaunchOptions !== 'function') { resolve(null); return; }
      Promise.resolve().then(function () { return XHS.miniTool.getLaunchOptions(); }).then(function (lo) { resolve(readBuildVersion(lo)); }, function () { resolve(null); });
    });
  }
  function clientVersion(build) { return (typeof build === 'number' && build > 0) ? Math.floor(build / 1000) : null; }
  function applyRecords(obj) {
    if (!obj || typeof obj !== 'object') return;
    records.lives = Number(obj.lives) || 0;
    records.bestAge = Number(obj.bestAge) || 0;
    records.records = Array.isArray(obj.records) ? obj.records : [];
  }
  function loadRecords(cb) {
    if (IN_FEED) {
      try { applyRecords(JSON.parse(tapStore[SAVE_KEY] || 'null')); } catch (e) {}
      if (cb) cb(); return;
    }
    if (XHS) {
      getBuildVersion().then(function (build) {
        var cv = clientVersion(build), mt = XHS.miniTool;
        if (cv !== null && cv >= 9460 && mt && typeof mt.getStorage === 'function') {
          Promise.resolve().then(function () { return mt.getStorage({ key: SAVE_KEY }); }).then(function (res) {
            if (res && typeof res.data === 'string' && res.data !== '') { try { applyRecords(JSON.parse(res.data)); } catch (e) {} }
            if (cb) cb();
          }, function () { if (cb) cb(); });
        } else if (cb) cb();
      });
      return;
    }
    try { var s = window.localStorage.getItem(SAVE_KEY); if (s) applyRecords(JSON.parse(s)); } catch (e) {}
    if (cb) cb();
  }
  function saveRecords() {
    try {
      while (records.records.length > 20) records.records.shift();
      var json = JSON.stringify({ lives: records.lives, bestAge: records.bestAge, records: records.records });
      if (IN_FEED) { tapStore[SAVE_KEY] = json; send('store', { data: tapStore }); return; }
      if (XHS) {
        getBuildVersion().then(function (build) {
          var cv = clientVersion(build), mt = XHS.miniTool;
          if (cv !== null && cv >= 9460 && mt && typeof mt.setStorage === 'function') {
            Promise.resolve().then(function () { return mt.setStorage({ key: SAVE_KEY, data: json }); }).catch(function () {});
          }
        });
        return;
      }
      window.localStorage.setItem(SAVE_KEY, json);
    } catch (e) {}
  }
  function vibrate() {
    if (XHS) {
      getBuildVersion().then(function (build) {
        var cv = clientVersion(build), mt = XHS.miniTool;
        if (cv !== null && cv >= 9500 && mt && typeof mt.vibrateShort === 'function') {
          Promise.resolve().then(function () { return mt.vibrateShort({ type: 'light' }); }).catch(function () {});
        }
      });
      return;
    }
    if (IN_FEED) { send('haptic', { kind: 'selection' }); return; }
    try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) {}
  }
  function keepScreen(on) {
    if (!XHS) return;
    getBuildVersion().then(function (build) {
      var cv = clientVersion(build), mt = XHS.miniTool;
      if (cv !== null && cv >= 9550 && mt && typeof mt.setKeepScreenOn === 'function') {
        Promise.resolve().then(function () { return mt.setKeepScreenOn({ keepScreenOn: !!on }); }).catch(function () {});
      }
    });
  }

  /* ============================================================
   * 状态
   * ============================================================ */
  var S = {
    life: null, summary: null, demo: false, mode: IN_FEED ? 'ai' : 'human',
    speed: 4, weightMode: 'birth', world: 'china', birthYear: 1995, daily: false,
    timer: null, waiting: 'none', pendingChoice: null, pendingCheckpoint: null,
    logLines: [], favorites: [], modalActive: false, modalMode: 'checkpoint',
    reelRaf: 0, reelEndFn: null, demoStart: 0, demoStep: 0, lastStateSent: '', lastStateAt: 0,
    paused: false, auto: false, ff: false, cardDataUrl: null, cardNoteText: '', cardKind: 'life',
    sceneDrawnAge: -99, firstChoiceDone: false
  };
  var SPD_MS = { 1: 2400, 2: 1200, 4: 600, 8: 300, 16: 140 };
  function demoElapsed() { return Date.now() - S.demoStart; }
  function yearDelay() {
    if (S.demo) return demoElapsed() > 13000 ? 35 : 80;
    if (S.ff) return 24;
    return SPD_MS[S.speed] || 600;
  }
  function showGhost(target) {
    var g = $('ghost');
    if (!g) return;
    var r;
    if (target && target.getBoundingClientRect) r = target.getBoundingClientRect();
    else r = { left: (window.innerWidth || 360) * (0.3 + Math.random() * 0.4), top: (window.innerHeight || 640) * (0.4 + Math.random() * 0.3), width: 0, height: 0 };
    g.style.left = (r.left + r.width / 2) + 'px';
    g.style.top = (r.top + r.height / 2) + 'px';
    addClass(g, 'on'); addClass(g, 'press');
    setTimeout(function () { removeClass(g, 'press'); setTimeout(function () { removeClass(g, 'on'); }, 160); }, 110);
  }

  /* ---------- 参考原版：暂停片刻的问题 ---------- */
  function reflectQuestion(life, age) {
    var nm = life.name;
    var pools = {
      5: ['你自己五岁的时候，最理所当然拥有的一样东西是什么？现在还拥有吗？', '五岁的' + nm + '，现在最需要的是什么？', '如果让五岁的你许一个愿望，会是什么？'],
      15: ['你自己十五岁的时候，觉得学校是什么样的地方？', '如果现在的你能对十五岁的自己说一句话，你会说什么？', '十五岁的' + nm + '最大的烦恼会是什么？'],
      30: ['你自己的三十岁过得怎么样？或者你希望它是什么样子？', '三十岁的' + nm + '最近最常烦恼的是什么？', '在你自己的人生中，是谁撑住了你？'],
      50: ['在你自己的人生里，什么事还不算太晚？', '五十岁的' + nm + '最珍惜的时光是什么时候？', '如果' + nm + '是你的邻居，你想和对方聊些什么？'],
      70: ['在只有一次的人生里，' + nm + '最珍惜的是什么？', '那你自己呢？你希望别人记得你是什么样的人？', nm + '想对年轻时的自己说什么呢？']
    };
    var arr = pools[age] || pools[30];
    return arr[(life.seed + age) % arr.length];
  }

  /* ---------- 参考原版：出生概率图 + 全部统计 ---------- */
  function distData() {
    var rows = [], total = 0, i;
    var provs = window.LIFE_CHINA.provinces;
    for (i = 0; i < provs.length; i++) {
      var p = provs[i]; var w = p.pop * p.birth;
      rows.push({ name: p.name, w: w, pct: 0, life: p.life, gdp: Math.round(p.gdp) });
      total += w;
    }
    for (i = 0; i < rows.length; i++) rows[i].pct = rows[i].w / total * 100;
    rows.sort(function (a, b) { return b.w - a.w; });
    return rows;
  }
  function buildDist() {
    var box = $('distBars'); if (!box) return;
    var rows = distData();
    box.innerHTML = '';
    var top = rows.slice(0, 5);
    var rest = 0;
    for (var i = 5; i < rows.length; i++) rest += rows[i].pct;
    var max = top[0].pct;
    for (var k = 0; k < top.length; k++) addDistRow(box, top[k].name, top[k].pct, top[k].pct / max, false);
    addDistRow(box, '其余 26 个地区', rest, rest / max, true);
    $('distSub').textContent = '按 31 个地区每年新生儿数估算';
  }
  function addDistRow(box, name, pct, ratio, rest) {
    var row = elCreate('div', 'distRow' + (rest ? ' rest' : ''));
    row.appendChild(elCreate('span', 'dn', name));
    var bar = elCreate('span', 'db');
    var inBar = document.createElement('i');
    inBar.style.width = Math.max(3, Math.min(100, ratio * 100)) + '%';
    bar.appendChild(inBar); row.appendChild(bar);
    row.appendChild(elCreate('span', 'dp', pct.toFixed(1) + '%'));
    box.appendChild(row);
  }
  function openStatsSheet() {
    var rows = distData();
    $('statsTitle').textContent = '31 个地区 · 出生统计';
    $('statsSub').textContent = '按人口 × 出生率估算新生儿占比，并列出平均预期寿命（近似值）';
    var list = $('statsList'); list.innerHTML = '';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var item = elCreate('div', 'statsItem');
      item.appendChild(elCreate('span', 'siName', r.name));
      var bar = elCreate('span', 'siBar');
      var inBar = document.createElement('i');
      inBar.style.width = Math.max(2, Math.min(100, r.pct / rows[0].pct * 100)) + '%';
      bar.appendChild(inBar); item.appendChild(bar);
      item.appendChild(elCreate('span', 'siVal', '占比 ' + r.pct.toFixed(1) + '% · 寿命' + r.life + '岁'));
      list.appendChild(item);
    }
    removeClass($('statsSheet'), 'hidden');
  }
  function closeStatsSheet() { addClass($('statsSheet'), 'hidden'); }

  /* ---------- 参考原版：追思馆（本机活过的人生） ---------- */
  function drawMemCardCanvas(cv, rec) {
    var ctx = cv.getContext('2d');
    var W = cv.width, H = cv.height;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#e8e0cd'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#cfd8c9'; ctx.fillRect(0, Math.floor(H * 0.62), W, H);
    ctx.fillStyle = '#f2d17a'; ctx.fillRect(W - 42, 10, 16, 16);
    var s = Math.max(2, Math.floor(H / 30));
    var mood = rec.happy >= 68 ? 1 : (rec.happy >= 48 ? 0 : -1);
    drawPixelPerson(ctx, W * 0.34, H - 6, s, { kind: 'male', cloth: '#3b6ea6', mood: mood });
    drawPixelPerson(ctx, W * 0.56, H - 6, s, { kind: 'female', cloth: '#8b1836', mood: 1 });
    if (rec.kids > 0) drawPixelPerson(ctx, W * 0.74, H - 4, s, { kind: 'child', cloth: '#c58b2a', mood: 1 });
  }
  function renderMemorial() {
    var wrap = $('memorial'), list = $('memList');
    if (!wrap || !list) return;
    if (!records.records.length) { addClass(wrap, 'hidden'); return; }
    removeClass(wrap, 'hidden');
    $('memCount').textContent = '共 ' + records.lives + ' 段 · 仅保存在本机';
    list.innerHTML = '';
    var recs = records.records.slice().reverse();
    for (var i = 0; i < Math.min(10, recs.length); i++) {
      var r = recs[i];
      var card = elCreate('div', 'memCard');
      var cv = document.createElement('canvas'); cv.width = 260; cv.height = 108;
      try { drawMemCardCanvas(cv, r); } catch (e) {}
      card.appendChild(cv);
      card.appendChild(elCreate('div', 'mn', (r.flag === '🇨🇳' ? '🏮 ' : (r.flag || '') + ' ') + (r.name || '—')));
      card.appendChild(elCreate('div', 'md', (r.place || r.country || '') + ' · 享年 ' + r.age + ' 岁'));
      card.appendChild(elCreate('div', 'ml', r.line || (r.job || '')));
      card.appendChild(elCreate('div', 'mline'));
      list.appendChild(card);
    }
  }

  var toastTimer = 0;
  function showToast(msg) {
    var t = $('toast'); if (!t) return;
    t.textContent = msg; addClass(t, 'on');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { removeClass(t, 'on'); toastTimer = 0; }, 1500);
  }

  /* ============================================================
   * 屏幕切换
   * ============================================================ */
  var SCREENS = ['intro', 'birthScreen', 'game', 'end'];
  function showScreen(name) {
    for (var i = 0; i < SCREENS.length; i++) {
      var el = $(SCREENS[i]);
      if (SCREENS[i] === name) addClass(el, 'on'); else removeClass(el, 'on');
    }
    if (name === 'end') $('end').scrollTop = 0;
    if (name === 'game') $('gameScroll').scrollTop = 0;
  }

  /* ============================================================
   * 开场
   * ============================================================ */
  function drawStars() {
    var box = $('stars');
    if (!box) return;
    var html = '';
    for (var i = 0; i < 30; i++) {
      var x = (i * 37 + 13) % 100, y = (i * 53 + 7) % 100;
      var s = 2 + (i % 2) * 2;
      html += '<span class="star" style="left:' + x + '%;top:' + y + '%;width:' + s + 'px;height:' + s + 'px"></span>';
    }
    box.innerHTML = html;
  }
  function startCounters() {
    /* 中国：每年约 900 万新生儿、约 1110 万离世（近似值） */
    var BIRTHS_PER_SEC = 9020000 / 365 / 86400;
    var DEATHS_PER_SEC = 11100000 / 365 / 86400;
    function tick() {
      var now = new Date();
      var dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      var sec = (now.getTime() - dayStart.getTime()) / 1000;
      var b = Math.max(0, Math.floor(sec * BIRTHS_PER_SEC));
      var d = Math.max(0, Math.floor(sec * DEATHS_PER_SEC));
      if ($('bornCnt')) $('bornCnt').textContent = b.toLocaleString ? b.toLocaleString('en-US') : String(b);
      if ($('deadCnt')) $('deadCnt').textContent = d.toLocaleString ? d.toLocaleString('en-US') : String(d);
    }
    tick(); setInterval(tick, 600);
  }
  function refreshIntroRecords() {
    var el = $('introRecords'); if (!el) return;
    if (records.lives > 0) { el.textContent = '你已经活过 ' + records.lives + ' 段人生 · 最长寿 ' + records.bestAge + ' 岁'; removeClass(el, 'hidden'); }
    else addClass(el, 'hidden');
    renderMemorial();
  }
  function dateSeed() {
    var d = new Date();
    var s = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
    return (s * 2654435761) >>> 0;
  }
  function bindIntro() {
    var eras = document.querySelectorAll('.eraBtn');
    for (var i = 0; i < eras.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          S.birthYear = Number(btn.getAttribute('data-year')) || 1995;
          for (var j = 0; j < eras.length; j++) { if (eras[j] === btn) addClass(eras[j], 'on'); else removeClass(eras[j], 'on'); }
        });
      })(eras[i]);
    }
    $('dailyBtn').addEventListener('click', function () { S.daily = !S.daily; if (S.daily) addClass($('dailyBtn'), 'on'); else removeClass($('dailyBtn'), 'on'); });
    $('distMore').addEventListener('click', function () { openStatsSheet(); });
    $('statsClose').addEventListener('click', function () { closeStatsSheet(); });
    $('statsSheet').addEventListener('click', function (e) { if (e.target === $('statsSheet')) closeStatsSheet(); });
    $('bornBtn').addEventListener('click', function () { if (IN_FEED && feed.mode !== 'human') return; startHumanLife(); });
  }
  function dateSeed() {
    var d = new Date();
    var s = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
    return (s * 2654435761) >>> 0;
  }

  /* ============================================================
   * 像素画工具：场景 / 头像 / 走马灯
   * ============================================================ */
  var PX = {
    skin: '#e8b98f', skinD: '#c98f66', hair: '#1f2330', hairD: '#3a2c24', white: '#f7f4ec', ink: '#16233a',
    good: '#2f7d5b', mid: '#b8862f', bad: '#b23c3c', teal: '#0f766e', maroon: '#8b1836',
    cloth: ['#3b6ea6', '#8b1836', '#4b7a56', '#c58b2a', '#5a5f7a', '#9b5a8f', '#2f6f7a']
  };
  function pxRect(ctx, x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); }

  /* 像素小人：cx 中心，fy 脚底；s 像素单位；带发型/服装/道具/表情变化 */
  function drawPixelPerson(ctx, cx, fy, s, opts) {
    opts = opts || {};
    var kind = opts.kind || 'male';
    var cloth = opts.cloth || PX.cloth[0];
    var mood = opts.mood || 0;
    var hairO = opts.hair || (kind === 'old' ? 'gray' : (kind === 'female' ? 'long' : 'short'));
    if (kind === 'baby') {
      pxRect(ctx, cx - 3 * s, fy - 10 * s, 6 * s, 6 * s, opts.swaddle || '#f2d17a');
      pxRect(ctx, cx - 3 * s, fy - 16 * s, 6 * s, 6 * s, PX.skin);
      pxRect(ctx, cx - 4 * s, fy - 17 * s, 7 * s, 2 * s, PX.hair);
      pxRect(ctx, cx - 2 * s, fy - 5 * s, 2 * s, 5 * s, PX.skinD);
      pxRect(ctx, cx + 1 * s, fy - 5 * s, 2 * s, 5 * s, PX.skinD);
      if (mood > 0) { pxRect(ctx, cx - 2 * s, fy - 12 * s, 1 * s, 1 * s, PX.ink); pxRect(ctx, cx + 1 * s, fy - 12 * s, 1 * s, 1 * s, PX.ink); }
      return;
    }
    var h = kind === 'child' ? 12 : (kind === 'old' ? 16 : 18);
    var wide = kind === 'old' && opts.stout ? 1 : 0;
    // 腿
    pxRect(ctx, cx - (2 + wide) * s, fy - 6 * s, 2 * s, 6 * s, '#26344a');
    pxRect(ctx, cx + (1 + wide) * s, fy - 6 * s, 2 * s, 6 * s, '#26344a');
    // 身体
    pxRect(ctx, cx - (3 + wide) * s, fy - (h - 3) * s, (6 + wide * 2) * s, (h - 9) * s, cloth);
    if (kind === 'female' || opts.skirt) pxRect(ctx, cx - (4 + wide) * s, fy - (h - 7) * s, (8 + wide * 2) * s, (h - 12) * s, opts.skirt || cloth);
    if (opts.apron) pxRect(ctx, cx - 2 * s, fy - (h - 8) * s, 4 * s, 8 * s, '#f6f4ee');
    if (opts.coat) { pxRect(ctx, cx - (4 + wide) * s, fy - (h - 4) * s, (8 + wide * 2) * s, (h - 12) * s, opts.coat); pxRect(ctx, cx - 1 * s, fy - (h - 4) * s, 2 * s, (h - 12) * s, '#dfe8ea'); }
    if (opts.tie) pxRect(ctx, cx - 1 * s, fy - (h - 5) * s, 2 * s, 5 * s, '#8b1836');
    if (kind === 'old') pxRect(ctx, cx - 3 * s, fy - 10 * s, 6 * s, 2 * s, '#d6d1c4');
    // 手
    pxRect(ctx, cx - (4 + wide) * s, fy - (h - 5) * s, 1 * s, 4 * s, PX.skin);
    pxRect(ctx, cx + (3 + wide) * s, fy - (h - 5) * s, 1 * s, 4 * s, PX.skin);
    // 道具：包、拐杖、抱娃
    if (opts.bag === 'brief') pxRect(ctx, cx + (4 + wide) * s, fy - 9 * s, 4 * s, 4 * s, '#5a3d22');
    if (opts.bag === 'backpack') pxRect(ctx, cx - (5 + wide) * s, fy - (h - 6) * s, 2 * s, 7 * s, '#c95a3a');
    if (opts.cane) { pxRect(ctx, cx + (5 + wide) * s, fy - 12 * s, 1 * s, 14 * s, '#6b4a2e'); pxRect(ctx, cx + (4 + wide) * s, fy - 13 * s, 2 * s, 1 * s, '#6b4a2e'); }
    if (opts.baby) { pxRect(ctx, cx - (5 + wide) * s, fy - (h - 8) * s, 4 * s, 5 * s, '#f7e6c4'); pxRect(ctx, cx - (5 + wide) * s, fy - (h - 4) * s, 4 * s, 2 * s, '#d98c8c'); }
    // 头
    pxRect(ctx, cx - 3 * s, fy - (h + 3) * s, 6 * s, 6 * s, PX.skin);
    // 发型
    var hc = hairO === 'gray' ? '#e8e6e0' : PX.hair;
    if (hairO === 'long') { pxRect(ctx, cx - 4 * s, fy - (h + 4) * s, 8 * s, 3 * s, hc); pxRect(ctx, cx - 4 * s, fy - (h + 2) * s, 2 * s, 8 * s, hc); pxRect(ctx, cx + 2 * s, fy - (h + 2) * s, 2 * s, 8 * s, hc); }
    else if (hairO === 'bun') { pxRect(ctx, cx - 3 * s, fy - (h + 4) * s, 6 * s, 3 * s, hc); pxRect(ctx, cx - 1 * s, fy - (h + 6) * s, 3 * s, 2 * s, hc); }
    else if (hairO === 'short') { pxRect(ctx, cx - 3 * s, fy - (h + 4) * s, 6 * s, 2 * s, hc); pxRect(ctx, cx + 1 * s, fy - (h + 2) * s, 2 * s, 2 * s, hc); }
    else if (hairO === 'bald') { pxRect(ctx, cx - 3 * s, fy - (h + 4) * s, 1 * s, 1 * s, PX.skin); }
    else if (hairO === 'gray') { pxRect(ctx, cx - 3 * s, fy - (h + 4) * s, 6 * s, 2 * s, hc); pxRect(ctx, cx - 3 * s, fy - (h + 2) * s, 1 * s, 3 * s, hc); pxRect(ctx, cx + 2 * s, fy - (h + 2) * s, 1 * s, 3 * s, hc); }
    // 帽子
    if (opts.hat === 'cap') { pxRect(ctx, cx - 3 * s, fy - (h + 5) * s, 6 * s, 2 * s, '#8b1836'); pxRect(ctx, cx + 1 * s, fy - (h + 4) * s, 4 * s, 1 * s, '#8b1836'); }
    if (opts.hat === 'helmet') { pxRect(ctx, cx - 4 * s, fy - (h + 5) * s, 8 * s, 3 * s, '#f2c230'); pxRect(ctx, cx - 3 * s, fy - (h + 3) * s, 2 * s, 1 * s, '#e2a01a'); }
    if (opts.hat === 'safety') { pxRect(ctx, cx - 4 * s, fy - (h + 5) * s, 8 * s, 3 * s, '#f2c230'); pxRect(ctx, cx - 3 * s, fy - (h + 2) * s, 6 * s, 1 * s, '#e2a01a'); }
    if (opts.hat === 'grad') { pxRect(ctx, cx - 4 * s, fy - (h + 5) * s, 8 * s, 1 * s, '#16233a'); pxRect(ctx, cx - 2 * s, fy - (h + 4) * s, 4 * s, 1 * s, '#16233a'); }
    // 脸
    var ey = fy - (h + 1) * s;
    pxRect(ctx, cx - 2 * s, ey, 1 * s, 1 * s, PX.ink);
    pxRect(ctx, cx + 1 * s, ey, 1 * s, 1 * s, PX.ink);
    if (opts.glasses) { pxRect(ctx, cx - 2 * s, ey - 1 * s, 1 * s, 2 * s, '#2b3445'); pxRect(ctx, cx + 1 * s, ey - 1 * s, 1 * s, 2 * s, '#2b3445'); pxRect(ctx, cx - 1 * s, ey, 2 * s, 1 * s, '#2b3445'); }
    if (opts.mask) { pxRect(ctx, cx - 3 * s, ey + 1 * s, 6 * s, 2 * s, '#dfe8ea'); }
    else if (mood > 0) { pxRect(ctx, cx - 1 * s, ey + 2 * s, 3 * s, 1 * s, PX.maroon); pxRect(ctx, cx - 2 * s, ey + 1 * s, 1 * s, 1 * s, PX.maroon); pxRect(ctx, cx + 2 * s, ey + 1 * s, 1 * s, 1 * s, PX.maroon); }
    else if (mood < 0) { pxRect(ctx, cx - 1 * s, ey + 2 * s, 3 * s, 1 * s, PX.maroon); pxRect(ctx, cx - 2 * s, ey + 3 * s, 1 * s, 1 * s, PX.maroon); pxRect(ctx, cx + 2 * s, ey + 3 * s, 1 * s, 1 * s, PX.maroon); }
    else { pxRect(ctx, cx - 1 * s, ey + 2 * s, 2 * s, 1 * s, '#7a4b3a'); }
  }

  /* 根据人生状态给出主角装扮 */
  function heroLook(life, mood) {
    var age = life.age, tag = (life.job && life.job.tag) || '';
    var o = { kind: life.gender === 'm' ? 'male' : 'female', cloth: '#2f4a66', mood: mood };
    if (life.flags.married || life.flags.served) o.hair = life.gender === 'm' ? 'short' : 'bun';
    if (life.world === 'china') {
      if (age >= 6 && age <= 17) { o.cloth = '#3b6ea6'; o.hair = life.gender === 'm' ? 'short' : 'long'; if (age >= 16) { o.glasses = life.stats.know > 62; o.bag = 'backpack'; } }
      else if (age >= 18 && age <= 22 && life.flags.inSchool) { o.cloth = '#4b7a56'; o.hair = life.gender === 'm' ? 'short' : 'long'; o.bag = 'backpack'; if (life.flags.uni && age >= 21) o.hat = 'grad'; }
      else if (age >= 18 && age < 60 && !life.retired) {
        if (tag === 'health') { o.coat = '#f6f4ee'; o.cloth = '#5d93cc'; o.mask = true; }
        else if (tag === 'factory') { o.cloth = '#3b6ea6'; o.hat = 'safety'; }
        else if (tag === 'farm') { o.cloth = '#8a7b4a'; o.hat = 'cap'; }
        else if (tag === 'rider') { o.cloth = '#f2c230'; o.hat = 'helmet'; o.bag = 'backpack'; }
        else if (tag === 'shop' || tag === 'service' || tag === 'care') { o.cloth = '#7a8b6a'; o.apron = true; }
        else if (tag === 'gov' || tag === 'state' || tag === 'office' || tag === 'sales') { o.cloth = '#26344a'; o.tie = true; o.bag = 'brief'; }
        else if (tag === 'tech') { o.cloth = '#3b4a6e'; o.glasses = true; o.bag = 'backpack'; }
        else if (tag === 'edu') { o.cloth = '#7a5a8a'; o.glasses = life.stats.know > 55; }
        else { o.cloth = '#4c6b8a'; }
        if (life.flags.married && life.flags.kids > 0 && age <= 40) o.baby = true;
      } else if (life.retired || age >= 60) {
        o.hair = 'gray'; o.cloth = age >= 75 ? '#8a8f99' : '#5a6b80'; o.cane = age >= 75; if (life.flags.married) o.stout = true;
      }
      if (life.flags.served && age >= 18 && age <= 24) { o.cloth = '#4b6b48'; o.hat = 'cap'; }
      if (life.flags.leftBehind && age <= 17) { o.hair = life.gender === 'm' ? 'short' : 'long'; }
    }
    return o;
  }

  function moodValue(life) {
    var h = life.stats.happy, hl = life.stats.health;
    if (hl < 30) return 'sick';
    if (hl < 45 && h < 55) return 'tired';
    if (h >= 82) return 'joy';
    if (h >= 66) return 'happy';
    if (h >= 48) return 'ok';
    return 'sad';
  }
  function moodEmoji(m) {
    return m === 'joy' ? '🤩' : (m === 'happy' ? '😄' : (m === 'ok' ? '🙂' : (m === 'sad' ? '😟' : (m === 'tired' ? '😪' : '🤒'))));
  }
  function moodFace(m) { return (m === 'joy' || m === 'happy') ? 1 : ((m === 'sad' || m === 'tired' || m === 'sick') ? -1 : 0); }

  function stageOf(life) {
    var age = life.age;
    if (age < 4) return 'baby';
    if (age < 13) return 'child';
    if (age < 19) return 'school';
    if (age < 30) return 'youth';
    if (age < 60) return 'work';
    return 'old';
  }

  function drawRegionCue(ctx, life, W, H, horizon, stage) {
    if (life.world !== 'china' || !life.province) return;
    var r = life.province.region2;
    if (r === '东北部') {
      pxRect(ctx, 0, horizon - 8, W, 12, '#f4f6f6');
      for (var i = 0; i < 4; i++) pxRect(ctx, 60 + i * 170, horizon + 16 + (i % 2) * 20, 44, 6, '#eef2f4');
      // 光秃的树
      pxRect(ctx, 620, 118, 8, 54, '#5a4636'); pxRect(ctx, 600, 118, 26, 5, '#5a4636'); pxRect(ctx, 632, 134, 20, 4, '#5a4636');
    } else if (r === '南部') {
      // 棕榈/榕树 + 骑楼
      for (var p = 0; p < 2; p++) {
        var tx = 40 + p * 600;
        pxRect(ctx, tx, 116, 8, 56, '#6b4a2e');
        pxRect(ctx, tx - 18, 98, 44, 14, '#3f8a4f'); pxRect(ctx, tx - 26, 108, 60, 10, '#4b9a5c'); pxRect(ctx, tx + 12, 88, 14, 12, '#3f8a4f');
      }
      if (stage !== 'old') { pxRect(ctx, 90, 78, 130, horizon - 78, '#e8dfd0'); pxRect(ctx, 84, 70, 142, 12, '#8b5a3e'); pxRect(ctx, 100, 122, 110, 8, '#8b5a3e'); for (var c = 0; c < 4; c++) pxRect(ctx, 100 + c * 28, 100, 10, 20, '#7a5a44'); }
    } else if (r === '西部') {
      pxRect(ctx, 0, 96, W, 40, '#9fb39a'); pxRect(ctx, 0, 116, W, 30, '#7f9a80');
      for (var t = 0; t < 7; t++) pxRect(ctx, t * 110 + 20, 108 + (t % 2) * 8, 60, 4, '#b8c9a0');
    } else if (r === '北部') {
      pxRect(ctx, 30, 130, 120, horizon - 130 + 4, '#d8cfc0'); pxRect(ctx, 24, 122, 132, 10, '#8f4a3a');
    } else {
      pxRect(ctx, 0, horizon - 2, W, 8, '#a9c9c0');
      pxRect(ctx, 60, horizon - 4, 90, 3, '#cfe6e0'); pxRect(ctx, 480, horizon - 4, 110, 3, '#cfe6e0');
    }
  }

  function drawScene(life) {
    var cv = $('sceneCanvas');
    if (!cv || !life) return;
    var ctx = cv.getContext('2d');
    var W = cv.width, H = cv.height;
    ctx.imageSmoothingEnabled = false;
    var age = life.age, cn = life.world === 'china';
    var mood = moodFace(moodValue(life));
    var horizon = 170;
    var look = heroLook(life, mood);
    // ---------- 特殊场景覆盖：婚礼 / 医院 / 旅行 / 军营 ----------
    var override = '';
    if (life.flags.married && life.marriedAge != null && age - life.marriedAge <= 1 && age <= 45) override = 'wedding';
    else if (life.flags.hospitalYear != null && age - life.flags.hospitalYear <= 1) override = 'hospital';
    else if (life.flags.travelYear != null && age - life.flags.travelYear <= 1) override = 'travel';
    else if (life.flags.served && age >= 18 && age <= 24) override = 'military';
    if (override === 'wedding') {
      ctx.fillStyle = '#f7e6dc'; ctx.fillRect(0, 0, W, H);
      pxRect(ctx, 0, horizon + 20, W, H - horizon - 20, '#c94f3d');
      pxRect(ctx, 0, horizon + 14, W, 6, '#f3ead9');
      // 拱门与彩带
      pxRect(ctx, 250, 60, 220, 12, '#e7b46c'); pxRect(ctx, 250, 60, 12, 110, '#e7b46c'); pxRect(ctx, 458, 60, 12, 110, '#e7b46c');
      pxRect(ctx, 266, 72, 18, 18, '#d94b5a'); pxRect(ctx, 436, 72, 18, 18, '#f2c46d');
      for (var cc = 0; cc < 5; cc++) { pxRect(ctx, 300 + cc * 36, 86, 16, 10, cc % 2 ? '#f2c46d' : '#d97a8a'); }
      // 新人
      drawPixelPerson(ctx, 330, horizon + 26, 3, { kind: 'male', cloth: '#26344a', mood: 1, tie: true, hair: 'short' });
      drawPixelPerson(ctx, 386, horizon + 26, 3, { kind: 'female', cloth: '#fffaf0', skirt: '#fffaf0', mood: 1, hair: 'bun' });
      // 宾客
      drawPixelPerson(ctx, 160, horizon + 24, 3, { kind: 'male', cloth: '#5a6b80', mood: 1 });
      drawPixelPerson(ctx, 205, horizon + 24, 3, { kind: 'female', cloth: '#b25a8d', mood: 1 });
      drawPixelPerson(ctx, 530, horizon + 24, 3, { kind: 'old', cloth: '#8a8f99', mood: 1, hair: 'gray', cane: true });
      // 囍字牌
      pxRect(ctx, 440, 110, 26, 26, '#d94b3d'); pxRect(ctx, 448, 116, 10, 14, '#f6d17a');
    } else if (override === 'hospital') {
      ctx.fillStyle = '#eef1f0'; ctx.fillRect(0, 0, W, H);
      pxRect(ctx, 0, horizon + 20, W, H - horizon - 20, '#d9e0dd');
      // 窗与帘子
      pxRect(ctx, 470, 34, 170, 96, '#cfe3f2'); pxRect(ctx, 552, 34, 6, 96, '#f6f4ee'); pxRect(ctx, 470, 78, 170, 6, '#f6f4ee');
      pxRect(ctx, 60, 30, 150, 110, '#e4eceb'); pxRect(ctx, 130, 30, 8, 110, '#c9d8d6');
      // 病床
      pxRect(ctx, 210, 146, 260, 14, '#f6f4ee'); pxRect(ctx, 210, 160, 12, 28, '#b9c4c0'); pxRect(ctx, 458, 160, 12, 28, '#b9c4c0');
      pxRect(ctx, 220, 120, 240, 28, '#dfe8ea'); pxRect(ctx, 238, 104, 46, 22, '#f6f4ee');
      // 躺着的人
      pxRect(ctx, 260, 112, 150, 22, '#8fb3c9'); pxRect(ctx, 240, 106, 30, 28, '#e8b98f'); pxRect(ctx, 238, 102, 32, 10, '#1f2330');
      // 输液架
      pxRect(ctx, 500, 70, 4, 120, '#7d8490'); pxRect(ctx, 492, 70, 20, 4, '#7d8490'); pxRect(ctx, 508, 76, 12, 20, '#cfe3f2');
      // 陪护的人
      drawPixelPerson(ctx, 150, horizon + 26, 3, { kind: life.gender === 'm' ? 'female' : 'male', cloth: '#5a6b80', mood: -1, hair: 'short' });
      // 心电监护线
      pxRect(ctx, 340, 68, 70, 40, '#26344a'); pxRect(ctx, 346, 78, 8, 2, '#7be08a'); pxRect(ctx, 354, 74, 6, 8, '#7be08a'); pxRect(ctx, 360, 78, 10, 2, '#7be08a');
    } else if (override === 'travel') {
      ctx.fillStyle = '#c6dfe8'; ctx.fillRect(0, 0, W, H);
      pxRect(ctx, 0, 140, W, 30, '#7fa8c9'); pxRect(ctx, 0, horizon, W, H - horizon, '#e8d7a8');
      // 山 / 海 / 太阳
      pxRect(ctx, W - 120, 30, 36, 36, '#f2d17a'); pxRect(ctx, W - 130, 40, 56, 16, '#f2d17a');
      pxRect(ctx, 40, 110, 180, 40, '#9fb39a'); pxRect(ctx, 110, 84, 130, 40, '#8ba48a');
      for (var wt = 0; wt < 10; wt++) pxRect(ctx, wt * 76, 160 + (wt % 2) * 4, 48, 4, '#f6f4ee');
      // 旅行者 + 行李箱
      drawPixelPerson(ctx, 340, horizon + 26, 3, look);
      pxRect(ctx, 370, 150, 26, 34, '#c58b2a'); pxRect(ctx, 374, 146, 18, 6, '#8b6a2a'); pxRect(ctx, 376, 184, 6, 6, '#26344a'); pxRect(ctx, 388, 184, 6, 6, '#26344a');
      // 相机/椰树
      pxRect(ctx, 70, 120, 10, 50, '#6b4a2e'); pxRect(ctx, 44, 100, 62, 18, '#4b9a5c'); pxRect(ctx, 58, 88, 34, 14, '#5fb06e');
    } else if (override === 'military') {
      ctx.fillStyle = '#cfe3ea'; ctx.fillRect(0, 0, W, H);
      pxRect(ctx, 0, horizon, W, H - horizon, '#9fb37c');
      pxRect(ctx, 0, horizon + 34, W, H - horizon - 34, '#b7c48e');
      pxRect(ctx, 120, 56, 4, 114, '#5a5f6a'); pxRect(ctx, 124, 58, 46, 28, '#c04a32');
      pxRect(ctx, 560, 120, 20, 50, '#8a8578'); pxRect(ctx, 540, 132, 60, 26, '#a8a395');
      drawPixelPerson(ctx, 300, horizon + 26, 3, { kind: life.gender === 'm' ? 'male' : 'female', cloth: '#4b6b48', mood: 0, hat: 'cap', hair: life.gender === 'm' ? 'short' : 'bun' });
      drawPixelPerson(ctx, 360, horizon + 26, 3, { kind: 'male', cloth: '#4b6b48', mood: 0, hat: 'cap' });
      drawPixelPerson(ctx, 420, horizon + 26, 3, { kind: 'male', cloth: '#4b6b48', mood: 0, hat: 'cap' });
      // 训练障碍
      pxRect(ctx, 470, 130, 80, 8, '#7a6b4a'); pxRect(ctx, 478, 138, 6, 30, '#7a6b4a'); pxRect(ctx, 536, 138, 6, 30, '#7a6b4a');
    } else {
      var stage = stageOf(life);
      var urban = life.family && life.family.urban;
      var sky = ctx.createLinearGradient(0, 0, 0, H);
      if (stage === 'baby' || stage === 'child' || stage === 'school') { sky.addColorStop(0, '#c6dfe8'); sky.addColorStop(1, '#eef6f4'); }
      else if (stage === 'youth' || stage === 'work') { sky.addColorStop(0, '#c2d8e4'); sky.addColorStop(1, '#f3ead6'); }
      else { sky.addColorStop(0, '#e8c9a0'); sky.addColorStop(0.6, '#f3dcb4'); sky.addColorStop(1, '#f7efe0'); }
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
      pxRect(ctx, W - 104, 26, 28, 28, stage === 'old' ? '#e6a44e' : '#f2d17a');
      pxRect(ctx, W - 112, 32, 44, 16, stage === 'old' ? '#e6a44e' : '#f2d17a');
      var clouds = [[70, 30, 1], [300, 22, 0.8], [520, 40, 0.7]];
      for (var ci = 0; ci < clouds.length; ci++) { var c = clouds[ci]; pxRect(ctx, c[0] * c[2], c[1], 40 * c[2], 8, '#ffffff'); pxRect(ctx, (c[0] + 10) * c[2], c[1] - 8, 20 * c[2], 8, '#ffffff'); pxRect(ctx, (c[0] + 26) * c[2], c[1] + 8, 24 * c[2], 6, '#ffffff'); }
      if (stage === 'baby') {
        pxRect(ctx, 0, horizon, W, H - horizon, '#9fb37c'); pxRect(ctx, 0, horizon + 28, W, H - horizon - 28, '#b7c48e');
        drawRegionCue(ctx, life, W, H, horizon, stage);
        var hx = urban ? 90 : 120;
        if (urban) { pxRect(ctx, hx, 62, 150, horizon - 62, '#e6dcc8'); pxRect(ctx, hx + 8, 50, 134, 14, '#8b5a46'); for (var r = 0; r < 4; r++) for (var cc2 = 0; cc2 < 4; cc2++) pxRect(ctx, hx + 16 + cc2 * 32, 78 + r * 24, 16, 14, '#8db4d6'); }
        else { pxRect(ctx, hx, 100, 150, horizon - 100, '#efe6d4'); pxRect(ctx, hx - 10, 86, 170, 16, '#8b4a34'); for (var r2 = 0; r2 < 2; r2++) for (var cc3 = 0; cc3 < 3; cc3++) pxRect(ctx, hx + 18 + cc3 * 44, 120 + r2 * 28, 22, 16, '#8db4d6'); pxRect(ctx, hx + 62, 148, 26, 22, '#7a4b2e'); }
        pxRect(ctx, 300, 118, 10, 52, '#6b4a2e'); pxRect(ctx, 284, 92, 42, 30, '#5c8a56'); pxRect(ctx, 290, 82, 30, 14, '#6fa066');
        drawPixelPerson(ctx, 380, horizon + 26, 3, { kind: 'male', cloth: '#3b6ea6', mood: mood });
        drawPixelPerson(ctx, 430, horizon + 26, 3, { kind: 'female', cloth: '#8b1836', mood: mood, hair: 'bun' });
        drawPixelPerson(ctx, 466, horizon + 34, 3, { kind: 'male', cloth: '#3b6ea6', mood: mood, baby: true });
        if (life.family && life.family.siblings > 0) drawPixelPerson(ctx, 510, horizon + 30, 3, { kind: 'child', cloth: '#4b7a56', mood: 1 });
      } else if (stage === 'child' || stage === 'school') {
        pxRect(ctx, 0, horizon, W, 26, '#b8b2a2'); pxRect(ctx, 0, horizon + 26, W, H - horizon - 26, '#8f949a');
        for (var d = 20; d < W; d += 70) pxRect(ctx, d, horizon + 46, 34, 5, '#f6f4ee');
        drawRegionCue(ctx, life, W, H, horizon, stage);
        pxRect(ctx, 120, 86, 220, horizon - 86, '#f3ead9'); pxRect(ctx, 110, 74, 240, 16, '#8b5a46');
        for (var rr = 0; rr < 3; rr++) for (var c3 = 0; c3 < 5; c3++) pxRect(ctx, 138 + c3 * 40, 100 + rr * 24, 22, 14, '#7fa8c9');
        pxRect(ctx, 214, 148, 32, 22, '#8b4a34');
        pxRect(ctx, 372, 78, 4, 92, '#5a5f6a'); pxRect(ctx, 376, 80, 34, 22, '#c04a32');
        drawPixelPerson(ctx, 470, horizon + 22, 3, { kind: life.gender === 'm' ? 'male' : 'female', cloth: '#3b6ea6', mood: mood, bag: 'backpack', hair: life.gender === 'm' ? 'short' : 'long', hat: life.flags.served ? 'cap' : null });
        drawPixelPerson(ctx, 520, horizon + 22, 3, { kind: 'child', cloth: '#c58b2a', mood: 1 });
        drawPixelPerson(ctx, 560, horizon + 22, 3, { kind: 'child', cloth: '#8b1836', mood: 0 });
        // 书堆（中学）
        if (age >= 15) { pxRect(ctx, 420, 164, 34, 6, '#8b1836'); pxRect(ctx, 424, 158, 28, 6, '#3b6ea6'); pxRect(ctx, 422, 152, 32, 6, '#f3ead9'); }
      } else if (stage === 'youth' || stage === 'work') {
        var jobName = (life.job && life.job.name) ? life.job.name : '';
        var jtag = life.job ? (life.job.tag || '') : '';
        var env = 'city';
        if (stage === 'youth' && life.flags.uni) env = 'campus';
        else if (stage === 'work' && (jtag === 'gov' || jtag === 'state')) env = 'gov';
        else if (stage === 'work' && jtag === 'tech') env = 'tech';
        else if (stage === 'work' && jtag === 'shop') env = 'shop';
        else if (stage === 'work' && jtag === 'farm') env = 'farm';
        else if (stage === 'work' && jtag === 'factory') env = 'factory';
        else if (stage === 'work' && jtag === 'health') env = 'med';
        else if (stage === 'work' && (jtag === 'edu' || jtag === 'care')) env = 'edu';
        else if (stage === 'work' && jtag === 'rider') env = 'rider';
        else if (stage === 'work' && jtag === 'sales') env = 'sales';
        else if (stage === 'work' && life.flags.business) env = 'shop';
        drawRegionCue(ctx, life, W, H, horizon, stage);
        if (env === 'campus') {
          pxRect(ctx, 130, 86, 260, horizon - 78, '#efe6d4'); pxRect(ctx, 118, 74, 284, 16, '#8b1836');
          for (var uc = 0; uc < 8; uc++) pxRect(ctx, 134 + uc * 32, 92, 12, horizon - 92, '#f6f1e6');
          pxRect(ctx, 236, 126, 48, 46, '#8b4a34'); pxRect(ctx, 350, 58, 4, 72, '#5a5f6a'); pxRect(ctx, 354, 60, 34, 22, '#c04a32');
          pxRect(ctx, 30, 100, 80, horizon - 92, '#a8c0d6'); pxRect(ctx, 540, 96, 80, horizon - 88, '#b7c9da');
        } else if (env === 'med') {
          pxRect(ctx, 150, 62, 240, horizon - 54, '#f2ede2'); pxRect(ctx, 140, 50, 260, 16, '#b23c3c');
          pxRect(ctx, 250, 82, 36, 12, '#b23c3c'); pxRect(ctx, 262, 70, 12, 36, '#b23c3c');
          for (var mw = 0; mw < 4; mw++) { pxRect(ctx, 158 + mw * 56, 108, 22, 18, '#a8cfe0'); pxRect(ctx, 158 + mw * 56, 138, 22, 18, '#a8cfe0'); }
          pxRect(ctx, 60, 110, 66, horizon - 102, '#a8c0d6'); pxRect(ctx, 500, 104, 74, horizon - 96, '#b7c9da');
          pxRect(ctx, 420, 148, 54, 24, '#f6f4ee'); pxRect(ctx, 430, 156, 12, 6, '#b23c3c'); pxRect(ctx, 438, 150, 6, 18, '#b23c3c');
        } else if (env === 'edu') {
          pxRect(ctx, 150, 84, 230, horizon - 76, '#f3ead9'); pxRect(ctx, 140, 72, 250, 16, '#8b5a46');
          for (var er = 0; er < 3; er++) for (var ec = 0; ec < 5; ec++) pxRect(ctx, 164 + ec * 40, 96 + er * 24, 22, 14, '#7fa8c9');
          pxRect(ctx, 250, 142, 30, 20, '#8b4a34'); pxRect(ctx, 376, 74, 4, 90, '#5a5f6a'); pxRect(ctx, 380, 76, 30, 20, '#c04a32');
          pxRect(ctx, 52, 120, 60, horizon - 112, '#a8c0d6');
        } else if (env === 'rider') {
          var buildR = [[0, 90, 80, '#a8c0d6'], [90, 120, 90, '#b7c9da'], [190, 100, 70, '#8ea9c4'], [270, 130, 100, '#b7c9da'], [380, 96, 80, '#a8c0d6'], [470, 116, 90, '#91acc8'], [570, 92, 90, '#b7c9da']];
          for (var rb = 0; rb < buildR.length; rb++) { var bb = buildR[rb]; pxRect(ctx, bb[0], bb[1], bb[2], horizon - bb[1] + 8, bb[3]); for (var rwy = bb[1] + 12; rwy < horizon - 8; rwy += 20) for (var rwx = bb[0] + 10; rwx < bb[0] + bb[2] - 12; rwx += 18) pxRect(ctx, rwx, rwy, 9, 9, '#e8f0f6'); }
          pxRect(ctx, 372, 138, 14, 14, '#f2c230'); pxRect(ctx, 356, 150, 56, 6, '#26344a'); pxRect(ctx, 362, 142, 6, 12, '#26344a'); pxRect(ctx, 400, 142, 6, 12, '#26344a');
        } else if (env === 'sales') {
          pxRect(ctx, 110, 74, 220, horizon - 66, '#e8dfd0'); pxRect(ctx, 100, 62, 240, 14, '#0f766e');
          pxRect(ctx, 130, 94, 180, 36, '#d7e7ee'); pxRect(ctx, 140, 104, 60, 10, '#0f766e'); pxRect(ctx, 210, 104, 80, 10, '#8b1836');
          pxRect(ctx, 360, 72, 180, horizon - 64, '#b7c9da');
          for (var sr = 0; sr < 4; sr++) for (var sc = 0; sc < 5; sc++) pxRect(ctx, 372 + sc * 32, 86 + sr * 20, 16, 12, '#e8f0f6');
        } else if (env === 'gov') {
          pxRect(ctx, 120, 78, 300, horizon - 70, '#e8dfd0'); pxRect(ctx, 110, 68, 320, 14, '#8b1836');
          for (var gc = 0; gc < 6; gc++) pxRect(ctx, 140 + gc * 48, 96, 16, horizon - 96, '#f6f1e6');
          pxRect(ctx, 136, 96, 268, 8, '#c9b89a'); pxRect(ctx, 250, 128, 40, 42, '#7a4b2e');
          pxRect(ctx, 352, 60, 4, 70, '#5a5f6a'); pxRect(ctx, 356, 62, 30, 20, '#c04a32');
        } else if (env === 'tech') {
          pxRect(ctx, 160, 34, 170, horizon - 26, '#5d7a99'); pxRect(ctx, 340, 62, 130, horizon - 54, '#7f9bb8');
          for (var ty = 46; ty < horizon - 12; ty += 16) for (var tx = 170; tx < 322; tx += 18) pxRect(ctx, tx, ty, 10, 9, (tx + ty) % 4 === 0 ? '#ffe08a' : '#cfe3f2');
          pxRect(ctx, 348, 74, 46, 10, '#8b1836'); pxRect(ctx, 400, 74, 56, 10, '#0f766e');
        } else if (env === 'shop') {
          pxRect(ctx, 150, 92, 220, horizon - 84, '#efe6d4'); pxRect(ctx, 140, 80, 240, 16, '#8b1836');
          for (var aw = 0; aw < 8; aw++) pxRect(ctx, 144 + aw * 29, 80, 14, 16, aw % 2 ? '#f3ead9' : '#8b1836');
          pxRect(ctx, 168, 118, 70, 52, '#a8cfe0'); pxRect(ctx, 258, 126, 44, 44, '#8b4a34'); pxRect(ctx, 316, 108, 34, 24, '#c58b2a');
        } else if (env === 'farm') {
          pxRect(ctx, 0, horizon - 8, W, 18, '#c2b56c');
          for (var fur = 10; fur < W; fur += 34) pxRect(ctx, fur, horizon - 6, 18, 6, '#a89a54');
          pxRect(ctx, 120, 108, 110, 56, '#e8dfc9'); pxRect(ctx, 108, 96, 134, 14, '#7a4b2e'); pxRect(ctx, 160, 136, 26, 28, '#6b4a2e');
        } else if (env === 'factory') {
          pxRect(ctx, 130, 96, 260, horizon - 88, '#b7b2a4'); pxRect(ctx, 130, 86, 260, 12, '#8a8578');
          for (var fw = 0; fw < 7; fw++) pxRect(ctx, 150 + fw * 32, 112, 18, 16, '#e8f0f6');
          pxRect(ctx, 330, 40, 22, 60, '#8a8578'); pxRect(ctx, 284, 52, 18, 48, '#9a9588');
        } else {
          var builds = [[10, 84, 64, '#a8c0d6'], [86, 56, 74, '#8ea9c4'], [172, 98, 56, '#b7c9da'], [240, 44, 84, '#7f9bb8'], [336, 90, 60, '#a8c0d6'], [410, 64, 70, '#91acc8'], [492, 100, 54, '#b7c9da'], [560, 50, 74, '#84a0bc'], [646, 92, 64, '#a3bcd3']];
          for (var bi = 0; bi < builds.length; bi++) { var b2 = builds[bi]; pxRect(ctx, b2[0], b2[1], b2[2], horizon - b2[1] + 10, b2[3]); for (var wy = b2[1] + 10; wy < horizon - 8; wy += 18) for (var wx = b2[0] + 8; wx < b2[0] + b2[2] - 10; wx += 16) if ((wx + wy + bi) % 3 !== 0) pxRect(ctx, wx, wy, 8, 9, '#e8f0f6'); }
        }
        pxRect(ctx, 0, horizon + 8, W, 22, '#b8b2a2'); pxRect(ctx, 0, horizon + 30, W, H - horizon - 30, '#8f949a');
        for (var d2 = 20; d2 < W; d2 += 76) pxRect(ctx, d2, horizon + 50, 36, 5, '#f6f4ee');
        var x0 = 320;
        drawPixelPerson(ctx, x0, horizon + 24, 3, look);
        if (!life.job && life.flags.uni) pxRect(ctx, x0 + 14, horizon + 2, 14, 12, '#8b4a34');
        if (life.flags.married && stage === 'work') {
          drawPixelPerson(ctx, 400, horizon + 24, 3, { kind: life.gender === 'm' ? 'female' : 'male', cloth: '#8b1836', mood: 1, hair: 'bun' });
          if (life.flags.kids > 0) drawPixelPerson(ctx, 444, horizon + 30, 3, { kind: 'child', cloth: '#c58b2a', mood: 1 });
          if (life.flags.kids > 1) drawPixelPerson(ctx, 482, horizon + 30, 3, { kind: 'child', cloth: '#4b7a56', mood: 1 });
        }
        pxRect(ctx, 660, 140, 8, 32, '#6b4a2e'); pxRect(ctx, 648, 118, 32, 26, '#5c8a56');
      } else {
        pxRect(ctx, 0, horizon, W, H - horizon, '#a9b98a'); pxRect(ctx, 0, horizon + 30, W, H - horizon - 30, '#b8c496');
        drawRegionCue(ctx, life, W, H, horizon, 'old');
        pxRect(ctx, 70, 40, 34, 34, '#e6a44e'); pxRect(ctx, 62, 48, 50, 18, '#e6a44e');
        pxRect(ctx, 150, 106, 16, 64, '#6b4a2e'); pxRect(ctx, 110, 60, 96, 56, '#5c8a56'); pxRect(ctx, 126, 44, 64, 22, '#6fa066');
        pxRect(ctx, 430, 158, 90, 8, '#7a4b2e'); pxRect(ctx, 436, 166, 6, 12, '#7a4b2e'); pxRect(ctx, 508, 166, 6, 12, '#7a4b2e');
        drawPixelPerson(ctx, 470, horizon + 12, 3, look);
        if (life.flags.married) drawPixelPerson(ctx, 522, horizon + 12, 3, { kind: 'female', cloth: '#8b1836', mood: 1, hair: 'gray', cane: age >= 80 });
        if (life.flags.kids > 0) drawPixelPerson(ctx, 574, horizon + 18, 3, { kind: 'child', cloth: '#c58b2a', mood: 1 });
        // 广场舞/收音机
        pxRect(ctx, 640, 152, 24, 14, '#5a6b80');
        pxRect(ctx, 60, 188, 6, 10, '#c04a32'); pxRect(ctx, 74, 190, 6, 8, '#e2a13a'); pxRect(ctx, 620, 184, 6, 14, '#c04a32');
      }
    }
    pxRect(ctx, 0, 0, W, 4, 'rgba(22,35,58,0.08)');
  }

  function drawPixelAvatar(cv, person, mood) {
    if (!cv) return;
    var ctx = cv.getContext('2d');
    var W = cv.width, H = cv.height;
    ctx.imageSmoothingEnabled = false;
    pxRect(ctx, 0, 0, W, H, '#efece3');
    // 背景格
    for (var y = 0; y < H; y += 12) for (var x = 0; x < W; x += 12) if (((x + y) / 12) % 2 === 0) pxRect(ctx, x, y, 12, 12, '#e7e3d8');
    var s = Math.floor(W / 26);
    var cx = W / 2, fy = H - 12;
    drawPixelPerson(ctx, cx, fy, s, { kind: person.kind || 'male', cloth: person.cloth || '#3b6ea6', mood: mood });
  }

  /* ============================================================
   * 出生登记
   * ============================================================ */
  function birthInfo(life) {
    var c = life.country, fam = life.family;
    var sex = life.gender === 'm' ? '男性' : '女性';
    var place, city, story, teal, no;
    var tierIdx = { '贫困': 1, '温饱': 2, '普通': 3, '小康': 4, '中产': 4, '富裕': 5 }[fam.tier] || 3;
    if (life.world === 'china') {
      var prov = life.province;
      var cnCity = (life.city && life.city !== prov.name ? prov.name + ' · ' + life.city : prov.name) + ' · ' + (life.placeType || (fam.urban ? '城市' : '农村'));
      city = cnCity;
      var sibTxt = '';
      if (!fam.onlyChild && fam.sibList && fam.sibList.length) {
        var cntMap = {};
        for (var si = 0; si < fam.sibList.length; si++) cntMap[fam.sibList[si]] = (cntMap[fam.sibList[si]] || 0) + 1;
        var parts = [];
        for (var key in cntMap) if (Object.prototype.hasOwnProperty.call(cntMap, key)) parts.push((cntMap[key] > 1 ? cntMap[key] + '个' : '一个') + key);
        sibTxt = '家里还有' + parts.join('、') + '。';
      } else if (fam.onlyChild) sibTxt = '你是家里的独生子女。';
      var homeTxt = fam.urban
        ? (fam.tier === '贫困' || fam.tier === '温饱' ? '一家人挤在租来的小屋里' : '家里在城里有自己的房子')
        : (fam.tier === '富裕' || fam.tier === '中产' ? '老家有自建的小楼' : '家里住着自建的老屋');
      story = life.birthYear + '年，你出生在' + prov.name + (life.city && life.city !== prov.name ? '·' + life.city : '') + '的' + (life.placeType || (fam.urban ? '城市' : '农村')) + '，一个' + fam.tier + '家庭，是个' + (life.gender === 'm' ? '男孩' : '女孩') + '。' + sibTxt + homeTxt + '，父亲' + (fam.fatherJob ? '是' + fam.fatherJob : '在外劳作') + '，母亲' + (fam.motherJob ? '是' + fam.motherJob : '操持家务') + '。';
      var pw = prov.pop * prov.birth, tw = 0, pArr = window.LIFE_CHINA.provinces;
      for (var pi = 0; pi < pArr.length; pi++) tw += pArr[pi].pop * pArr[pi].birth;
      var cityShare = Math.max(1, Math.round(pw / tw * 100 * (life.city && life.city !== prov.name ? (prov.cities && prov.cities.length > 1 ? 0.55 / prov.cities.length : 0.6) : 1) * 100) / 100);
      teal = '此刻出生的婴儿中，约 ' + Math.round(pw / tw * 100) + '% 落在' + prov.name + '，约 ' + Math.round(pw / tw * 100 * (life.city && life.city !== prov.name ? 0.6 : 1)) + '% 落在' + (life.city || prov.name) + '。这里属于' + (life.region2 || '东部') + '，平均预期寿命约 ' + prov.life + ' 岁。全国约有一半的婴儿出生在农村。';
      no = 'No. 14-' + prov.name.slice(0, 2) + '-' + life.birthYear + '-' + (100000 + (life.seed % 900000));
      place = '31 个地区抽样';
    } else {
      city = c.name + (fam.urban ? ' · 城市' : ' · 乡村');
      story = '你出生在' + c.name + '的一个' + fam.tier + '家庭，是个' + (life.gender === 'm' ? '男孩' : '女孩') + '。' + fam.tierDesc + '，家在' + (fam.urban ? '城市' : '乡村') + '。';
      teal = '这里的人均预期寿命约 ' + c.life + ' 岁，5 岁以下儿童死亡率约 ' + (c.infant * 1.25).toFixed(1) + '‰，人均 GDP（PPP）约 US$' + Math.round(c.gdp).toLocaleString('en-US') + '。';
      no = 'No. ' + c.code + '-' + life.birthYear + '-' + (100000 + (life.seed % 900000));
      place = c.name;
    }
    return {
      sex: sex, place: place, city: city, tierIdx: tierIdx, tier: fam.tier,
      hukou: life.world === 'china' ? (fam.urban ? '城镇户口' : '农村户口') + (fam.onlyChild ? ' · 独生子女' : ' · 有兄弟姐妹') : (fam.urban ? '城市' : '乡村'),
      jobs: '母亲：' + fam.motherJob + ' · 父亲：' + fam.fatherJob,
      life: life.world === 'china' ? (life.province.life + ' 岁') : (c.life + ' 岁'),
      mort: life.world === 'china' ? '约 ' + (c.infant * 1.25 / 10).toFixed(1) + '%' : '约 ' + (c.infant * 1.25 / 10).toFixed(1) + '%',
      story: story, teal: teal, no: no, mapLbl: (life.world === 'china' ? life.province.name : c.name) + ' 在地图上的位置'
    };
  }

  function drawBirthMap(life) {
    var cv = $('birthMap'); if (!cv) return;
    var ctx = cv.getContext('2d');
    var W = cv.width, H = cv.height;
    ctx.fillStyle = '#f5f3ec'; ctx.fillRect(0, 0, W, H);
    // 细点阵底
    ctx.fillStyle = '#e8e3d7';
    for (var gy = 6; gy < H; gy += 8) for (var gx = 6; gx < W; gx += 8) ctx.fillRect(gx, gy, 1.5, 1.5);
    // 用点阵拼出陆地形状（像素地图感）
    var blobs = life.world === 'china'
      ? [[0.30, 0.42, 0.16, 0.28], [0.44, 0.34, 0.14, 0.22], [0.58, 0.40, 0.14, 0.26], [0.46, 0.62, 0.16, 0.22], [0.66, 0.56, 0.08, 0.14], [0.16, 0.38, 0.08, 0.18]]
      : [[0.20, 0.50, 0.14, 0.24], [0.32, 0.28, 0.12, 0.16], [0.52, 0.30, 0.16, 0.18], [0.56, 0.56, 0.10, 0.20], [0.74, 0.34, 0.14, 0.16], [0.84, 0.62, 0.08, 0.14]];
    var seen = {};
    for (var y = 8; y < H - 8; y += 6) {
      for (var x = 8; x < W - 8; x += 6) {
        var nx = x / W, ny = y / H, inside = false;
        for (var b = 0; b < blobs.length; b++) {
          var bl = blobs[b];
          var dx = (nx - bl[0]) / bl[2], dy = (ny - bl[1]) / bl[3];
          var wob = 1 + 0.22 * Math.sin(x * 0.05 + b) * Math.cos(y * 0.06 - b);
          if (dx * dx + dy * dy <= wob) { inside = true; break; }
        }
        if (!inside) continue;
        var hash = (x * 31 + y * 17) % 7;
        if (hash === 0) continue;
        ctx.fillStyle = hash < 3 ? '#b8c6c1' : '#a9bbb5';
        ctx.fillRect(x, y, 3, 3);
      }
    }
    // 淡波浪线
    ctx.strokeStyle = 'rgba(15, 118, 110, 0.10)'; ctx.lineWidth = 1;
    for (var w = 0; w < 3; w++) {
      ctx.beginPath();
      for (var wx2 = 0; wx2 <= W; wx2 += 8) {
        var wy2 = H * 0.3 + w * 34 + Math.sin(wx2 * 0.02 + w * 1.3) * 9;
        if (wx2 === 0) ctx.moveTo(wx2, wy2); else ctx.lineTo(wx2, wy2);
      }
      ctx.stroke();
    }
    // 位置 pin
    var p = life.world === 'china' ? provincePin(life.province.name) : [0.58, 0.42];
    var px = Math.round(W * p[0]), py = Math.round(H * p[1]);
    ctx.fillStyle = 'rgba(15, 118, 110, 0.14)';
    ctx.beginPath(); ctx.arc(px, py, 24, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0f766e'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(px, py, 15, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#8b1836'; ctx.fillRect(px - 4, py - 4, 8, 8);
  }
  function provincePin(name) {
    var arr = window.LIFE_CHINA && window.LIFE_CHINA.provinces ? window.LIFE_CHINA.provinces : [];
    for (var i = 0; i < arr.length; i++) if (arr[i].name === name) return arr[i].pin || [0.5, 0.5];
    return [0.5, 0.5];
  }

  function fillBirthScreen(life) {
    var b = birthInfo(life);
    $('birthNo').textContent = b.no;
    $('birthName').textContent = life.name;
    $('birthStory').textContent = b.story;
    $('birthDuration').textContent = '活到平均寿命大约需要几分钟（可随时暂停或加速；中途关掉会保留这一段人生，但不支持重来）。';
    $('bSex').textContent = b.sex;
    $('bPlaceLbl').textContent = '出生地区';
    $('bPlace').textContent = life.world === 'china' ? life.province.name : life.country.name;
    $('bCity').textContent = b.city;
    var dots = $('bTierDots'); dots.innerHTML = '';
    for (var i = 1; i <= 5; i++) { var d = document.createElement('i'); if (i <= b.tierIdx) d.className = 'on'; dots.appendChild(d); }
    $('bTier').textContent = '第' + b.tierIdx + '分位 · ' + b.tier;
    $('bHukou').textContent = b.hukou;
    $('bJobs').textContent = b.jobs;
    $('bLife').textContent = b.life;
    $('bMort').textContent = b.mort;
    $('bMapLbl').textContent = b.mapLbl;
    $('bTeal').textContent = b.teal;
    drawBirthMap(life);
  }

  function bindBirthScreen() {
    $('birthGo').addEventListener('click', function () {
      if (!S.life) return;
      enterGame(S.life);
    });
    $('birthShare').addEventListener('click', function () {
      if (!S.life) return;
      S.cardKind = 'birth';
      try { S.cardDataUrl = buildBirthCardImage(S.life); } catch (e) { return; }
      S.cardNoteText = '我在《人间一趟》里随机投生到了：' + birthInfo(S.life).city + '，' + S.life.birthYear + '年，' + S.life.name + '。如果是你，会想出生在哪里？';
      $('cardImg').src = S.cardDataUrl;
      addClass($('cardOverlay'), 'on');
      updateShareButtons();
    });
  }

  /* ============================================================
   * 人生流程
   * ============================================================ */
  function clearFeed() { $('feed').innerHTML = ''; S.logLines = []; S.favorites = []; }
  function logTimeLabel(age) { return age <= 0 ? '出生' : age + '岁'; }
  function appendLog(age, text, tone, ref) {
    var line = { age: age, text: text, tone: tone || 'neutral', ref: ref || '', fav: false };
    S.logLines.push(line);
    var row = elCreate('div', 'logRow ' + line.tone);
    var ageEl = elCreate('div', 'logAge', logTimeLabel(age));
    var body = elCreate('div', 'logBody');
    body.appendChild(document.createTextNode(text));
    if (ref) { var rf = elCreate('span', 'logRef', ref); body.appendChild(rf); }
    var star = elCreate('button', 'logStar', '☆');
    star.type = 'button';
    star.addEventListener('click', function (ev) {
      ev.stopPropagation();
      line.fav = !line.fav;
      star.textContent = line.fav ? '★' : '☆';
      if (line.fav) addClass(star, 'on'); else removeClass(star, 'on');
      if (line.fav) addClass(row, 'fav'); else removeClass(row, 'fav');
      if (line.fav) { if (S.favorites.length >= 3) { var old = S.favorites.shift(); old.line.fav = false; if (old.star) { old.star.textContent = '☆'; removeClass(old.star, 'on'); removeClass(old.row, 'fav'); } } S.favorites.push({ age: line.age, text: line.text, line: line, star: star, row: row }); showToast(S.favorites.length >= 3 ? '已珍藏（最多保留 3 条）' : '已珍藏这个瞬间 ★'); }
      else { for (var k = S.favorites.length - 1; k >= 0; k--) if (S.favorites[k].line === line) S.favorites.splice(k, 1); showToast('已取消珍藏'); }
    });
    row.appendChild(ageEl); row.appendChild(body); row.appendChild(star);
    var feedEl = $('feed');
    if (feedEl.firstChild) feedEl.insertBefore(row, feedEl.firstChild); else feedEl.appendChild(row);
    while (feedEl.children.length > 140) feedEl.removeChild(feedEl.lastChild);
  }

  function resetGameUI() {
    hideChoice(); hideModal();
    clearFeed();
    S.pendingChoice = null; S.pendingCheckpoint = null; S.waiting = 'none';
    S.summary = null; S.paused = false; S.auto = false; S.ff = false;
    removeClass($('pauseBtn'), 'on'); $('pauseBtn').textContent = '❚❚';
    removeClass($('autoBtn'), 'on'); removeClass($('ffBtn'), 'on');
    S.sceneDrawnAge = -99;
  }

  function startHumanLife() {
    S.firstChoiceDone = false;
    clearTimer(); stopReel(); hideCardOverlay(); resetGameUI();
    S.demo = false; S.mode = 'human';
    var opts = { world: 'china', weightMode: 'birth', birthYear: S.daily ? 1995 : S.birthYear };
    if (S.daily) opts.seed = dateSeed();
    S.life = E.createLife(opts);
    if (!IN_FEED) {
      /* 独立/小红书：先看「出生登记」 */
      fillBirthScreen(S.life);
      showScreen('birthScreen');
    } else {
      S.speed = 16;
      enterGame(S.life);
    }
  }

  function enterGame(life) {
    showScreen('game');
    startLifeDisplay(life);
    keepScreen(true);
    if (IN_FEED) send('activity');
    var delay = IN_FEED ? 90 : 500;
    if (IN_FEED) S.speed = 16;
    updatePace();
    scheduleNext(delay);
  }

  function birthText(life) {
    if (life.world === 'china') {
      var prov = life.province, fam = life.family;
      var sex = life.gender === 'm' ? '男孩' : '女孩';
      return {
        text: life.birthYear + '年，你出生在' + prov.name + (life.city && life.city !== prov.name ? '·' + life.city : '') + '的' + (life.placeType || (fam.urban ? '城市' : '农村')) + '，是个' + sex + '。父母给你取名' + life.name + '。' + fam.tierDesc + '。' + (fam.onlyChild ? '你是家里的独生子女。' : '你家里有 ' + fam.siblings + ' 个兄弟姐妹。') + '这里的人均预期寿命约' + prov.life + '岁，人均GDP约' + Math.round(prov.gdp) + '元。',
        ref: '数据参考：公开统计数据（国家统计局等）（2020-2024 年公开数据的近似值）'
      };
    }
    var c = life.country, f = life.family;
    return {
      text: '你出生在' + c.name + '的一个' + f.tier + '家庭，是个' + (life.gender === 'm' ? '男孩' : '女孩') + '。父母给你取名' + life.name + '。' + f.tierDesc + '，家在' + (f.urban ? '城市' : '乡村') + '。这里的人均预期寿命约' + c.life + '岁，婴儿死亡率约' + c.infant + '‰，人均GDP约' + Math.round(c.gdp) + '美元。',
      ref: '数据参考：世界银行、世界卫生组织、联合国（2020-2024 年统计的近似值）'
    };
  }
  function startLifeDisplay(life) {
    renderAll(true);
    var bt = birthText(life);
    appendLog(0, bt.text, 'neutral', bt.ref);
  }

  function scheduleNext(ms) {
    clearTimer();
    if (!feed.running || S.paused || S.waiting === 'choice' || S.waiting === 'modal' || S.waiting === 'reel' || S.waiting === 'done') return;
    S.waiting = 'timer';
    var delay = ms === undefined ? yearDelay() : ms;
    S.timer = setTimeout(function () {
      S.timer = null;
      if (S.demo && demoElapsed() > 18500) { restartDemo(); return; }
      advanceYear();
    }, delay);
  }
  function clearTimer() { if (S.timer) { clearTimeout(S.timer); S.timer = null; } }

  function advanceYear() {
    clearTimer();
    if (!S.life || S.life.deceased || S.waiting === 'choice' || S.waiting === 'modal') return;
    var res;
    try { res = E.stepYear(S.life); } catch (err) { console.error('stepYear failed', err); return; }
    if (!res) return;
    if (S.demo && res.age % 9 === 4) {
      var fs = ['balanced', 'study', 'money', 'health', 'social'];
      setFocus(fs[Math.floor(res.age / 9) % fs.length], true);
    }
    if (S.demo && res.age % 5 === 3) showGhost(null);
    var i, b;
    for (i = 0; i < res.beats.length; i++) {
      b = res.beats[i];
      if (b.type === 'text') appendLog(b.age, b.text, b.tone, b.ref);
      else if (b.type === 'death') appendLog(b.age, b.text, 'death');
      else if (b.type === 'choice') S.pendingChoice = b;
      else if (b.type === 'checkpoint') S.pendingCheckpoint = b;
    }
    renderAll(false);
    if (res.dead) { S.waiting = 'none'; S.ff = false; removeClass($('ffBtn'), 'on'); finishLife(); return; }
    if (S.pendingChoice) { S.ff = false; removeClass($('ffBtn'), 'on'); showChoice(S.pendingChoice); return; }
    if (S.pendingCheckpoint) { showCheckpoint(S.pendingCheckpoint); return; }
    scheduleNext();
  }

  /* ============================================================
   * 渲染
   * ============================================================ */
  function updatePace() {
    var sec = S.demo ? 0.1 : (S.ff ? 0.02 : (SPD_MS[S.speed] || 600) / 1000);
    var txt = sec >= 1 ? String(Math.round(sec)) : (sec >= 0.1 ? sec.toFixed(1).replace(/\.0$/, '') : String(sec));
    $('paceNum').textContent = txt;
  }
  function statBar(id, valId, v) {
    var bar = $(id), val = $(valId);
    if (bar) bar.style.width = Math.max(3, Math.min(100, v)) + '%';
    if (val) val.textContent = String(Math.round(v));
  }
  function focusHintText(life) {
    if (life.age < 6) return '还是个婴儿或幼童。童年的点滴会慢慢累积，到 6 岁起可以选择每一年的重心。';
    var st = stageOf(life);
    var stage = st === 'child' ? '小学生' : (st === 'school' ? '中学生' : (st === 'youth' ? (life.flags.uni ? '大学生' : '刚入社会') : (st === 'work' ? (life.retired ? '退休' : (life.job ? life.job.name : '上班族')) : '晚年')));
    var place = life.world === 'china' ? (life.province.name + (life.city && life.city !== life.province.name ? '·' + life.city : '') + ' · ' + (life.placeType || '')) : life.country.name;
    return stage + ' · ' + place + '。这一年，你把心思更多放在哪件事上？';
  }
  function renderAll(forceScene) {
    var life = S.life;
    if (!life) return;
    var c = life.country;
    if (life.world === 'china') { addClass($('flag'), 'hidden'); } else { removeClass($('flag'), 'hidden'); $('flag').textContent = c.flag; }
    $('who').textContent = life.name;
    $('placeTxt').textContent = life.world === 'china'
      ? (life.province.name + (life.city && life.city !== life.province.name ? '·' + life.city : '') + ' · ' + (life.placeType || (life.family.urban ? '城市' : '农村')))
      : (c.name + ' · ' + (life.family.urban ? '城市' : '乡村'));
    var shownAge = life.age < 0 ? 0 : life.age;
    $('ageNum').innerHTML = Math.round(shownAge) + '<small>岁</small>';
    $('yearNum').textContent = String(life.birthYear + shownAge);
    statBar('barHealth', 'valHealth', life.stats.health);
    statBar('barHappy', 'valHappy', life.stats.happy);
    statBar('barKnow', 'valKnow', life.stats.know);
    statBar('barSocial', 'valSocial', life.stats.social);
    var cur = life.cur || '$';
    $('incomeTxt').textContent = E.fmtMoney(life.income || 0, cur);
    $('wealthTxt').textContent = E.fmtMoney(life.wealth || 0, cur);
    var ages = Math.max(1, Math.round((life.world === 'china' && life.province ? life.province.life : c.life)));
    $('ageProgress').style.width = Math.min(100, Math.max(2, shownAge / ages * 100)) + '%';
    $('focusSub').textContent = focusHintText(life);
    renderFocus();
    renderPeers();
    // 场景与头像
    var mood = moodValue(life);
    $('sceneMood').textContent = moodEmoji(mood);
    $('sceneText').textContent = life.world === 'china'
      ? (life.province.name + (life.city && life.city !== life.province.name ? '·' + life.city : '') + ' · ' + (life.placeType || (life.family.urban ? '城市' : '农村')) + ' · ' + (life.job && life.age >= 18 && !life.retired ? life.job.name : (life.flags.ownedHouse ? '自己的房子' : life.family.tier + '家庭')))
      : (c.name + ' · ' + life.family.tier + '家庭 · ' + (life.family.urban ? '城市' : '乡村'));
    if (forceScene || S.sceneDrawnAge !== life.age) {
      drawScene(life); S.sceneDrawnAge = life.age;
    }
    drawLiveMap(life.history);
  }
  function renderPeers() {
    var box = $('peers');
    if (!box || !S.life) return;
    box.innerHTML = '';
    for (var i = 0; i < S.life.peers.length; i++) {
      var p = S.life.peers[i];
      var chip = elCreate('div', 'peerChip' + (p.alive ? '' : ' dead'));
      var inner = elCreate('div', 'pIn');
      var av = elCreate('span', 'pAv', p.cn ? String(p.country.name || '中').charAt(0) : (p.country.flag || '🌍'));
      var tx = elCreate('span', 'pTx');
      tx.appendChild(elCreate('b', '', p.country.name + ' · ' + p.name));
      tx.appendChild(document.createTextNode(p.alive ? p.status : '已离世（' + p.deathAge + '岁）'));
      inner.appendChild(av); inner.appendChild(tx); chip.appendChild(inner);
      box.appendChild(chip);
    }
  }
  function setFocus(f, silent) {
    if (!S.life) return;
    S.life.focus = f;
    renderFocus();
    if (!silent) { if (IN_FEED) send('activity'); vibrate(); }
    renderAll(false);
  }
  function renderFocus() {
    var f = (S.life && S.life.focus) || 'balanced';
    if (S.life) {
      if (S.life.age < 6) addClass($('focusBtns'), 'hidden'); else removeClass($('focusBtns'), 'hidden');
    }
    var btns = document.querySelectorAll ? document.querySelectorAll('.focusBtn') : [];
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].getAttribute('data-focus') === f) addClass(btns[i], 'on'); else removeClass(btns[i], 'on');
    }
  }
  function bindFocus() {
    var btns = document.querySelectorAll ? document.querySelectorAll('.focusBtn') : [];
    for (var i = 0; i < btns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          if (!S.life || S.life.deceased) return;
          setFocus(btn.getAttribute('data-focus'));
        });
      })(btns[i]);
    }
  }

  /* ============================================================
   * 抉择 / 暂停 / 想法
   * ============================================================ */
  function showChoice(choice) {
    S.waiting = 'choice';
    S.pendingChoice = choice;
    clearTimer();
    if (IN_FEED) send('activity');
    $('choiceTitle').innerHTML = '<span>✦</span> 重大抉择 · ' + choice.age + ' 岁';
    $('choiceHint').textContent = '共 ' + choice.options.length + ' 个选项，选一个；你的家境、学历与处境决定哪些路走得通。';
    $('choiceText').textContent = choice.text;
    var box = $('choiceOptions');
    box.innerHTML = '';
    for (var i = 0; i < choice.options.length; i++) {
      (function (idx, opt) {
        var btn = elCreate('button', 'optBtn');
        btn.type = 'button';
        btn.appendChild(elCreate('span', 'optKey', String.fromCharCode(65 + idx)));
        btn.appendChild(elCreate('span', 'optLabel', opt.label));
        btn.appendChild(elCreate('span', 'optArrow', '›'));
        btn.addEventListener('click', function () {
          if (S.waiting !== 'choice' || !S.pendingChoice || btn._picked) return;
          btn._picked = true;
          var allBtns = box.querySelectorAll ? box.querySelectorAll('.optBtn') : [];
          for (var z = 0; z < allBtns.length; z++) { allBtns[z]._picked = true; if (allBtns[z] !== btn) allBtns[z].style.opacity = '0.45'; }
          addClass(btn, 'picked');
          vibrate();
          setTimeout(function () { pickOption(choice.id, idx); }, 140);
        });
        box.appendChild(btn);
      })(i, choice.options[i]);
    }
    removeClass($('choicePanel'), 'hidden');
    if (S.demo || S.auto) {
      var delay = S.demo ? (demoElapsed() > 13000 ? 100 : 320) : 420;
      clearTimer();
      S.timer = setTimeout(function () {
        S.timer = null;
        if (S.waiting !== 'choice') return;
        if (S.demo && !S.demoIsAuto) { /* demo pace */ } else if (!S.demo && !S.auto) return;
        var n = choice.options.length;
        var idx = (S.demoStep++ * 7 + 3) % n;
        var btns = $('choiceOptions').children;
        if (S.demo && btns[idx]) showGhost(btns[idx]);
        setTimeout(function () {
          if (S.waiting !== 'choice') return;
          if (!S.demo && !S.auto) return;
          pickOption(choice.id, idx);
        }, S.demo ? 90 : 160);
      }, delay);
    }
  }
  function hideChoice() { addClass($('choicePanel'), 'hidden'); S.pendingChoice = null; if (S.waiting === 'choice') S.waiting = 'none'; }
  function pickOption(choiceId, idx) {
    if (!S.life) return;
    if (IN_FEED && S.firstChoiceDone !== true) { S.firstChoiceDone = true; S.speed = 4; updatePace(); }
    var out = E.chooseOption(S.life, choiceId, idx);
    hideChoice();
    vibrate();
    if (out) { appendLog(S.life.age, out.text, out.tone || 'neutral'); renderAll(false); }
    if (S.pendingCheckpoint) { showCheckpoint(S.pendingCheckpoint); return; }
    if (S.life.deceased) { finishLife(); return; }
    scheduleNext();
  }

  function showCheckpoint(cp) {
    S.waiting = 'modal'; S.modalActive = true; S.modalMode = 'checkpoint';
    clearTimer();
    var d = (cp && cp.data) ? cp.data : E.checkpointData(S.life);
    $('ckTitle').textContent = '暂停片刻 · ' + d.age + '岁';
    $('ckSub').textContent = '和你同一秒出生的人，此刻在哪里';
    var box = $('ckPeers'); box.innerHTML = '';
    removeClass($('ckPeers'), 'hidden'); removeClass($('ckRank'), 'hidden'); removeClass($('ckQuestion'), 'hidden');
    $('ckQuestion').textContent = reflectQuestion(S.life, d.age);
    for (var i = 0; i < d.peers.length; i++) {
      var p = d.peers[i];
      var row = elCreate('div', 'ckPeer');
      row.appendChild(elCreate('span', '', p.flag + ' ' + p.country + ' ' + p.name));
      row.appendChild(elCreate('span', '', p.alive ? p.status : '已离世（' + p.age + '岁）'));
      box.appendChild(row);
    }
    $('ckRank').textContent = '你的年收入在同龄群体中排在前 ' + d.rankPct + '%。' + (d.age === 5 ? '游戏才刚刚开始。' : d.age === 70 ? '已经走过了人生大半。' : '日子还在继续。');
    $('noteInput').value = '';
    $('noteInput').placeholder = '此刻，你想记下什么？（可留空）';
    removeClass($('modal'), 'hidden');
    if (S.demo || S.auto) {
      clearTimer();
      S.timer = setTimeout(function () {
        S.timer = null;
        if (S.modalActive && S.modalMode === 'checkpoint' && (S.demo || S.auto)) closeModal(true);
      }, S.demo ? (demoElapsed() > 13000 ? 120 : 300) : 450);
    }
  }
  function showNoteModal() {
    if (!S.life || S.life.deceased || S.demo) return;
    S.modalActive = true; S.modalMode = 'note';
    clearTimer();
    $('ckTitle').textContent = '写下想法';
    $('ckSub').textContent = (S.life.age < 0 ? 0 : S.life.age) + '岁 · ' + (S.life.world === 'china' ? S.life.province.name : S.life.country.name) + ' · 写下的字会留在这一生的纪录里';
    addClass($('ckPeers'), 'hidden'); addClass($('ckRank'), 'hidden'); addClass($('ckQuestion'), 'hidden');
    $('noteInput').value = '';
    $('noteInput').placeholder = '此刻，你在想什么？（最多 60 字）';
    removeClass($('modal'), 'hidden');
  }
  function hideModal() { addClass($('modal'), 'hidden'); S.modalActive = false; if (S.waiting === 'modal') S.waiting = 'none'; }
  function closeModal(skipNote) {
    var wasMode = S.modalMode;
    if (S.modalActive && S.life) {
      var txt = $('noteInput').value.replace(/^\s+|\s+$/g, '');
      if (!skipNote && txt) {
        S.life.notes.push({ age: S.life.age, text: txt.slice(0, 60) });
        appendLog(S.life.age, '你写下：“' + txt.slice(0, 60) + '”', 'choice');
      }
    }
    hideModal();
    S.pendingCheckpoint = null;
    if (wasMode === 'note') {
      if (!S.life || S.life.deceased) return;
      if (S.paused) return;
      scheduleNext(); return;
    }
    if (S.life && S.life.deceased) { finishLife(); return; }
    scheduleNext();
  }
  function bindCheckpoint() {
    $('ckOk').addEventListener('click', function () { closeModal(false); });
    $('ckSkip').addEventListener('click', function () { closeModal(true); });
  }

  /* ============================================================
   * 工具栏
   * ============================================================ */
  function setSpeed(v) {
    S.speed = v; S.ff = false; removeClass($('ffBtn'), 'on');
    var btns = document.querySelectorAll ? document.querySelectorAll('.speedBtn') : [];
    for (var i = 0; i < btns.length; i++) {
      if (Number(btns[i].getAttribute('data-speed')) === v) addClass(btns[i], 'on'); else removeClass(btns[i], 'on');
    }
    updatePace();
    if (S.waiting === 'timer' && S.life && !S.demo && !S.paused) scheduleNext();
  }
  function bindSpeed() {
    var btns = document.querySelectorAll ? document.querySelectorAll('.speedBtn') : [];
    for (var i = 0; i < btns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          setSpeed(Number(btn.getAttribute('data-speed')) || 4);
          vibrate();
          if (IN_FEED) send('activity');
        });
      })(btns[i]);
    }
    $('pauseBtn').addEventListener('click', function () {
      if (!S.life || S.demo) return;
      if (S.waiting === 'choice' || S.modalActive) { showToast('先完成眼前这一步'); return; }
      S.paused = !S.paused;
      if (S.paused) { clearTimer(); addClass($('pauseBtn'), 'on'); $('pauseBtn').textContent = '▶'; S.waiting = 'timer'; showToast('已暂停'); }
      else { removeClass($('pauseBtn'), 'on'); $('pauseBtn').textContent = '❚❚'; if (S.waiting === 'timer' || S.waiting === 'none') scheduleNext(); showToast('继续人生'); }
    });
    $('ffBtn').addEventListener('click', function () {
      if (!S.life || S.demo || S.life.deceased) return;
      if (S.waiting === 'choice' || S.modalActive) { showToast('先完成眼前这一步'); return; }
      S.ff = !S.ff;
      if (S.ff) {
        showToast('快进到下一个抉择…');
        addClass($('ffBtn'), 'on'); S.auto = false; removeClass($('autoBtn'), 'on');
        if (S.paused) { S.paused = false; removeClass($('pauseBtn'), 'on'); $('pauseBtn').textContent = '❚❚'; }
        if (S.waiting === 'timer' || S.waiting === 'none') scheduleNext(20);
      } else { removeClass($('ffBtn'), 'on'); if (S.waiting === 'timer') scheduleNext(); showToast('已停止快进'); }
      vibrate();
    });
    $('autoBtn').addEventListener('click', function () {
      if (!S.life || S.demo) return;
      S.auto = !S.auto;
      if (S.auto) { addClass($('autoBtn'), 'on'); showToast('自动抉择已开启'); } else { removeClass($('autoBtn'), 'on'); showToast('自动抉择已关闭'); }
      if (S.auto && S.waiting === 'choice' && S.pendingChoice && !S.timer) showChoice(S.pendingChoice);
      if (S.auto && S.waiting === 'modal' && S.modalActive && S.modalMode === 'checkpoint' && !S.timer) closeModal(true);
      vibrate();
    });
    $('noteBtn').addEventListener('click', function () {
      if (S.waiting === 'choice' || S.waiting === 'modal') { showToast('先完成眼前这一步'); return; }
      showNoteModal();
    });
  }

  /* ============================================================
   * 人生地图（实时 + 终局）
   * ============================================================ */
  function happyColor(h) {
    var t = Math.max(0, Math.min(1, (h - 10) / 85));
    var lo = [231, 226, 214], mid = [224, 189, 119], hi = [165, 63, 76];
    var a, b, k;
    if (t < 0.5) { a = lo; b = mid; k = t / 0.5; }
    else { a = mid; b = hi; k = (t - 0.5) / 0.5; }
    return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * k) + ',' + Math.round(a[1] + (b[1] - a[1]) * k) + ',' + Math.round(a[2] + (b[2] - a[2]) * k) + ')';
  }
  function drawMapOn(cv, history, currentAge, total) {
    if (!cv) return;
    var ctx = cv.getContext('2d');
    var W = cv.width;
    var cols = 20, gap = 4, cell = Math.floor((W - 8 - gap * (cols - 1)) / cols);
    var rows = Math.max(1, Math.ceil((total || 100) / cols));
    var topPad = 22;
    var H = topPad + rows * (cell + gap) + 4;
    if (cv.height !== H) cv.height = H;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#f6f4ec'; ctx.fillRect(0, 0, W, H);
    var maxCells = cols * rows;
    for (var i = 0; i < maxCells; i++) {
      var col = i % cols, row = Math.floor(i / cols);
      var x = 4 + col * (cell + gap), y = topPad + row * (cell + gap);
      if (i < history.length) {
        ctx.fillStyle = happyColor(history[i].happy);
        ctx.fillRect(x, y, cell, cell);
        if (currentAge !== undefined && i === currentAge) {
          ctx.strokeStyle = '#8b1836'; ctx.lineWidth = 2; ctx.strokeRect(x - 1, y - 1, cell + 2, cell + 2);
        }
      } else {
        ctx.fillStyle = '#e7e3d8'; ctx.fillRect(x, y, cell, cell);
      }
    }
    ctx.fillStyle = '#8a8f99'; ctx.font = '12px sans-serif';
    ctx.fillText('0 岁', 4, 14);
    ctx.textAlign = 'right'; ctx.fillText('颜色越深越幸福', W - 4, 14); ctx.textAlign = 'left';
  }
  function drawLiveMap(history) {
    var life = S.life;
    if (!life) return;
    var lifeExp = Math.max(60, Math.round(life.world === 'china' && life.province ? life.province.life : life.country.life));
    var total = Math.max(100, lifeExp);
    drawMapOn($('liveMap'), history || [], Math.max(0, life.age), total + 30);
  }

  /* ============================================================
   * 终局
   * ============================================================ */
  function finishLife() {
    clearTimer();
    if (S.waiting === 'done') return;
    S.waiting = 'done';
    S.modalActive = false;
    hideChoice(); hideModal();
    keepScreen(false);
    var summary;
    try { summary = E.summarize(S.life); } catch (err) { console.error('summarize failed', err); summary = null; }
    S.summary = summary;
    if (!summary) return;
    if (!S.demo) {
      records.lives += 1;
      if (summary.age > records.bestAge) records.bestAge = summary.age;
      records.records.push({ name: summary.name, country: summary.country, flag: summary.flag, place: summary.place, world: summary.world, age: summary.age, cause: summary.cause, job: summary.job, happy: summary.stats.happy, kids: summary.kids, line: summary.summaryLine });
      saveRecords();
      if (IN_FEED) { send('round', { score: summary.age, visit: feed.visit }); send('haptic', { kind: 'notification', style: 'success' }); }
    }
    pushState(true);
    if (S.demo) {
      fillEndScreen(summary);
      showScreen('end');
      clearTimer();
      S.timer = setTimeout(function () { S.timer = null; if (S.demo) restartDemo(); }, 1400);
      return;
    }
    playReel(summary, function () { showEnd(summary); });
  }

  function eduLabel(sm) {
    var eduTxt = sm.eduLevel;
    if (sm.eduTier && sm.eduTier !== '落榜') eduTxt = sm.eduTier + '（' + sm.eduLevel + '）';
    else if (sm.eduTier === '落榜') eduTxt = '高中（高考落榜）';
    return eduTxt;
  }

  function drawSurvivalCurve(sm) {
    var cv = $('curveCanvas'); if (!cv) return;
    var ctx = cv.getContext('2d');
    var W = cv.width, H = cv.height;
    var cur = E.survivalCurve(S.life);
    var pts = cur.points, L = cur.lifeExp;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#f6f4ec'; ctx.fillRect(0, 0, W, H);
    var padL = 40, padR = 16, padT = 18, padB = 30;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    // 网格
    ctx.strokeStyle = '#e4dfd2'; ctx.lineWidth = 1;
    for (var gy = 0; gy <= 4; gy++) {
      var y = padT + plotH * gy / 4;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
      ctx.fillStyle = '#8a8f99'; ctx.font = '11px sans-serif'; ctx.textAlign = 'right';
      ctx.fillText((100 - gy * 25) + '%', padL - 5, y + 4);
    }
    ctx.textAlign = 'center';
    var ticks = [0, 25, 50, 75, 100];
    for (var ti = 0; ti < ticks.length; ti++) {
      var tx = padL + plotW * ticks[ti] / 100;
      ctx.fillStyle = '#8a8f99'; ctx.fillText(ticks[ti] + '岁', tx, H - 10);
    }
    ctx.textAlign = 'left';
    // 曲线
    ctx.beginPath();
    for (var i = 0; i < pts.length; i++) {
      var x = padL + plotW * pts[i].age / 100;
      var yv = padT + plotH * (1 - pts[i].surv);
      if (i === 0) ctx.moveTo(x, yv); else ctx.lineTo(x, yv);
    }
    ctx.strokeStyle = '#0f766e'; ctx.lineWidth = 3; ctx.stroke();
    ctx.lineTo(padL + plotW, padT + plotH); ctx.lineTo(padL, padT + plotH); ctx.closePath();
    ctx.fillStyle = 'rgba(15,118,110,0.10)'; ctx.fill();
    // 你的年龄竖线
    var ageClamped = Math.min(100, sm.age);
    var xAge = padL + plotW * ageClamped / 100;
    ctx.strokeStyle = '#8b1836'; ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(xAge, padT); ctx.lineTo(xAge, padT + plotH); ctx.stroke();
    ctx.setLineDash([]);
    var pSurv = pts[Math.min(100, Math.round(ageClamped))].surv;
    var yAge = padT + plotH * (1 - pSurv);
    ctx.fillStyle = '#8b1836'; ctx.beginPath(); ctx.arc(xAge, yAge, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8b1836'; ctx.font = 'bold 12px sans-serif';
    ctx.fillText(sm.age + '岁', Math.min(W - 46, xAge + 6), Math.max(16, yAge - 8));
    // 同龄人落点
    for (var p = 0; p < sm.peers.length; p++) {
      var pa = Math.min(100, sm.peers[p].age);
      var pxp = padL + plotW * pa / 100;
      ctx.fillStyle = '#b8862f'; ctx.beginPath(); ctx.arc(pxp, padT + plotH - 4, 3, 0, Math.PI * 2); ctx.fill();
    }
    // 平均寿命
    var xL = padL + plotW * Math.min(100, L) / 100;
    ctx.strokeStyle = '#b8862f'; ctx.lineWidth = 1.5; ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.moveTo(xL, padT); ctx.lineTo(xL, padT + plotH); ctx.stroke(); ctx.setLineDash([]);
    var missed = Math.round((1 - pts[Math.min(100, Math.round(sm.age))].surv) * 100);
    $('curveText').textContent = '当地平均预期寿命约 ' + L + ' 岁（金棕色虚线）。按当地生命表估算，约 ' + missed + '% 的同龄人没能活到 ' + sm.age + ' 岁；金棕圆点是同秒出生的另外四个人。';
  }

  function fillEndScreen(sm) {
    $('endMeta').textContent = sm.birthYear + ' — ' + sm.deathYear + ' · 享年 ' + sm.age + ' 岁';
    $('endNameTxt').textContent = sm.name + '（' + sm.gender + '）';
    $('endSummary').textContent = sm.summaryLine;
    $('endCause').textContent = '死因：' + sm.cause + ' ｜ 出生地：' + sm.place;
    $('factEdu').textContent = eduLabel(sm);
    $('factJob').textContent = sm.job;
    $('factMarry').textContent = sm.married ? ('已婚 · ' + sm.spouse) : '未婚';
    $('factKids').textContent = sm.kids > 0 ? (sm.kids + ' 个孩子') : '没有孩子';
    $('factWealth').textContent = sm.wealth < 0 ? (sm.wealthText + '（负债）') : (sm.wealthText + (sm.wealthPct >= 50 ? '（当地前 ' + (100 - sm.wealthPct) + '%）' : '（当地后 ' + sm.wealthPct + '%）'));
    $('factStats').textContent = '健' + sm.stats.health + ' 幸' + sm.stats.happy + ' 知' + sm.stats.know + ' 际' + sm.stats.social;
    // 人生小传
    var bioEl = $('bioText'); bioEl.innerHTML = '';
    if (sm.bio && sm.bio.length) {
      for (var bi = 0; bi < sm.bio.length; bi++) bioEl.appendChild(elCreate('div', 'bioP', sm.bio[bi]));
    }
    // 珍藏时刻
    var favCard = $('favCard'), favList = $('favList');
    if (favList) {
      favList.innerHTML = '';
      if (S.favorites && S.favorites.length) {
        removeClass(favCard, 'hidden');
        for (var ff = 0; ff < S.favorites.length; ff++) {
          var it = elCreate('div', 'favItem');
          it.appendChild(elCreate('b', '', S.favorites[ff].age + '岁'));
          it.appendChild(document.createTextNode(S.favorites[ff].text));
          favList.appendChild(it);
        }
      } else addClass(favCard, 'hidden');
    }
    // 生存曲线
    try { drawSurvivalCurve(sm); } catch (e) {}
    var th = $('thoughts'); th.innerHTML = '';
    var list = sm.thoughts.slice();
    for (var f = 0; f < S.favorites.length; f++) list.push('收藏时刻 · ' + S.favorites[f].age + '岁：' + S.favorites[f].text);
    for (var i = 0; i < list.length; i++) th.appendChild(elCreate('div', 'thought', list[i]));
    var ep = $('endPeers'); ep.innerHTML = '';
    for (var j = 0; j < sm.peers.length; j++) {
      var pe = sm.peers[j];
      var row = elCreate('div', 'endPeer');
      row.appendChild(elCreate('span', 'pn', (pe.flag === '🇨🇳' ? '🏮' : pe.flag) + ' ' + pe.country + ' · ' + pe.name));
      row.appendChild(elCreate('span', 'ps', '享年 ' + pe.age + ' 岁' + (pe.alive ? '' : ' · ' + (pe.cause || ''))));
      ep.appendChild(row);
    }
    drawMapOn($('mapCanvas'), sm.history, undefined, Math.max(100, Math.round(sm.countryLife)) + 30);
    drawPixelAvatar($('endAvatarCv'), { kind: sm.gender === '男' ? 'male' : 'female', cloth: '#3b6ea6' }, moodValue({ stats: sm.stats }));
    removeClass($('shareBtn'), 'hidden');
    if (IN_FEED) $('shareBtn').textContent = '生成人生卡图片';
  }
  function showEnd(sm) {
    fillEndScreen(sm || S.summary);
    showScreen('end');
    if (IN_FEED) send('activity');
  }

  /* ============================================================
   * 走马灯
   * ============================================================ */
  function bestAgeOf(sm) {
    var best = sm.history[0], i;
    for (i = 1; i < sm.history.length; i++) if (sm.history[i].happy > best.happy) best = sm.history[i];
    return best.age;
  }
  function playReel(sm, done) {
    var wrap = $('reelWrap'), cv = $('reel');
    addClass(wrap, 'on');
    S.waiting = 'reel';
    var ctx = cv.getContext('2d');
    var started = Date.now(), DURATION = 4600, finished = false;
    function draw(now) {
      if (finished) return;
      var t = now - started;
      if (t >= DURATION) { endReel(); return; }
      var W = window.innerWidth || 360, H = window.innerHeight || 640;
      if (cv.width !== W) cv.width = W;
      if (cv.height !== H) cv.height = H;
      ctx.imageSmoothingEnabled = false;
      var block = Math.max(3, Math.floor(Math.min(W / 110, H / 170)));
      var vw = Math.ceil(W / block), vh = Math.ceil(H / block);
      var si = Math.min(4, Math.floor(t * 5 / DURATION));
      var skys = ['#e6a860', '#9fcbe6', '#6c86b8', '#c98f58', '#5d4a76'];
      var grounds = ['#8a6a4a', '#7ba85b', '#5d6b7d', '#8a6a44', '#3f3557'];
      var captions = [
        '你出生在 ' + sm.flag + ' ' + sm.place + ' · ' + sm.birthYear + ' 年',
        '童年 · 最幸福的日子在 ' + (sm.history.length ? bestAgeOf(sm) + ' 岁' : '小时候'),
        '青年 · ' + (sm.milestones.length ? sm.milestones[0].text : '走向更远的地方'),
        '中年 · ' + (sm.job && sm.job.length > 14 ? sm.job.slice(0, 14) : sm.job),
        '晚年 · ' + sm.age + ' 岁，走完了一生'
      ];
      ctx.fillStyle = skys[si]; ctx.fillRect(0, 0, vw, vh);
      ctx.fillStyle = si === 4 ? '#f4e5b8' : '#ffe08a';
      ctx.fillRect(Math.floor(vw * 0.72), Math.floor(vh * 0.16), 8, 8);
      ctx.fillRect(Math.floor(vw * 0.72) - 1, Math.floor(vh * 0.16) + 1, 10, 6);
      var gy = Math.floor(vh * 0.72);
      ctx.fillStyle = grounds[si]; ctx.fillRect(0, gy, vw, vh - gy);
      if (si === 0) {
        ctx.fillStyle = '#efe6d4'; ctx.fillRect(Math.floor(vw * 0.18), gy - 18, 24, 18);
        ctx.fillStyle = '#8b4a34'; ctx.fillRect(Math.floor(vw * 0.16), gy - 24, 30, 7);
        ctx.fillStyle = '#8db4d6'; ctx.fillRect(Math.floor(vw * 0.24), gy - 11, 5, 5);
      } else if (si === 1) {
        ctx.fillStyle = '#6b4a2e'; ctx.fillRect(Math.floor(vw * 0.16), gy - 22, 5, 22);
        ctx.fillStyle = '#3f8a4f'; ctx.fillRect(Math.floor(vw * 0.15) - 6, gy - 30, 17, 12);
        ctx.fillStyle = '#8a6b3f'; ctx.fillRect(Math.floor(vw * 0.62), gy - 16, 28, 16);
        ctx.fillStyle = '#c34a32'; ctx.fillRect(Math.floor(vw * 0.59), gy - 22, 34, 7);
      } else if (si === 2) {
        var bx = [0.1, 0.28, 0.55, 0.72, 0.86];
        for (var bi = 0; bi < bx.length; bi++) {
          var bh = 18 + (bi * 7) % 22;
          ctx.fillStyle = bi % 2 ? '#3c4a63' : '#4c5c78';
          ctx.fillRect(Math.floor(vw * bx[bi]), gy - bh, 13, bh);
          ctx.fillStyle = '#ffe08a';
          for (var wy = gy - bh + 4; wy < gy - 3; wy += 7) for (var wx2 = 0; wx2 < 2; wx2++) if ((wy + bi + wx2) % 3 !== 0) ctx.fillRect(Math.floor(vw * bx[bi]) + 3 + wx2 * 6, wy, 3, 3);
        }
      } else if (si === 3) {
        ctx.fillStyle = '#7a4b2e'; ctx.fillRect(Math.floor(vw * 0.2), gy - 20, 28, 20);
        ctx.fillStyle = '#c9a15a'; ctx.fillRect(Math.floor(vw * 0.18), gy - 26, 32, 7);
        ctx.fillStyle = '#6b4a2e'; ctx.fillRect(Math.floor(vw * 0.7), gy - 18, 4, 18);
        ctx.fillStyle = '#3f8a4f'; ctx.fillRect(Math.floor(vw * 0.68), gy - 25, 16, 10);
        ctx.fillStyle = '#2f3a4f'; ctx.fillRect(Math.floor(vw * 0.44), gy - 16, 7, 11);
        ctx.fillStyle = '#e8b88a'; ctx.fillRect(Math.floor(vw * 0.44) + 1, gy - 21, 5, 5);
        ctx.fillStyle = '#8b1836'; ctx.fillRect(Math.floor(vw * 0.4), gy - 12, 6, 8);
        ctx.fillStyle = '#e8b88a'; ctx.fillRect(Math.floor(vw * 0.4) + 1, gy - 17, 4, 4);
      } else {
        ctx.fillStyle = '#3a2f4a'; ctx.fillRect(Math.floor(vw * 0.34), gy - 6, 22, 3);
        ctx.fillRect(Math.floor(vw * 0.36), gy - 3, 3, 3);
        ctx.fillRect(Math.floor(vw * 0.51), gy - 3, 3, 3);
        var px = Math.floor(vw * 0.42);
        ctx.fillStyle = '#e8b88a'; ctx.fillRect(px + 1, gy - 17, 5, 5);
        ctx.fillStyle = '#d9c7a8'; ctx.fillRect(px - 1, gy - 12, 9, 8);
      }
      var walkX = Math.floor(vw * (0.12 + 0.7 * ((t / DURATION) % 1)));
      var step = Math.floor(t / 180) % 2;
      if (si !== 4) {
        ctx.fillStyle = '#f2d0a8'; ctx.fillRect(walkX, gy - 16, 4, 4);
        ctx.fillStyle = si === 1 ? '#4c7fb8' : (si === 2 ? '#8b1836' : '#3f6b52');
        ctx.fillRect(walkX, gy - 12, 4, 7);
        ctx.fillStyle = '#16233a';
        ctx.fillRect(walkX + (step ? 0 : 1), gy - 5, 2, 5);
        ctx.fillRect(walkX + (step ? 2 : 3), gy - 5, 2, 5);
      }
      var barH = Math.max(34, Math.floor(vh * 0.12));
      ctx.fillStyle = 'rgba(16, 12, 20, 0.62)'; ctx.fillRect(0, vh - barH, vw, barH);
      ctx.fillStyle = '#f6efe0';
      var fs = Math.max(8, Math.floor(vw / 26));
      ctx.font = 'bold ' + fs + 'px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(captions[si], vw / 2, vh - barH / 2 + fs / 3);
      ctx.textAlign = 'left';
      for (var d = 0; d < 5; d++) { ctx.fillStyle = d <= si ? '#e6b45f' : 'rgba(255,255,255,0.35)'; ctx.fillRect(vw / 2 - 18 + d * 8, vh - barH + 5, 5, 2); }
      S.reelRaf = requestAnimationFrame(draw);
    }
    function endReel() {
      if (finished) return;
      finished = true; stopReel(); done();
    }
    S.reelEndFn = endReel;
    S.reelRaf = requestAnimationFrame(draw);
  }
  function stopReel() { if (S.reelRaf) { cancelAnimationFrame(S.reelRaf); S.reelRaf = 0; } S.reelEndFn = null; removeClass($('reelWrap'), 'on'); }

  /* ============================================================
   * 图片卡：人生记录卡 / 出生卡
   * ============================================================ */
  function wrapText(ctx, text, x, y, maxW, lineH, maxLines) {
    var line = '', lines = [];
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (ctx.measureText(line + ch).width > maxW && line.length) {
        lines.push(line); line = ch;
        if (maxLines && lines.length >= maxLines) break;
      } else line += ch;
    }
    if (line && (!maxLines || lines.length < maxLines)) lines.push(line);
    if (maxLines && lines.length === maxLines && i < text.length) {
      var last = lines[lines.length - 1];
      lines[lines.length - 1] = last.slice(0, Math.max(1, last.length - 1)) + '…';
    }
    for (var k = 0; k < lines.length; k++) ctx.fillText(lines[k], x, y + k * lineH);
    return y + lines.length * lineH;
  }
  function truncate(s, n) { return s.length > n ? s.slice(0, n - 1) + '…' : s; }

  function buildCardImage(sm) {
    var cv = document.createElement('canvas');
    cv.width = 720; cv.height = 1100;
    var ctx = cv.getContext('2d');
    var W = 720, H = 1100;
    pxRect(ctx, 0, 0, W, H, '#e9e6dc');
    ctx.fillStyle = '#faf9f4'; ctx.fillRect(24, 24, W - 48, H - 48);
    ctx.strokeStyle = '#d8d3c6'; ctx.lineWidth = 2; ctx.strokeRect(24, 24, W - 48, H - 48);
    // 顶部绛红条
    pxRect(ctx, 24, 24, W - 48, 62, '#8b1836');
    ctx.fillStyle = '#fff'; ctx.font = 'bold 26px sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('人间一趟 · 人生记录卡', 48, 64);
    ctx.font = '16px "Courier New", monospace'; ctx.textAlign = 'right';
    ctx.fillText('No. ' + sm.birthYear + '-' + sm.deathYear + '-' + sm.age, W - 48, 62);
    ctx.textAlign = 'left';
    // 像素头像
    var av = document.createElement('canvas'); av.width = 120; av.height = 120;
    drawPixelAvatar(av, { kind: sm.gender === '男' ? 'male' : 'female', cloth: '#3b6ea6' }, moodValue({ stats: sm.stats }));
    ctx.fillStyle = '#efece3'; ctx.fillRect(52, 108, 112, 112);
    ctx.drawImage(av, 48, 104, 120, 120);
    ctx.strokeStyle = '#d8d3c6'; ctx.strokeRect(48, 104, 120, 120);
    // 名字
    ctx.fillStyle = '#16233a'; ctx.font = 'bold 42px "Songti SC","SimSun",serif';
    ctx.fillText(truncate(sm.name, 7), 186, 146);
    ctx.fillStyle = '#7d8490'; ctx.font = '19px sans-serif';
    ctx.fillText(sm.gender + ' · ' + sm.place + ' · ' + sm.birthYear + '—' + sm.deathYear + ' · 享年 ' + sm.age + ' 岁', 186, 178);
    ctx.fillStyle = '#8b1836'; ctx.font = 'bold 19px sans-serif';
    ctx.fillText('死因：' + sm.cause + (sm.eduTier ? '  ·  高考：' + sm.eduTier : ''), 186, 206);
    // 摘要
    ctx.fillStyle = '#16233a'; ctx.font = 'bold 27px sans-serif';
    var afterSum = wrapText(ctx, sm.summaryLine, 48, 268, 624, 38, 2);
    // 属性块
    var blockY = afterSum + 12;
    pxRect(ctx, 44, blockY, 632, 122, '#f4f1e7');
    ctx.strokeStyle = '#e4dfd2'; ctx.lineWidth = 1.5; ctx.strokeRect(44, blockY, 632, 122);
    ctx.fillStyle = '#8a8f99'; ctx.font = '16px sans-serif';
    ctx.fillText('学历', 64, blockY + 30); ctx.fillText('婚姻', 388, blockY + 30);
    ctx.fillText('职业', 64, blockY + 82); ctx.fillText('净资产', 388, blockY + 82);
    ctx.fillStyle = '#16233a'; ctx.font = 'bold 21px sans-serif';
    ctx.fillText(truncate(eduLabel(sm), 12), 64, blockY + 56);
    ctx.fillText((sm.married ? '已婚' : '未婚') + (sm.kids > 0 ? ' · ' + sm.kids + '个孩子' : ' · 无子女'), 388, blockY + 56);
    ctx.fillText(truncate(sm.job, 14), 64, blockY + 108);
    ctx.fillStyle = sm.wealth < 0 ? '#8b1836' : '#16233a';
    ctx.fillText(sm.wealthText + (sm.wealth < 0 ? '（负债）' : (sm.wealthPct >= 50 ? ' · 前' + (100 - sm.wealthPct) + '%' : ' · 后' + sm.wealthPct + '%')), 388, blockY + 108);
    // 人生地图
    var mapTitleY = blockY + 160;
    ctx.fillStyle = '#16233a'; ctx.font = 'bold 22px "Songti SC","SimSun",serif';
    ctx.fillText('✦ 人生地图', 48, mapTitleY);
    ctx.fillStyle = '#8a8f99'; ctx.font = '16px sans-serif';
    ctx.fillText('一格 = 1 年 · 颜色越深越幸福', 190, mapTitleY);
    var cols = 20, gap = 4, cell = 26, mapTop = mapTitleY + 14;
    for (var i = 0; i < sm.history.length; i++) {
      var col = i % cols, row = Math.floor(i / cols);
      pxRect(ctx, 48 + col * (cell + gap), mapTop + row * (cell + gap), cell, cell, happyColor(sm.history[i].happy));
    }
    var rows = Math.ceil(sm.history.length / cols);
    var yAfter = mapTop + rows * (cell + gap) + 18;
    // 想法
    ctx.fillStyle = '#16233a'; ctx.font = 'bold 22px "Songti SC","SimSun",serif';
    ctx.fillText('✦ 这一生留下的想法', 48, yAfter);
    var yy = yAfter + 12;
    for (var t = 0; t < Math.min(3, sm.thoughts.length); t++) {
      if (yy + 58 > 924) break;
      pxRect(ctx, 44, yy, 632, 54, '#f4f1e7');
      ctx.fillStyle = '#8b1836'; ctx.font = 'bold 26px Georgia,serif'; ctx.fillText('“', 56, yy + 34);
      ctx.fillStyle = '#2b3445'; ctx.font = '18px sans-serif';
      wrapText(ctx, truncate(sm.thoughts[t], 44), 78, yy + 22, 580, 25, 2);
      yy += 62;
    }
    // 同龄人
    var py = Math.max(yy + 6, 934);
    if (py > 934) py = 934;
    ctx.fillStyle = '#16233a'; ctx.font = 'bold 20px "Songti SC","SimSun",serif';
    ctx.fillText('✦ 同一秒出生的另外四个人', 48, py);
    ctx.fillStyle = '#5f6a78'; ctx.font = '18px sans-serif';
    var line = '';
    for (var p = 0; p < sm.peers.length; p++) line += sm.peers[p].country + ' ' + sm.peers[p].age + '岁' + (p < sm.peers.length - 1 ? '  ｜  ' : '');
    wrapText(ctx, line, 48, py + 28, 610, 25, 2);
    ctx.fillStyle = '#8a8f99'; ctx.font = '14px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('数据参考：公开统计数据整理（近似值）', 360, 1064);
    ctx.fillStyle = '#8b1836'; ctx.font = 'bold 15px sans-serif';
    ctx.fillText('人间一趟 · 如果换一个起点，人生会怎样？', 360, 1040);
    return cv.toDataURL('image/png');
  }

  function buildBirthCardImage(life) {
    var b = birthInfo(life);
    var cv = document.createElement('canvas'); cv.width = 720; cv.height = 1000;
    var ctx = cv.getContext('2d');
    pxRect(ctx, 0, 0, 720, 1000, '#e9e6dc');
    ctx.fillStyle = '#faf9f4'; ctx.fillRect(24, 24, 672, 952);
    ctx.strokeStyle = '#d8d3c6'; ctx.lineWidth = 2; ctx.strokeRect(24, 24, 672, 952);
    pxRect(ctx, 24, 24, 672, 66, '#8b1836');
    ctx.fillStyle = '#fff'; ctx.font = 'bold 28px sans-serif'; ctx.fillText('出生登记', 50, 68);
    ctx.font = '17px "Courier New", monospace'; ctx.textAlign = 'right'; ctx.fillText(b.no, 672, 66); ctx.textAlign = 'left';
    ctx.fillStyle = '#8a8f99'; ctx.font = '17px sans-serif'; ctx.fillText('名字', 52, 138);
    ctx.fillStyle = '#16233a'; ctx.font = 'bold 48px "Songti SC","SimSun",serif'; ctx.fillText(life.name, 50, 196);
    ctx.fillStyle = '#2b3445'; ctx.font = '22px sans-serif';
    var yy = wrapText(ctx, b.story, 52, 248, 616, 36, 4);
    ctx.fillStyle = '#8a8f99'; ctx.font = '17px sans-serif';
    wrapText(ctx, '数据参考：公开统计数据（国家统计局等）（近似值）', 52, yy + 22, 616, 28, 2);
    // 关键数据条
    pxRect(ctx, 44, 420, 632, 170, '#f4f1e7');
    ctx.fillStyle = '#8a8f99'; ctx.font = '17px sans-serif';
    var items = [['性别', b.sex], ['出生地', b.city], ['家境', '第' + b.tierIdx + '分位 · ' + b.tier], ['父母', b.jobs], ['平均寿命', b.life], ['5岁前离世机率', b.mort]];
    for (var i = 0; i < items.length; i++) {
      var col = i % 2, row = Math.floor(i / 2);
      var x = 64 + col * 310, y = 452 + row * 48;
      ctx.fillStyle = '#8a8f99'; ctx.font = '15px sans-serif'; ctx.fillText(items[i][0], x, y);
      ctx.fillStyle = '#16233a'; ctx.font = 'bold 19px sans-serif'; ctx.fillText(truncate(String(items[i][1]), 18), x + 0, y + 22);
    }
    // 像素地球/人物
    var av = document.createElement('canvas'); av.width = 160; av.height = 160;
    drawPixelAvatar(av, { kind: life.gender === 'm' ? 'male' : 'female', cloth: '#3b6ea6' }, 'ok');
    ctx.drawImage(av, 52, 618, 190, 190);
    // 蓝绿提示条
    pxRect(ctx, 262, 630, 402, 166, '#e6efed');
    ctx.fillStyle = '#1f4d47'; ctx.font = '20px sans-serif';
    wrapText(ctx, b.teal, 282, 668, 364, 32, 4);
    ctx.fillStyle = '#8b1836'; ctx.font = 'bold 22px "Songti SC","SimSun",serif';
    ctx.fillText('人间一趟 · 出生登记', 52, 900);
    ctx.fillStyle = '#8a8f99'; ctx.font = '16px sans-serif';
    ctx.fillText('你无法选择出生的地方。但这一生怎么走，由你决定。', 52, 934);
    return cv.toDataURL('image/png');
  }

  function updateShareButtons() {
    var saveBtn = $('cardSave'), noteBtn = $('cardNote');
    if (!XHS) { addClass(saveBtn, 'hidden'); addClass(noteBtn, 'hidden'); return; }
    removeClass(saveBtn, 'hidden'); removeClass(noteBtn, 'hidden');
    getBuildVersion().then(function (build) {
      var cv = clientVersion(build), mt = XHS.miniTool;
      if (!(cv !== null && cv >= 9420 && mt && typeof mt.saveImageToPhotosAlbum === 'function')) addClass(saveBtn, 'hidden'); else removeClass(saveBtn, 'hidden');
      if (!(mt && typeof mt.postNote === 'function')) addClass(noteBtn, 'hidden'); else removeClass(noteBtn, 'hidden');
    });
  }
  function hideCardOverlay() { removeClass($('cardOverlay'), 'on'); }
  function bindCardOverlay() {
    $('cardClose').addEventListener('click', hideCardOverlay);
    $('cardSave').addEventListener('click', function () {
      if (!XHS || !S.cardDataUrl) return;
      var btn = $('cardSave'); btn.textContent = '保存中…';
      Promise.resolve().then(function () { return XHS.miniTool.saveImageToPhotosAlbum({ filePath: S.cardDataUrl }); })
        .then(function () { btn.textContent = '已保存到相册'; }, function () { btn.textContent = '保存失败，请重试'; });
    });
    $('cardNote').addEventListener('click', function () {
      if (!XHS || !S.cardDataUrl) return;
      var btn = $('cardNote'); btn.textContent = '打开中…';
      var content = S.cardNoteText || '我在《人间一趟》里随机过完了一生。';
      Promise.resolve().then(function () {
        return XHS.miniTool.postNote({
          title: S.cardKind === 'birth' ? '我的出生登记｜人间一趟' : '我的人生记录卡｜人间一趟',
          content: content.slice(0, 900),
          pageType: 'photo_publish',
          mediaInfo: { image_resources: [{ url: S.cardDataUrl }] }
        });
      }).then(function () { btn.textContent = '发布笔记'; }, function () { btn.textContent = '打开发布页失败'; });
    });
  }

  /* ============================================================
   * 演示模式（TapTap Play）
   * ============================================================ */
  function restartDemo() {
    if (!IN_FEED) return;
    clearTimer(); stopReel(); hideCardOverlay(); resetGameUI();
    S.demo = true; S.mode = 'ai';
    S.demoStart = Date.now(); S.demoStep = 0;
    S.life = E.createLife({ world: 'china', birthYear: 1995, weightMode: 'birth' });
    showScreen('game');
    startLifeDisplay(S.life);
    S.waiting = 'timer';
    S.timer = setTimeout(function () {
      S.timer = null;
      if (S.demo && feed.mode === 'ai' && feed.running) advanceYear();
    }, 260);
    pushState(true);
  }
  function startDemo() { restartDemo(); }
  function stopDemo() { clearTimer(); stopReel(); hideCardOverlay(); hideChoice(); hideModal(); S.demo = false; S.waiting = 'none'; }

  /* ============================================================
   * 心跳 / 宿主消息
   * ============================================================ */
  function stateLabel() {
    if (!S.life) return '准备中';
    if (S.waiting === 'done' && S.summary) return '享年 ' + S.summary.age + ' 岁 · ' + S.summary.country;
    return (S.life.age < 0 ? 0 : S.life.age) + ' 岁 · ' + S.life.country.name;
  }
  function snapshot() {
    var age = S.life ? (S.life.deceased ? S.life.deathAge : Math.max(0, S.life.age)) : 0;
    var over = !!(S.waiting === 'done' || (S.life && S.life.deceased));
    return { score: age, best: records.bestAge || 0, personalScore: (feed.mode === 'human' && !S.demo) ? age : 0, round: Math.floor(age / 10) + 1, over: over, label: stateLabel(), audio: 'none' };
  }
  function pushState(force) {
    if (!IN_FEED) return;
    var s = snapshot(), key = JSON.stringify(s), now = Date.now();
    if (force || key !== S.lastStateSent || now - S.lastStateAt > 900) { S.lastStateSent = key; S.lastStateAt = now; send('state', s); }
  }
  function applySafe(safe) {
    var s = safe || {};
    var st = document.documentElement.style;
    st.setProperty('--safe-area-inset-top', (s.top || 0) + 'px');
    st.setProperty('--safe-area-inset-bottom', (s.bottom || 0) + 'px');
    st.setProperty('--safe-area-inset-right', (s.right || 0) + 'px');
  }
  function resumeAfterPause() {
    if (!S.life || S.life.deceased) return;
    if (S.waiting === 'timer' && !S.timer && !S.paused && !S.modalActive) scheduleNext();
    else if (S.waiting === 'choice' && S.pendingChoice && (S.demo || S.auto)) showChoice(S.pendingChoice);
    else if (S.waiting === 'modal' && S.demo) showCheckpoint(S.pendingCheckpoint || { age: S.life.age });
    else if (S.waiting === 'reel' && S.demo && S.summary) { stopReel(); showEnd(S.summary); }
  }
  function onHostMessage(m) {
    switch (m.type) {
      case 'init':
        if (m.safe) applySafe(m.safe);
        feed.mode = m.mode || 'ai';
        if (typeof m.aiSkill === 'number') feed.skill = m.aiSkill;
        feed.muted = !!m.muted;
        if (feed.ready) send('ready', snapshot());
        break;
      case 'run':
        feed.running = !!m.on;
        if (m.visit) feed.visit = m.visit;
        if (!feed.running) { clearTimer(); stopReel(); }
        else if (feed.mode === 'ai') { if (!S.demo || S.waiting === 'none' || S.waiting === 'done') restartDemo(); else resumeAfterPause(); }
        else if (S.life && !S.life.deceased) resumeAfterPause();
        break;
      case 'mode':
        feed.mode = m.mode === 'human' ? 'human' : 'ai';
        if (m.mode === 'human') {
          if (S.demo || !S.life || S.life.deceased || S.mode === 'ai') { S.demo = false; S.mode = 'human'; startHumanLife(); }
        } else { S.mode = 'ai'; startDemo(); }
        pushState(true);
        break;
      case 'restart': if (feed.mode === 'ai') restartDemo(); break;
      case 'safe': applySafe(m.safe || {}); break;
      case 'mute': feed.muted = !!m.muted; break;
    }
  }
  function bindHost() {
    if (!IN_FEED) return;
    window.addEventListener('message', function (e) {
      var m = e.data;
      if (!m || !m.__h || e.source !== window.parent) return;
      onHostMessage(m);
    });
  }

  /* ============================================================
   * 绑定 / 启动
   * ============================================================ */
  function bindEndButtons() {
    $('againBtn').addEventListener('click', function () { if (IN_FEED && feed.mode !== 'human') return; startHumanLife(); });
    $('shareBtn').addEventListener('click', function () {
      if (!S.summary) return;
      S.cardKind = 'life';
      try { S.cardDataUrl = buildCardImage(S.summary); } catch (e) { return; }
      var sm = S.summary;
      S.cardNoteText = '我在《人间一趟》里随机活了一生：' + sm.place + '，' + sm.birthYear + '年生，享年' + sm.age + '岁，' + sm.job + '。' + sm.summaryLine + '。这一生最幸福的时刻在 ' + (sm.history.length ? bestAgeOf(sm) + ' 岁' : '小时候') + '。如果换一个地区、家庭或选择，人生会变成什么样？';
      $('cardImg').src = S.cardDataUrl;
      addClass($('cardOverlay'), 'on');
      updateShareButtons();
      if (IN_FEED) send('activity');
    });
    $('homeBtn').addEventListener('click', function () {
      if (IN_FEED && feed.mode !== 'human') return;
      clearTimer(); stopReel(); hideCardOverlay(); showScreen('intro'); refreshIntroRecords();
    });
    $('reelSkip').addEventListener('click', function (e) { e.stopPropagation(); if (S.waiting === 'reel' && S.reelEndFn) S.reelEndFn(); });
    $('reelWrap').addEventListener('click', function () { if (S.waiting === 'reel' && S.reelEndFn) S.reelEndFn(); });
  }

  function bindTouchFeel() {
    var clear = function (el) { if (el) removeClass(el, 'pressed'); };
    document.addEventListener('touchstart', function (e) {
      var el = e.target;
      while (el && el !== document.body && !(el.tagName === 'BUTTON' || hasClass(el, 'optBtn'))) el = el.parentNode;
      if (el && el.tagName === 'BUTTON') addClass(el, 'pressed');
    }, { passive: true });
    document.addEventListener('touchend', function (e) {
      var el = e.target;
      while (el && el !== document.body && !(el.tagName === 'BUTTON' || hasClass(el, 'optBtn'))) el = el.parentNode;
      if (el && el.tagName === 'BUTTON') clear(el);
    }, { passive: true });
    document.addEventListener('touchcancel', function (e) {
      var el = e.target;
      while (el && el !== document.body && !(el.tagName === 'BUTTON' || hasClass(el, 'optBtn'))) el = el.parentNode;
      if (el && el.tagName === 'BUTTON') clear(el);
    }, { passive: true });
  }

  function boot() {
    drawStars(); startCounters(); buildDist(); bindTouchFeel();
    bindIntro(); bindBirthScreen(); bindSpeed(); bindFocus(); bindCheckpoint(); bindEndButtons(); bindCardOverlay(); bindHost();
    loadRecords(function () {
      refreshIntroRecords();
      if (IN_FEED) {
        feed.ready = true;
        startDemo();
        if (feed.running && feed.mode === 'ai') resumeAfterPause();
        send('ready', snapshot());
      } else showScreen('intro');
    });
    setInterval(function () { if (IN_FEED && feed.ready && feed.running && !document.hidden) pushState(false); }, 800);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) clearTimer();
      else if (feed.running && !S.paused) resumeAfterPause();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
