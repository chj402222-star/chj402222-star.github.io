/* 부적 선물 링크 읽기·쓰기(v2.20). 앱의 packages/talisman/lib/src/gift.dart 와 같은 규칙이다.
 * 링크: <공개 페이지 주소>/gift/#<내용>, 내용 = JSON → UTF-8 → base64url(끝의 = 없음).
 * # 뒤는 웹 서버로 가지 않는다. 이 페이지도 내용을 어디에도 보내거나 저장하지 않는다.
 * 브라우저에서는 window.OkjaGift, node 에서는 require 로 쓴다(시험: tools/gift_site/test_gift_codec.cjs). */
(function (root) {
  'use strict';
  var VERSION = 1, SENDER_MAX = 8, MESSAGE_MAX = 20, LINK_MAX = 600, NAME_MAX = 12;
  var COLORS = { r: 'red', n: 'navy', g: 'gold' };
  var knownIds = {};

  function runes(s) { return Array.from(s).map(function (c) { return c.codePointAt(0); }); }
  function isJoiner(r) {
    return r === 0x200d || r === 0xfe0e || r === 0xfe0f || (r >= 0x1f3fb && r <= 0x1f3ff) || r === 0x20e3 || (r >= 0xe0020 && r <= 0xe007f);
  }
  /* 글자 수: 그림 글자는 붙는 부호를 빼고 센다(❤️ 한 자, 🇰🇷 한 자). */
  function letterCount(s) {
    var n = 0, ri = 0;
    runes(s).forEach(function (r) {
      if (isJoiner(r)) return;
      if (r >= 0x1f1e6 && r <= 0x1f1ff) { ri++; if (ri % 2 === 1) n++; return; }
      n++;
    });
    return n;
  }
  function isForbidden(r) {
    return r < 0x20 || (r >= 0x7f && r <= 0x9f) || (r >= 0x202a && r <= 0x202e) || (r >= 0x2066 && r <= 0x2069) || r === 0x2028 || r === 0x2029 || (r >= 0xd800 && r <= 0xdfff);
  }
  function normalize(s) { return s.trim().replace(/\s+/g, ' '); }
  function isHanja(r) { return (r >= 0x3400 && r <= 0x4dbf) || (r >= 0x4e00 && r <= 0x9fff) || (r >= 0xf900 && r <= 0xfaff) || (r >= 0x20000 && r <= 0x323af); }
  function isNameLetter(r) {
    return (r >= 0xac00 && r <= 0xd7a3) || (r >= 0x41 && r <= 0x5a) || (r >= 0x61 && r <= 0x7a) || (r >= 0x30 && r <= 0x39) || r === 0x20 || isHanja(r);
  }
  function nameOk(name) { var rs = runes(name); return rs.length <= NAME_MAX && rs.every(isNameLetter); }
  function lineOk(s, max) { return !runes(s).some(isForbidden) && letterCount(s) <= max; }
  function validDate(y, m, d) {
    if (y < 2020 || y > 2200 || m < 1 || m > 12 || d < 1) return false;
    return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
  function isInt(v) { return typeof v === 'number' && Math.floor(v) === v; }

  /* 선물이 쓸 수 있는 값인지. */
  function valid(g) {
    if (!knownIds[g.t]) return false;
    if (g.n != null && !nameOk(g.n)) return false;
    if (g.z != null && (!isInt(g.z) || g.z < 0 || g.z > 11)) return false;
    if (!validDate(g.d[0], g.d[1], g.d[2])) return false;
    if (g.f != null && !lineOk(g.f, SENDER_MAX)) return false;
    if (g.m != null && !lineOk(g.m, MESSAGE_MAX)) return false;
    return !!COLORS[g.c];
  }

  function b64urlFromBytes(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function bytesFromB64url(s) {
    var b = s.replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    var bin = atob(b), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /* g: {t, n, z, d:[y,m,d], f, m, c} → # 뒤 내용. 키 순서는 앱과 같다(v t n z d f m c). */
  function encode(g) {
    var j = { v: VERSION, t: g.t };
    if (g.n != null) j.n = g.n;
    if (g.z != null) j.z = g.z;
    j.d = g.d[0] * 10000 + g.d[1] * 100 + g.d[2];
    if (g.f != null) j.f = g.f;
    if (g.m != null) j.m = g.m;
    j.c = g.c;
    return b64urlFromBytes(new TextEncoder().encode(JSON.stringify(j)));
  }

  /* # 뒤 내용 → 선물. 깨졌거나 모르는 판이거나 쓸 수 없는 값이면 null. */
  function decode(payload) {
    var m = /^[A-Za-z0-9_-]+/.exec(String(payload || '').trim());
    if (!m) return null;
    var body = m[0];
    if (body.length > LINK_MAX || body.length % 4 === 1) return null;
    try {
      var text = new TextDecoder('utf-8', { fatal: true }).decode(bytesFromB64url(body));
      var j = JSON.parse(text);
      if (!j || typeof j !== 'object' || Array.isArray(j) || j.v !== VERSION) return null;
      if (typeof j.t !== 'string' || !isInt(j.d)) return null;
      var strOrNull = function (v) { return v == null || typeof v === 'string'; };
      if (!strOrNull(j.n) || !strOrNull(j.f) || !strOrNull(j.m) || (j.z != null && !isInt(j.z)) || typeof j.c !== 'string') return null;
      var empty = function (v) { return v == null || v === '' ? null : v; };
      var g = { t: j.t, n: empty(j.n), z: j.z == null ? null : j.z, d: [Math.floor(j.d / 10000), Math.floor(j.d / 100) % 100, j.d % 100], f: empty(j.f), m: empty(j.m), c: j.c };
      if ((g.n != null && g.n !== normalize(g.n)) || (g.f != null && g.f !== normalize(g.f)) || (g.m != null && g.m !== normalize(g.m))) return null;
      return valid(g) ? g : null;
    } catch (e) {
      return null;
    }
  }

  /* 링크 전체나 location.hash 에서 읽는다. */
  function fromLink(link) {
    var s = String(link || '');
    var i = s.indexOf('#');
    if (i >= 0) return decode(s.slice(i + 1));
    var p = /[?&]p=([A-Za-z0-9_-]+)/.exec(s);
    if (p) return decode(p[1]);
    return null;
  }

  function link(base, g) { return base.replace(/\/$/, '') + '/gift/#' + encode(g); }

  var api = {
    VERSION: VERSION, SENDER_MAX: SENDER_MAX, MESSAGE_MAX: MESSAGE_MAX, LINK_MAX: LINK_MAX, COLORS: COLORS,
    setTalismanIds: function (ids) { knownIds = {}; ids.forEach(function (id) { knownIds[id] = true; }); },
    letterCount: letterCount, encode: encode, decode: decode, fromLink: fromLink, link: link, normalize: normalize, isHanja: isHanja,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OkjaGift = api;
})(typeof window !== 'undefined' ? window : this);
