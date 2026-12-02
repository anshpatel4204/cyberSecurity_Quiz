/**
 * Security.gs: hashing, random values and signed tokens.
 * Pure JavaScript so it behaves the same in Apps Script and in local tests.
 */
var Security = (function () {
  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  var IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

  // One SHA-256 compression round over 16 message words.
  function compress(H, M) {
    var W = new Array(64), t;
    for (t = 0; t < 16; t++) W[t] = M[t] | 0;
    for (t = 16; t < 64; t++) {
      var w15 = W[t - 15], w2 = W[t - 2];
      var s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
      var s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
    }
    var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (t = 0; t < 64; t++) {
      var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      var ch = (e & f) ^ (~e & g);
      var t1 = (h + S1 + ch + K[t] + W[t]) | 0;
      var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      var maj = (a & b) ^ (a & c) ^ (b & c);
      var t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    return [(H[0] + a) | 0, (H[1] + b) | 0, (H[2] + c) | 0, (H[3] + d) | 0,
      (H[4] + e) | 0, (H[5] + f) | 0, (H[6] + g) | 0, (H[7] + h) | 0];
  }

  function wordsToBytes(words) {
    var out = [];
    for (var i = 0; i < words.length; i++) {
      out.push((words[i] >>> 24) & 255, (words[i] >>> 16) & 255, (words[i] >>> 8) & 255, words[i] & 255);
    }
    return out;
  }

  // SHA-256 of a byte array, continuing from an optional state that already absorbed `prefixLen` bytes.
  function sha256Bytes(bytes, state, prefixLen) {
    var H = (state || IV).slice();
    var total = (prefixLen || 0) + bytes.length;
    var msg = bytes.slice();
    msg.push(0x80);
    while ((msg.length % 64) !== 56) msg.push(0);
    // 64-bit big-endian bit length; inputs here are tiny, so the high 32 bits are always zero
    var bitLen = total * 8;
    msg.push(0, 0, 0, 0, (bitLen >>> 24) & 255, (bitLen >>> 16) & 255, (bitLen >>> 8) & 255, bitLen & 255);
    for (var i = 0; i < msg.length; i += 64) {
      var M = new Array(16);
      for (var j = 0; j < 16; j++) {
        var k = i + j * 4;
        M[j] = (msg[k] << 24) | (msg[k + 1] << 16) | (msg[k + 2] << 8) | msg[k + 3];
      }
      H = compress(H, M);
    }
    return wordsToBytes(H);
  }

  function utf8(str) {
    var s = unescape(encodeURIComponent(String(str)));
    var out = new Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function utf8Decode(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return decodeURIComponent(escape(s));
  }

  function toHex(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return s;
  }

  function fromHex(hex) {
    var out = [];
    for (var i = 0; i < hex.length; i += 2) out.push(parseInt(hex.substr(i, 2), 16));
    return out;
  }

  function hmacKeyStates(keyBytes) {
    var key = keyBytes.length > 64 ? sha256Bytes(keyBytes) : keyBytes.slice();
    while (key.length < 64) key.push(0);
    var ipad = [], opad = [], i;
    for (i = 0; i < 64; i++) { ipad.push(key[i] ^ 0x36); opad.push(key[i] ^ 0x5c); }
    function blockWords(b) {
      var M = new Array(16);
      for (var j = 0; j < 16; j++) M[j] = (b[j * 4] << 24) | (b[j * 4 + 1] << 16) | (b[j * 4 + 2] << 8) | b[j * 4 + 3];
      return M;
    }
    return { inner: compress(IV, blockWords(ipad)), outer: compress(IV, blockWords(opad)) };
  }

  function hmacWithStates(states, msgBytes) {
    var inner = sha256Bytes(msgBytes, states.inner, 64);
    return sha256Bytes(inner, states.outer, 64);
  }

  function hmac(keyBytes, msgBytes) {
    return hmacWithStates(hmacKeyStates(keyBytes), msgBytes);
  }

  // Fast HMAC for exactly 32-byte messages (used inside PBKDF2).
  function hmac32(states, words8) {
    var M = words8.concat([0x80000000, 0, 0, 0, 0, 0, 0, 768]);
    var inner = compress(states.inner, M);
    var M2 = inner.concat([0x80000000, 0, 0, 0, 0, 0, 0, 768]);
    return compress(states.outer, M2);
  }

  // PBKDF2-HMAC-SHA256, 32-byte output.
  function pbkdf2(password, saltHex, iterations) {
    var states = hmacKeyStates(utf8(password));
    var u = hmacWithStates(states, fromHex(saltHex).concat([0, 0, 0, 1]));
    var uWords = [];
    for (var i = 0; i < 8; i++) uWords.push((u[i * 4] << 24) | (u[i * 4 + 1] << 16) | (u[i * 4 + 2] << 8) | u[i * 4 + 3]);
    var t = uWords.slice();
    for (var n = 1; n < iterations; n++) {
      uWords = hmac32(states, uWords);
      for (var j = 0; j < 8; j++) t[j] ^= uWords[j];
    }
    return toHex(wordsToBytes(t));
  }

  function sha256Hex(str) { return toHex(sha256Bytes(utf8(str))); }

  // Random hex from UUIDv4 values (backed by a secure random generator in Apps Script).
  function randomHex(nBytes) {
    var hex = '';
    while (hex.length < nBytes * 2) {
      var u = Utilities.getUuid().replace(/-/g, '');
      hex += u.substr(0, 12) + u.substr(13, 3) + u.substr(17, 15); // skip version/variant nibbles
    }
    return hex.substr(0, nBytes * 2);
  }

  function randomOtp() {
    var n = parseInt(randomHex(6), 16) % 1000000;
    return ('000000' + n).slice(-6);
  }

  function safeEqual(a, b) {
    a = String(a); b = String(b);
    if (a.length !== b.length) return false;
    var r = 0;
    for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return r === 0;
  }

  function b64urlEncode(bytes) {
    var out = '', i;
    for (i = 0; i + 2 < bytes.length; i += 3) {
      var n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
    }
    var rem = bytes.length - i;
    if (rem === 1) { var a = bytes[i] << 16; out += B64[(a >> 18) & 63] + B64[(a >> 12) & 63]; }
    if (rem === 2) { var b = (bytes[i] << 16) | (bytes[i + 1] << 8); out += B64[(b >> 18) & 63] + B64[(b >> 12) & 63] + B64[(b >> 6) & 63]; }
    return out;
  }

  function b64urlDecode(str) {
    var out = [], buf = 0, bits = 0;
    for (var i = 0; i < str.length; i++) {
      var v = B64.indexOf(str.charAt(i));
      if (v < 0) throw new Error('bad base64');
      buf = (buf << 6) | v; bits += 6;
      if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
    }
    return out;
  }

  function secret() {
    var props = PropertiesService.getScriptProperties();
    var s = props.getProperty('TOKEN_SECRET');
    if (!s) { s = randomHex(32); props.setProperty('TOKEN_SECRET', s); }
    return s;
  }

  // Compact signed token: base64url(JSON payload) + "." + base64url(HMAC-SHA256).
  function sign(payload) {
    var body = b64urlEncode(utf8(JSON.stringify(payload)));
    var sig = b64urlEncode(hmac(utf8(secret()), utf8(body)));
    return body + '.' + sig;
  }

  function verify(token) {
    if (typeof token !== 'string' || token.length > 2000) return null;
    var parts = token.split('.');
    if (parts.length !== 2) return null;
    var expected = b64urlEncode(hmac(utf8(secret()), utf8(parts[0])));
    if (!safeEqual(expected, parts[1])) return null;
    try {
      var payload = JSON.parse(utf8Decode(b64urlDecode(parts[0])));
      if (payload.exp && Date.now() > payload.exp) return null;
      return payload;
    } catch (e) { return null; }
  }

  function hashPassword(password) {
    var salt = randomHex(16);
    return { salt: salt, hash: pbkdf2(password, salt, CONFIG.AUTH.PBKDF2_ITERATIONS) };
  }

  function checkPassword(password, salt, hash) {
    return safeEqual(pbkdf2(password, salt, CONFIG.AUTH.PBKDF2_ITERATIONS), hash);
  }

  return {
    sha256Hex: sha256Hex, hmacHex: function (k, m) { return toHex(hmac(utf8(k), utf8(m))); },
    pbkdf2: pbkdf2, randomHex: randomHex, randomOtp: randomOtp, safeEqual: safeEqual,
    sign: sign, verify: verify, hashPassword: hashPassword, checkPassword: checkPassword,
    secret: secret
  };
})();
