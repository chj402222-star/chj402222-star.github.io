/* 부적 선물 웹페이지(v2.20). 앱이 없는 받는 사람도 앱과 같은 봉투 열기 연출을 겪게 한다.
 *
 * - 연출 순서·시간·자리 값은 앱(app/lib/features/gift/envelope.dart)과 같다. 값은 data.js(빌드가 다트 소스에서 읽은 것)에서 온다.
 * - 부적 그림은 앱의 paintTalismanBand(app/lib/features/talisman/talisman_painter.dart)를 그대로 옮겨 캔버스에 그린다.
 * - 선물 내용은 주소의 # 뒷부분에만 있다. 이 스크립트는 바깥으로 아무것도 보내지 않는다(같은 곳의 그림·글꼴·소리만 받는다).
 * - 할매 목소리와 효과음은 봉투를 누른 뒤에만 난다.
 */
(function () {
  'use strict';
  var D = window.OKJA_DATA, C = window.OkjaGift;
  if (!D || !C) return;
  C.setTalismanIds(Object.keys(D.talismans));

  var Gm = D.geometry, ART = D.artAspect;
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ua = navigator.userAgent || '';
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/i.test(ua);
  var inKakao = /KAKAOTALK/i.test(ua);
  var inApp = inKakao || /; wv\)|NAVER\(inapp|Instagram|FBAN|FBAV|Line\//i.test(ua);
  // 라인·인스타그램 안 브라우저(v2.24): 저장이 막히면 기본 브라우저로 열라고만 안내한다.
  var inLineOrInsta = /Instagram|Line\//i.test(ua);
  // 카카오톡에서 "부적 저장하기"를 눌러 기본 브라우저로 넘어왔다는 표시(v2.24). 선물 내용 뒤에 붙인다.
  // 선물 읽기는 # 뒤의 영문·숫자·-·_ 까지만 읽으므로 점(.)부터는 읽기에 끼지 않는다.
  var EXTERNAL_MARK = '.b';
  var cameFromKakao = location.hash.length > EXTERNAL_MARK.length + 1 && location.hash.slice(-EXTERNAL_MARK.length) === EXTERNAL_MARK;
  var $ = function (id) { return document.getElementById(id); };
  var page = $('page'), stage = $('stage'), canvas = $('canvas'), ctx = canvas.getContext('2d');

  // ── 곡선(Flutter 의 Curves 와 같은 값) ─────────────────────────────
  function cubic(a, b, c, d) {
    function ev(p1, p2, m) { return 3 * p1 * (1 - m) * (1 - m) * m + 3 * p2 * (1 - m) * m * m + m * m * m; }
    return function (t) {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      var lo = 0, hi = 1;
      for (var i = 0; i < 40; i++) {
        var mid = (lo + hi) / 2, est = ev(a, c, mid);
        if (Math.abs(t - est) < 0.001) return ev(b, d, mid);
        if (est < t) lo = mid; else hi = mid;
      }
      return ev(b, d, (lo + hi) / 2);
    };
  }
  var easeOutBack = cubic(0.175, 0.885, 0.32, 1.275);
  var easeOutCubic = cubic(0.215, 0.61, 0.355, 1.0);
  var easeInOutCubic = cubic(0.645, 0.045, 0.355, 1.0);
  var easeInOut = cubic(0.42, 0.0, 0.58, 1.0);
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function seg(t, a, b) { return clamp((t - a) / (b - a), 0, 1); }
  function lerp2(p, q, t) { return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; }

  /** 봉투를 누른 뒤 ms 밀리초의 순간(앱의 EnvelopeFrame.at). */
  function frameAt(ms) {
    return {
      closed: 1 - seg(ms, 0, 140),
      flap: easeOutBack(seg(ms, 60, 560)),
      seal: seg(ms, 0, 700),
      rise: easeOutCubic(seg(ms, 600, 1400)),
      out: easeInOutCubic(seg(ms, 1350, Gm.openMs)),
    };
  }

  // ── 부적 글씨(앱의 composeTalismanText·talismanNameLines·paintTalismanBand) ──
  function chars(s) { return Array.from(s); }
  function composeText(g) {
    return {
      name: g.n,
      zodiac: g.z == null ? null : D.zodiac[g.z % 12] + '띠',
      date: g.d[0] + '년 ' + g.d[1] + '월 ' + g.d[2] + '일',
    };
  }
  function nameScale(len) { return len <= 4 ? 1.0 : len <= 6 ? 0.85 : 0.7; }
  function nameLines(name) {
    var r = chars(name);
    if (r.length <= D.oneLineMax) return [name];
    var spaces = [];
    r.forEach(function (ch, i) { if (ch === ' ') spaces.push(i); });
    if (!spaces.length) return [name];
    var mid = r.length / 2, cut = spaces[0];
    spaces.forEach(function (s) { if (Math.abs(s - mid) < Math.abs(cut - mid)) cut = s; });
    return [r.slice(0, cut).join(''), r.slice(cut + 1).join('')];
  }
  function bandLines(t) {
    var sub = [t.zodiac, t.date].filter(function (s) { return s; }).join(' · ');
    return t.name == null ? [sub, null] : [t.name, sub];
  }
  var M = D.fontMetrics, ASC = M.ascent / (M.ascent + M.descent);
  function font(size) { return '700 ' + size + 'px OkjaBrush, OkjaHanja, serif'; }
  function measure(x, text, size) { x.font = font(size); return x.measureText(text).width; }
  /** 앱의 _layoutText(줄 높이 1.1, 한 줄, 넘치면 잘라 내지 않고 칸에 맞게 글자를 줄임, v2.23)를 가운데 [cx, cy]에 쓴다. 쓴 너비를 돌려준다. */
  function drawLine(x, text, size, color, cx, cy, maxWidth) {
    x.font = font(size);
    var w = x.measureText(text).width;
    if (maxWidth && w > maxWidth) {
      size = size * maxWidth / w * 0.98;
      x.font = font(size);
      w = x.measureText(text).width;
    }
    var top = cy - (1.1 * size) / 2;
    x.fillStyle = color;
    x.textBaseline = 'alphabetic';
    x.textAlign = 'left';
    x.fillText(text, cx - w / 2, top + 1.1 * size * ASC);
    return w;
  }
  function paintBand(x, W, H, lay, t) {
    var b = { l: lay.band[0] * W, t: lay.band[1] * H, r: lay.band[2] * W, b: lay.band[3] * H };
    b.w = b.r - b.l; b.h = b.b - b.t;
    var area = { cx: b.l + b.w / 2, w: b.w * 0.68 };
    var bl = bandLines(t), first = bl[0], second = bl[1];
    var ink = D.painter.ink;
    var sealSide = b.h * 0.34, sealCx = b.r - b.w * 0.075, sealCy = b.t + b.h * 0.34;
    if (first) {
      var named = second != null;
      var lines = named ? nameLines(first) : [first];
      var two = lines.length === 2;
      var base = two ? b.h * 0.24 : b.h * (named ? 0.36 : 0.24) * (named ? nameScale(chars(first).length) : 1.0);
      var widest = 0;
      lines.forEach(function (l) { widest = Math.max(widest, measure(x, l, base)); });
      var size = widest > area.w ? (base * area.w / widest) * 0.98 : base;
      var sealLeft = sealCx - sealSide / 2;
      for (var i = 0; i < 10 && area.cx + (widest * size) / base / 2 + size * D.painter.sealGap > sealLeft; i++) size *= 0.92;
      var centers = two ? [0.19, 0.45] : [named ? 0.38 : 0.5];
      lines.forEach(function (l, j) { drawLine(x, l, size, ink, area.cx, b.t + b.h * centers[j], area.w); });
    }
    if (second) {
      var low = nameLines(first).length === 2;
      drawLine(x, second, b.h * 0.165, ink, area.cx, b.t + b.h * (low ? 0.785 : 0.76), area.w);
    }
    // 도장: 띠의 오른쪽 위.
    x.save();
    x.globalAlpha = 0.95;
    x.fillStyle = D.painter.seal;
    roundRect(x, sealCx - sealSide / 2, sealCy - sealSide / 2, sealSide, sealSide, sealSide * 0.14);
    x.fill();
    x.restore();
    drawLine(x, '옥자', sealSide * 0.36, '#ffffff', sealCx, sealCy, 0);
  }
  function roundRect(x, l, t, w, h, r) {
    x.beginPath();
    x.moveTo(l + r, t);
    x.arcTo(l + w, t, l + w, t + h, r);
    x.arcTo(l + w, t + h, l, t + h, r);
    x.arcTo(l, t + h, l, t, r);
    x.arcTo(l, t, l + w, t, r);
    x.closePath();
  }
  /** 부적 한 장(그림 + 띠의 글씨 + 도장). rounded 이면 화면용(모서리를 둥글게). */
  function renderTalisman(width, rounded) {
    var W = Math.max(1, Math.round(width)), H = Math.round(W / ART);
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    var x = c.getContext('2d');
    // v2.22: 그림은 배경을 뺀 종이라 화면에서는 바탕을 칠하지 않고, 앱처럼 옅은 그림자만 깐다.
    x.imageSmoothingQuality = 'high';
    if (!rounded) {
      // 저장(JPEG)용: 비치는 가장자리가 검게 나오지 않게 앱 배경화면과 같은 밤하늘 색을 깐다.
      var sky = x.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, D.painter.skyTop);
      sky.addColorStop(1, D.painter.skyBottom);
      x.fillStyle = sky;
      x.fillRect(0, 0, W, H);
    }
    x.save();
    x.shadowColor = 'rgba(42, 22, 8, 0.18)';
    x.shadowBlur = Math.max(3, W * 0.035);
    x.shadowOffsetY = Math.max(1.5, W * 0.012);
    x.drawImage(imgs.art, 0, 0, W, H);
    x.restore();
    paintBand(x, W, H, lay, text);
    return c;
  }

  // ── 선물 읽기 ───────────────────────────────────────────────────────
  var gift = C.fromLink(location.href);
  var def = gift && D.talismans[gift.t];
  var lay = def && D.layouts[def.art];
  var text = gift && composeText(gift);
  var payload = gift ? C.encode(gift) : null;
  var colorName = gift ? { r: 'red', n: 'navy', g: 'gold' }[gift.c] : null;

  // 플레이 주소(v2.40 후속): 앱의 web_mode.dart kPlayStage 에 따라 테스트 참여 주소 또는 스토어 주소(build.cjs 가 넣음).
  var PLAY = D.playUrl;
  // 웹 버전(v2.39): 아이폰·PC 는 플레이 대신 웹 버전으로 보낸다. 안드로이드는 그대로 플레이(앱).
  var WEB_APP = '/app/';
  function playUrl(medium) {
    // 테스트 참여 주소는 설치 추천 정보(referrer)를 넘기지 않으므로 그대로 보낸다.
    if (D.playTesting) return PLAY;
    var ref = 'utm_source=okja_gift&utm_medium=' + medium + (payload ? '&gift=' + payload : '');
    return PLAY + '&referrer=' + encodeURIComponent(ref);
  }
  /** 안드로이드: 앱이 있으면 앱에서 선물을 열고(okja://open/gift), 없으면 설치 추천 정보에 선물을 실어 플레이로 간다. */
  function getUrl() {
    if (!isAndroid) return WEB_APP;
    if (payload) {
      return 'intent://open/gift?p=' + payload + '#Intent;scheme=okja;package=' + D.packageId + ';S.browser_fallback_url=' + encodeURIComponent(playUrl('gift_page')) + ';end';
    }
    return playUrl('gift_page');
  }

  window.addEventListener('hashchange', function () { location.reload(); });

  /** 할매 한마디를 문장 덩어리(.u)로 나눠 넣는다(v2.40 후속): 줄은 문장 사이에서 먼저 바뀐다. */
  function putLine(id, text) {
    var el = $(id);
    el.textContent = '';
    var cur = '';
    var parts = String(text || '').split(' ');
    var chunks = [];
    for (var i = 0; i < parts.length; i++) {
      cur += (cur ? ' ' : '') + parts[i];
      if (/[.?!…~]$/.test(parts[i])) { chunks.push(cur); cur = ''; }
    }
    if (cur) chunks.push(cur);
    chunks.forEach(function (s, k) {
      if (k) el.appendChild(document.createTextNode(' '));
      var sp = document.createElement('span');
      sp.className = 'u';
      sp.textContent = s;
      el.appendChild(sp);
    });
  }

  function setLine(which) {
    $('line-a').classList.toggle('off', which !== 'a');
    $('line-b').classList.toggle('off', which !== 'b');
    $('line-a').setAttribute('aria-hidden', which === 'a' ? 'false' : 'true');
    $('line-b').setAttribute('aria-hidden', which === 'b' ? 'false' : 'true');
  }

  // 주소만으로 열었을 때(# 뒤도 ?p= 도 없음, v2.23): 찢어진 봉투가 아니라 맞이 화면과 예시 선물.
  var noPayload = location.hash.replace(/^#/, '').trim() === '' && !/[?&]p=/.test(location.search);
  if (!gift && noPayload) {
    putLine('line-a', D.lines.empty);
    putLine('line-b', '');
    setLine('a');
    document.title = '옥자할매 부적 선물 · 옥자할매 운세집';
    stage.hidden = true;
    $('slot').hidden = true;
    $('welcome').hidden = false;
    $('welcome-get').href = isAndroid ? playUrl('gift_home') : WEB_APP;
    $('welcome-demo').addEventListener('click', function (e) {
      e.preventDefault();
      var t = new Date();
      window.scrollTo(0, 0);
      // 예시: 할매가 구경 온 사람에게 보내는 소원성취 부적(오늘 날짜). 링크가 바뀌면 페이지가 다시 읽힌다.
      location.hash = C.encode({ t: 'TAL.THEME.WISH', n: '마음속 소원', z: null, d: [t.getFullYear(), t.getMonth() + 1, t.getDate()], f: '옥자할매', m: '구경 와 줘서 고맙구먼', c: 'n' });
    });
    page.classList.remove('loading');
    return;
  }

  if (!gift || !def || !lay) {
    // 찢어진 봉투.
    putLine('line-a', D.lines.broken);
    putLine('line-b', '');
    setLine('a');
    document.title = '봉투가 찢어졌어요 · 옥자할매 운세집';
    stage.hidden = true;
    $('slot').hidden = true;
    $('broken').hidden = false;
    $('broken-get').href = isAndroid ? playUrl('broken_page') : WEB_APP;
    page.classList.remove('loading');
    return;
  }

  // 이 부적에 담긴 뜻(v2.24): 저장 버튼 위 접히는 칸. 앱 상세 화면과 같은 글.
  if (def.meaning) {
    $('meaning-title').textContent = D.meaningTitle;
    $('meaning-body').textContent = def.meaning.body;
    $('meaning-when-title').textContent = D.meaningWhenTitle;
    def.meaning.when.forEach(function (w) {
      var li = document.createElement('li');
      li.textContent = w;
      $('meaning-when').appendChild(li);
    });
    $('meaning').hidden = false;
    // 펼치면 아래 칸이 길어진다. 무대(봉투·부적·카드)가 줄어 카드가 가려지지 않게, 펼치기 직전 높이로 묶고 페이지가 길어지게 한다.
    $('meaning-title').addEventListener('click', function () {
      if (!stage.style.flex) stage.style.flex = '0 0 ' + stage.clientHeight + 'px';
    });
  }

  // ── 그림·글꼴·소리 받기 ─────────────────────────────────────────────
  var imgs = {};
  function loadImg(key, src) {
    return new Promise(function (res) {
      var im = new Image();
      im.decoding = 'async';
      im.onload = function () { imgs[key] = im; res(im); };
      im.onerror = function () { res(null); };
      im.src = src;
    });
  }
  function loadFonts(str) {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    var p = document.fonts.load('700 32px OkjaBrush, OkjaHanja', str).catch(function () {});
    return Promise.race([p, new Promise(function (r) { setTimeout(r, 4000); })]);
  }
  var talismanText = [text.name, text.zodiac, text.date, '옥자', '…'].filter(Boolean).join('');
  var closedReady = Promise.all([loadImg('closed', 'img/envelope_' + colorName + '_closed.webp'), loadFonts((gift.f || '') + ' 드림')]);
  var allReady = Promise.all([
    closedReady,
    loadImg('open', 'img/envelope_' + colorName + '_open.webp'),
    loadImg('seal', 'img/envelope_seal.webp'),
    loadImg('art', 'art/' + def.art + '.webp'),
    def.free ? null : loadImg('shine', 'art/shine_' + def.art + '.png'),
    loadFonts(talismanText),
  ]);

  // 효과음은 누른 뒤에 Web Audio 로 낸다(아이폰은 누른 순간에 소리 장치를 열어야 나중 소리도 난다).
  var actx = null, raw = {}, buffers = {};
  function fetchSound(key, url) {
    if (!window.fetch) return;
    fetch(url).then(function (r) { return r.ok ? r.arrayBuffer() : null; }).then(function (b) { if (b) raw[key] = b; }).catch(function () {});
  }
  fetchSound('paper', 'sfx/paper_unfold.wav');
  fetchSound('sparkle', 'sfx/sparkle.wav');
  // 목소리: mp3 가 있으면 mp3(아이폰 사파리), 없으면 ogg.
  var revealVoice = D.voice.reveal && (D.voice.reveal.mp3 || D.voice.reveal.ogg);
  if (revealVoice) fetchSound('voice', revealVoice);
  function unlockAudio() {
    try {
      var A = window.AudioContext || window.webkitAudioContext;
      if (!A) return;
      if (!actx) actx = new A();
      if (actx.resume) actx.resume();
    } catch (e) { actx = null; }
  }
  function play(key, delay) {
    if (!actx) return;
    var start = function (buf) {
      try {
        var s = actx.createBufferSource();
        s.buffer = buf;
        s.connect(actx.destination);
        s.start(actx.currentTime + (delay || 0) / 1000);
      } catch (e) {}
    };
    if (buffers[key]) return start(buffers[key]);
    if (!raw[key]) return;
    var data = raw[key];
    raw[key] = null;
    try {
      var p = actx.decodeAudioData(data, function (buf) { buffers[key] = buf; start(buf); }, function () {});
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }

  // ── 상태 ───────────────────────────────────────────────────────────
  var phase = 'idle'; // idle → opening → revealed
  var ready = false, pending = false;
  var openStart = 0, revealAt = 0, wobbleStart = -1e9, twinkleStart = -1e9, shineStart = -1e9;
  var wobbleTimer = null, raf = 0;
  var talismanCanvas = null, talismanW = 0, shineCanvas = null;
  var dpr = Math.min(window.devicePixelRatio || 1, 3);
  var openDur = reduced ? Gm.fadeMs : Gm.openMs;

  putLine('line-a', D.lines.open);
  putLine('line-b', D.lines.reveal);
  setLine('a');
  $('card-from').textContent = gift.f ? gift.f + ' 님이 보낸 부적이에요' : '누군가 보낸 부적이에요';
  $('card-message').textContent = gift.m || '';
  $('open').setAttribute('aria-label', (gift.f ? gift.f + ' 님이 보낸 ' : '') + '선물 봉투. 눌러서 열어 보세요.');
  var get = $('get');
  get.href = getUrl();
  // [앱에서 열기](v2.35): 옛 주소(chj402222-star.github.io)의 선물 링크는 새 주소로 넘어온 뒤라 앱 링크로 바로 열리지 않는다.
  // 앱이 있으면 이 버튼으로 앱에서 열고(okja://open/gift), 없으면 플레이로 간다. 안드로이드에서만.
  if (isAndroid && payload) {
    var openApp = $('open-app');
    openApp.href = getUrl();
    openApp.hidden = false;
  }

  function currentFrame(now) {
    if (phase === 'idle') return { closed: 1, flap: 0, seal: 0, rise: 0, out: 0 };
    if (phase === 'revealed') return { closed: 0, flap: 1, seal: 1, rise: 1, out: 1 };
    var ms = now - openStart;
    if (reduced) {
      var v = clamp(ms / Gm.fadeMs, 0, 1);
      return { closed: 1 - v, flap: 0, seal: 0, rise: 1, out: 1 };
    }
    return frameAt(ms);
  }
  function wobbleAngle(now) {
    var t = (now - wobbleStart) / Gm.shakeMs;
    return phase === 'idle' && t > 0 && t < 1 ? Math.sin(t * Math.PI * 3) * (1 - t) * 0.045 : 0;
  }
  function animating(now) {
    return (
      phase === 'opening' ||
      now - wobbleStart < Gm.shakeMs ||
      (phase === 'revealed' && (now - revealAt < Gm.cardMs || now - twinkleStart < 1400 || now - shineStart < 2200 * 3))
    );
  }
  function kick() {
    if (!raf) raf = requestAnimationFrame(loop);
  }
  function loop(now) {
    raf = 0;
    if (phase === 'opening' && now - openStart >= openDur) reveal(now);
    draw(now);
    if (animating(now)) kick();
  }

  // ── 그리기(앱의 EnvelopeStage._stage) ─────────────────────────────
  var lastW = 0, lastH = 0;
  function draw(now) {
    var w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    if (w !== lastW || h !== lastH || canvas.width !== Math.round(w * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      lastW = w; lastH = h;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    var f = currentFrame(now);
    var ew = Math.min(w * 0.74, h * 0.86 * Gm.aspect), eh = ew / Gm.aspect;
    var rx = (w - ew) / 2, ry = (h - eh) / 2 + eh * 0.03;
    var ey = ry + f.out * h * 0.55;
    var envOpacity = 1 - seg(f.out, 0.15, 0.8);
    var cardSpace = Math.min(h * 0.3, 140);
    var tf = Math.min(w * 0.68, (h - cardSpace) * 0.92 * ART);
    var tin = ew * Gm.talismanInside, tinH = tin / ART;
    var vb = Gm.vLine[1][1];
    var start = [rx + ew / 2, ry + (vb + 0.006) * eh + tinH / 2];
    var risen = [rx + ew / 2, ry + (vb - 0.012) * eh - tinH / 2];
    var center = [w / 2, (h - cardSpace) / 2];
    var width = reduced ? tf : tin + (tf - tin) * f.out;
    var at = reduced ? center : lerp2(lerp2(start, risen, f.rise), center, f.out);
    var fade = reduced ? 1 - f.closed : 1;

    // 누르는 자리(봉투)와 다 나온 부적의 설명 자리.
    var btn = $('open');
    btn.style.left = rx + 'px'; btn.style.top = ry + 'px'; btn.style.width = ew + 'px'; btn.style.height = eh + 'px';
    var lab = $('talisman-label');
    lab.style.left = center[0] - tf / 2 + 'px'; lab.style.top = center[1] - tf / ART / 2 + 'px';
    lab.style.width = tf + 'px'; lab.style.height = tf / ART + 'px';

    // 화면 크기에 맞춘 부적(한 번 그려 두고 늘였다 줄였다 한다).
    if (ready && Math.abs(talismanW - tf * dpr) > 2) {
      talismanW = tf * dpr;
      talismanCanvas = renderTalisman(Math.min(talismanW, imgs.art.naturalWidth || talismanW), true);
    }

    if (envOpacity > 0) {
      ctx.save();
      ctx.globalAlpha = reduced ? (f.closed > 0 ? 1 : 0) : envOpacity;
      var px = rx + ew / 2, py = ey + eh * 0.92;
      ctx.translate(px, py);
      ctx.rotate(wobbleAngle(now));
      ctx.translate(-px, -py);
      if (f.closed < 1 && !reduced && imgs.open) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(rx - ew, ey + Gm.hinge * eh, ew * 3, (1 - Gm.hinge) * eh);
        ctx.clip();
        ctx.drawImage(imgs.open, rx, ey, ew, eh);
        ctx.restore();
        var flap = clamp(f.flap, 0, 1.2), hy = ey + Gm.hinge * eh;
        if (flap > 0) {
          ctx.save();
          ctx.translate(0, hy);
          ctx.scale(1, flap);
          ctx.translate(0, -hy);
          ctx.beginPath();
          ctx.rect(rx - ew, ey, ew * 3, Gm.hinge * eh);
          ctx.clip();
          ctx.drawImage(imgs.open, rx, ey, ew, eh);
          ctx.restore();
        }
      }
      if (f.closed > 0 && imgs.closed) {
        ctx.globalAlpha *= f.closed;
        ctx.drawImage(imgs.closed, rx, ey, ew, eh);
        if (gift.f) drawSender(rx, ey, ew, eh);
      }
      ctx.restore();
    }

    if ((f.rise > 0 || f.out > 0) && talismanCanvas) {
      ctx.save();
      if (!reduced) clipAboveV(rx, ey, ew, eh);
      ctx.globalAlpha = clamp(fade, 0, 1);
      var dw = width, dh = width / ART;
      ctx.drawImage(talismanCanvas, at[0] - dw / 2, at[1] - dh / 2, dw, dh);
      if (phase === 'revealed' && now - shineStart < 2200 * 3) drawShine(now, at[0] - dw / 2, at[1] - dh / 2, dw, dh);
      ctx.restore();
    }

    if (!reduced && phase === 'opening' && f.seal > 0 && f.seal < 1 && imgs.seal) {
      var s = f.seal, sc = Gm.seal[gift.c];
      var spW = (ew * Gm.sealWidth) / Gm.spriteWaxWidth, spH = spW / Gm.spriteAspect;
      ctx.save();
      ctx.globalAlpha = 1 - seg(s, 0.55, 1);
      ctx.translate(rx + sc[0] * ew, ry + sc[1] * eh);
      ctx.translate(ew * 0.08 * s, h * 0.7 * s * s);
      ctx.rotate(Gm.spriteAngle + 3.5 * s);
      ctx.drawImage(imgs.seal, -Gm.spriteWax[0] * spW, -Gm.spriteWax[1] * spH, spW, spH);
      ctx.restore();
    }

    var tw = (now - twinkleStart) / 1400;
    if (tw > 0 && tw < 1) drawTwinkle(center[0] - tf / 2, center[1] - tf / ART / 2, tf, tf / ART, tw);

    // 메시지 카드: 아래에서 올라온다.
    if (phase === 'revealed') {
      var cv = reduced ? 1 : clamp((now - revealAt) / Gm.cardMs, 0, 1);
      var card = $('card');
      card.style.transform = 'translateY(' + (1 - easeOutCubic(cv)) * 120 + '%)';
      card.style.opacity = String(cv);
    }
  }

  function drawSender(rx, ey, ew, eh) {
    var size = ew * 0.075, label = gift.f + ' 드림';
    ctx.font = font(size);
    var tw = ctx.measureText(label).width, maxW = ew * Gm.senderMaxWidth;
    var k = tw > maxW ? maxW / tw : 1;
    var lineH = size * k * ((M.ascent + M.descent) / M.unitsPerEm);
    var cy = ey + (eh - lineH) * Gm.senderY + lineH / 2;
    ctx.save();
    ctx.translate(rx + ew / 2, cy);
    ctx.scale(k, k);
    drawLine(ctx, label, size, gift.c === 'g' ? D.colors.envelopeDarkInk : D.colors.envelopeGoldInk, 0, 0, 0);
    ctx.restore();
  }

  function clipAboveV(rx, ey, ew, eh) {
    var far = 100000, v = Gm.vLine;
    var p = function (o) { return [rx + o[0] * ew, ey + o[1] * eh]; };
    ctx.beginPath();
    ctx.moveTo(-far, -far);
    ctx.lineTo(far, -far);
    ctx.lineTo(far, p(v[v.length - 1])[1]);
    for (var i = v.length - 1; i >= 0; i--) { var q = p(v[i]); ctx.lineTo(q[0], q[1]); }
    ctx.lineTo(-far, p(v[0])[1]);
    ctx.closePath();
    ctx.clip();
  }

  // 금박 반짝임(유료 부적): 빛 띠가 왼쪽 위에서 오른쪽 아래로 세 번 지나간다(앱의 TalismanView).
  function drawShine(now, x, y, w, h) {
    if (!imgs.shine) return;
    var t = (((now - shineStart) / 2200) % 1 + 1) % 1;
    var c = -0.4 + 1.8 * easeInOut(t);
    if (!shineCanvas) shineCanvas = document.createElement('canvas');
    var W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr));
    if (shineCanvas.width !== W || shineCanvas.height !== H) { shineCanvas.width = W; shineCanvas.height = H; }
    var s = shineCanvas.getContext('2d');
    s.globalCompositeOperation = 'source-over';
    s.clearRect(0, 0, W, H);
    var g = s.createLinearGradient(0, 0, W, H);
    g.addColorStop(clamp(c - 0.16, 0, 1), 'rgba(255,255,255,0)');
    g.addColorStop(clamp(c, 0, 1), 'rgba(255,253,240,0.94)');
    g.addColorStop(clamp(c + 0.16, 0, 1), 'rgba(255,255,255,0)');
    s.fillStyle = g;
    s.fillRect(0, 0, W, H);
    s.globalCompositeOperation = 'destination-in';
    s.drawImage(imgs.shine, 0, 0, W, H);
    s.globalCompositeOperation = 'source-over';
    ctx.drawImage(shineCanvas, x, y, w, h);
  }

  var STARS = [[-0.08, 0.10, 0.00], [1.06, 0.18, 0.08], [0.12, -0.05, 0.16], [0.92, 0.02, 0.24], [-0.10, 0.55, 0.30], [1.09, 0.62, 0.36], [0.50, -0.07, 0.44], [-0.04, 0.92, 0.50], [1.04, 0.95, 0.58]];
  function drawTwinkle(l, t, w, h, v) {
    var r0 = w * 0.06;
    STARS.forEach(function (st) {
      var local = clamp((v - st[2]) / 0.4, 0, 1);
      if (local <= 0 || local >= 1) return;
      var k = Math.sin(local * Math.PI), cx = l + st[0] * w, cy = t + st[1] * h, r = r0 * k;
      ctx.save();
      ctx.globalAlpha = k;
      ctx.fillStyle = D.colors.sparkle;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.quadraticCurveTo(cx, cy, cx + r, cy);
      ctx.quadraticCurveTo(cx, cy, cx, cy + r);
      ctx.quadraticCurveTo(cx, cy, cx - r, cy);
      ctx.quadraticCurveTo(cx, cy, cx, cy - r);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });
  }

  // ── 흐름 ───────────────────────────────────────────────────────────
  function startWobble() {
    if (reduced || wobbleTimer) return;
    wobbleTimer = setInterval(function () {
      if (phase !== 'idle') return;
      wobbleStart = performance.now();
      kick();
    }, Gm.wobbleMs);
  }
  function beginOpen() {
    phase = 'opening';
    openStart = performance.now();
    if (wobbleTimer) { clearInterval(wobbleTimer); wobbleTimer = null; }
    play('paper');
    $('hint').hidden = true;
    $('skip').hidden = false;
    $('open').disabled = true;
    kick();
  }
  function reveal(now) {
    if (phase === 'revealed') return;
    phase = 'revealed';
    revealAt = now;
    play('sparkle');
    if (revealVoice) play('voice', 250);
    if (navigator.vibrate) { try { navigator.vibrate(40); } catch (e) {} }
    if (!reduced) {
      twinkleStart = now;
      if (!def.free) shineStart = now;
    }
    setLine('b');
    $('skip').hidden = true;
    $('open').hidden = true;
    var lab = $('talisman-label');
    lab.hidden = false;
    lab.setAttribute('aria-label', def.name + '. ' + [text.name, text.zodiac, text.date].filter(Boolean).join(', '));
    $('card').hidden = false;
    $('actions').hidden = false;
    if (reduced) {
      $('card').style.transform = 'none';
      $('card').style.opacity = '1';
    }
    kick();
    // 반짝임이 끝난 뒤 조용할 때 저장용 그림을 만들어 둔다.
    setTimeout(prepareSave, reduced ? 100 : 1600);
  }
  $('open').addEventListener('click', function () {
    if (phase !== 'idle') return;
    unlockAudio();
    if (ready) beginOpen();
    else { pending = true; $('hint').textContent = '봉투를 여는 중이에요…'; }
  });
  $('skip').addEventListener('click', function () {
    if (phase !== 'opening') return;
    openStart = performance.now() - openDur;
    kick();
  });

  // ── 저장하기 ───────────────────────────────────────────────────────
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.hidden = true; }, 3500);
  }
  var overlayUrl = null;
  function showOverlay(blob, hint) {
    if (overlayUrl) URL.revokeObjectURL(overlayUrl);
    overlayUrl = URL.createObjectURL(blob);
    $('overlay-img').src = overlayUrl;
    $('overlay-hint').textContent = hint;
    var ext = $('overlay-ext');
    if (inKakao) {
      // 카카오톡 안의 브라우저는 내려받기가 막혀 있을 때가 있다: 휴대폰 기본 브라우저로 이 페이지를 연다.
      ext.hidden = false;
      ext.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href);
    }
    $('overlay').hidden = false;
    $('overlay-close').focus();
  }
  $('overlay-close').addEventListener('click', function () { $('overlay').hidden = true; $('save').focus(); });
  // 저장할 그림은 부적이 나온 뒤 미리 만들어 둔다. 아이폰 사파리는 누른 순간에 바로 공유 창을 불러야 해서
  // (그림을 만드느라 기다리면 "누름"이 식어 공유 창이 막힌다), 누를 때는 만들어 둔 파일을 곧장 넘긴다.
  // 사진첩에 넣을 그림이라 JPEG(품질 0.92)로 만든다(PNG 는 3MB가 넘어 느리다).
  var SAVE_NAME = 'okja_talisman_gift.jpg';
  var saveBlob = null, saveWaiters = [];
  function prepareSave() {
    if (saveBlob || prepareSave.started || !ready) return;
    prepareSave.started = true;
    var full = renderTalisman(imgs.art.naturalWidth || 1020, false);
    full.toBlob(function (blob) {
      prepareSave.started = false;
      saveBlob = blob;
      var ws = saveWaiters;
      saveWaiters = [];
      ws.forEach(function (w) { w(blob); });
    }, 'image/jpeg', 0.92);
  }
  function deliver(blob, viaTap) {
    if (!blob) return toast('그림을 만들지 못했어요. 잠시 뒤에 다시 해 보세요.');
    var file = null;
    try { file = new File([blob], SAVE_NAME, { type: 'image/jpeg' }); } catch (e) {}
    // 아이폰: 공유 창의 "이미지 저장"으로 사진첩에 넣는다.
    if (isIOS && viaTap && file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file] }).catch(function (e) {
        if (!e || e.name !== 'AbortError') showOverlay(blob, '그림을 길게 눌러 "사진 앱에 저장"을 골라 주세요.');
      });
      return;
    }
    if (!inApp && !isIOS) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = SAVE_NAME;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      showOverlay(blob, '다운로드 폴더에 저장돼요(갤러리에서도 보여요). 안 보이면 그림을 길게 눌러 저장해 주세요.');
      return;
    }
    showOverlay(blob, isIOS ? '그림을 길게 눌러 "사진 앱에 저장"을 골라 주세요.' : '그림을 길게 눌러 저장해 주세요.');
  }
  // 카카오톡 안 브라우저는 그림 저장(data:/blob:)을 막는다(v2.24). 같은 주소를 기본 브라우저로 연다.
  function openOutsideKakao() {
    var url = location.href.split('#')[0] + '#' + payload + EXTERNAL_MARK;
    location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(url);
  }
  if (inKakao) {
    $('save-note').textContent = '카카오톡에서는 저장이 막혀 있어 기본 브라우저로 열어 드려요.';
    $('save-note').hidden = false;
  } else if (inLineOrInsta) {
    $('save-note').textContent = '저장이 안 되면 오른쪽 위 메뉴에서 "기본 브라우저로 열기"를 눌러 주세요.';
    $('save-note').hidden = false;
  }
  $('save').addEventListener('click', function () {
    if (inKakao) return openOutsideKakao();
    if (!ready) return;
    if (saveBlob) return deliver(saveBlob, true);
    // 아직 만드는 중: 다 되면 넘긴다(아이폰은 이때 공유 창 대신 길게 눌러 저장하는 창을 띄운다).
    saveWaiters.push(function (b) { deliver(b, false); });
    prepareSave();
  });

  // ── 시작 ───────────────────────────────────────────────────────────
  if (window.ResizeObserver) new ResizeObserver(function () { kick(); }).observe(stage);
  else window.addEventListener('resize', kick);

  closedReady.then(function () {
    page.classList.remove('loading');
    if (cameFromKakao) return kick();
    $('hint').hidden = false;
    startWobble();
    kick();
  });
  allReady.then(function () {
    if (!imgs.art) {
      // 그림을 받지 못했다(연결 끊김 등).
      $('hint').hidden = false;
      $('hint').textContent = '그림을 받지 못했어요. 페이지를 새로 고쳐 주세요.';
      return;
    }
    ready = true;
    if (cameFromKakao) return openAtOnce();
    kick();
    if (pending) beginOpen();
  });
  // 카카오톡에서 저장하려고 넘어왔으면 봉투 연출을 건너뛰고 부적과 저장 버튼을 바로 보여 준다(v2.24).
  function openAtOnce() {
    phase = 'opening';
    openStart = performance.now() - openDur;
    $('open').disabled = true;
    kick();
  }
})();
