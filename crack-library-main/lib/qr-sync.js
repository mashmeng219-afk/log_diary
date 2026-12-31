/* 크랙 라이브러리 — 선택형 1회성 암호화 QR & 12자리 코드 무선 전송 (PC ↔ 아이폰 · 안드로이드 · 태블릿)
 * - 평소 대화·일기 데이터 외부 전송 0바이트 (사용자가 안내를 확인하고 시작 버튼을 직접 눌렀을 때만 일시 연결)
 * - 외부 QR 이미지 API 호출 없는 100% 순수 JS ISO/IEC 18004 QR 코드 SVG 생성기 내장
 * - 12자리 고엔트로피 일회용 코드(32^12 ≈ 115경 조합) + PBKDF2-SHA256(300,000회)로 AES-256-GCM 키와 토픽명을 함께 파생
 * - 책 본문은 물론 제목·요약 메타데이터까지 100% 암호화, 단일 브로커 우선 연결(실패 시 폴백) · CleanSession=1 · Retain=0 · QoS=0 무저장 전송
 * - 1회 전송 완료 · 창 닫기 · 3분 경과 즉시 DISCONNECT 및 메모리 버퍼 0 덮어쓰기 파기
 */
(function (global) {
  'use strict';

  // =========================================================================
  // 1. 순수 JS ISO/IEC 18004 QR Code SVG 생성기 (Byte Mode, ECC-M, V1~V10)
  // =========================================================================
  const QR_ECC_M = [
    null,
    [26, 10, 1, 16, 0, 0],
    [44, 16, 1, 28, 0, 0],
    [70, 26, 1, 44, 0, 0],
    [100, 18, 2, 32, 0, 0],
    [134, 24, 2, 43, 0, 0],
    [172, 16, 4, 27, 0, 0],
    [196, 18, 4, 31, 0, 0],
    [242, 22, 2, 38, 2, 39],
    [292, 22, 3, 36, 2, 37],
    [346, 26, 4, 43, 1, 44],
  ];

  const QR_ALIGN = [
    null,
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
  ];

  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();

  function gfMul(a, b) {
    return (a === 0 || b === 0) ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = new Uint8Array([1]);
    for (let i = 0; i < degree; i++) {
      const next = new Uint8Array(poly.length + 1);
      const root = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], root);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[ecLen - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecLen; j++) {
          rem[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return rem;
  }

  function buildQrMatrix(text) {
    const utf8 = new TextEncoder().encode(String(text));
    let ver = 0;
    for (let v = 1; v <= 10; v++) {
      const [, , g1b, g1d, g2b, g2d] = QR_ECC_M[v];
      const capBits = (g1b * g1d + g2b * g2d) * 8;
      const countBits = v <= 9 ? 8 : 16;
      if (4 + countBits + utf8.length * 8 <= capBits) { ver = v; break; }
    }
    if (!ver) throw new Error('QR URL이 너무 길어요.');

    const [totalCw, ecLen, g1b, g1d, g2b, g2d] = QR_ECC_M[ver];
    const totalDataCw = g1b * g1d + g2b * g2d;
    const countBits = ver <= 9 ? 8 : 16;

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(utf8.length, countBits);
    for (const b of utf8) pushBits(b, 8);

    const maxBits = totalDataCw * 8;
    const term = Math.min(4, maxBits - bits.length);
    pushBits(0, term);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCw = new Uint8Array(totalDataCw);
    for (let i = 0; i < bits.length / 8; i++) {
      let byte = 0;
      for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i * 8 + b];
      dataCw[i] = byte;
    }
    const pads = [0xec, 0x11];
    for (let i = bits.length / 8, p = 0; i < totalDataCw; i++, p ^= 1) {
      dataCw[i] = pads[p];
    }

    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < g1b; i++) {
      const blk = dataCw.subarray(offset, offset + g1d);
      offset += g1d;
      dataBlocks.push(blk);
      ecBlocks.push(rsRemainder(blk, ecLen));
    }
    for (let i = 0; i < g2b; i++) {
      const blk = dataCw.subarray(offset, offset + g2d);
      offset += g2d;
      dataBlocks.push(blk);
      ecBlocks.push(rsRemainder(blk, ecLen));
    }

    const finalCw = new Uint8Array(totalCw);
    let ptr = 0;
    const maxDataLen = Math.max(g1d, g2d);
    for (let col = 0; col < maxDataLen; col++) {
      for (let b = 0; b < dataBlocks.length; b++) {
        if (col < dataBlocks[b].length) finalCw[ptr++] = dataBlocks[b][col];
      }
    }
    for (let col = 0; col < ecLen; col++) {
      for (let b = 0; b < ecBlocks.length; b++) {
        finalCw[ptr++] = ecBlocks[b][col];
      }
    }

    const size = 17 + ver * 4;
    const modules = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    const setFunc = (r, c, dark) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      modules[r][c] = dark ? 1 : 0;
      isFunc[r][c] = 1;
    };

    const drawFinder = (top, left) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
          const dark = (dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6) && (dist !== 2 && dist !== 4);
          setFunc(top + dr, left + dc, dark);
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    for (let i = 8; i < size - 8; i++) {
      setFunc(6, i, i % 2 === 0);
      setFunc(i, 6, i % 2 === 0);
    }

    const centers = QR_ALIGN[ver];
    for (const r of centers) {
      for (const c of centers) {
        if ((r <= 8 && c <= 8) || (r <= 8 && c >= size - 8) || (r >= size - 8 && c <= 8)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dist = Math.max(Math.abs(dr), Math.abs(dc));
            setFunc(r + dr, c + dc, dist !== 1);
          }
        }
      }
    }

    setFunc(4 * ver + 9, 8, true);
    for (let i = 0; i <= 8; i++) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }
    for (let i = 0; i < 8; i++) {
      if (!isFunc[8][size - 1 - i]) setFunc(8, size - 1 - i, false);
      if (!isFunc[size - 1 - i][8]) setFunc(size - 1 - i, 8, false);
    }

    if (ver >= 7) {
      let rem = ver;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      const vBits = (ver << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const bit = ((vBits >>> i) & 1) !== 0;
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        setFunc(b, a, bit);
        setFunc(a, b, bit);
      }
    }

    let bitIdx = 0;
    const totalBits = finalCw.length * 8;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        const r = upward ? (size - 1 - vert) : vert;
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          if (isFunc[r][c]) continue;
          let dark = false;
          if (bitIdx < totalBits) {
            dark = ((finalCw[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) !== 0;
            bitIdx++;
          }
          modules[r][c] = dark ? 1 : 0;
        }
      }
      upward = !upward;
    }

    const writeFormatBits = (grid, mask) => {
      const data = (0b00 << 3) | mask;
      let rem = data;
      for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      const bits15 = ((data << 10) | rem) ^ 0x5412;
      const bit = i => ((bits15 >>> i) & 1);
      for (let i = 0; i <= 5; i++) grid[i][8] = bit(i);
      grid[7][8] = bit(6);
      grid[8][8] = bit(7);
      grid[8][7] = bit(8);
      for (let i = 9; i < 15; i++) grid[8][14 - i] = bit(i);
      for (let i = 0; i < 8; i++) grid[8][size - 1 - i] = bit(i);
      for (let i = 8; i < 15; i++) grid[size - 15 + i][8] = bit(i);
    };

    const maskFn = (m, r, c) => {
      switch (m) {
        case 0: return (r + c) % 2 === 0;
        case 1: return r % 2 === 0;
        case 2: return c % 3 === 0;
        case 3: return (r + c) % 3 === 0;
        case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
        case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
        case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
        default: return (((r + c) % 2) + ((r + c) % 3)) % 2 === 0;
      }
    };

    const penaltyScore = g => {
      let score = 0;
      for (let r = 0; r < size; r++) {
        let runColor = g[r][0], runLen = 1;
        for (let c = 1; c < size; c++) {
          if (g[r][c] === runColor) {
            runLen++;
            if (runLen === 5) score += 3;
            else if (runLen > 5) score += 1;
          } else { runColor = g[r][c]; runLen = 1; }
        }
      }
      for (let c = 0; c < size; c++) {
        let runColor = g[0][c], runLen = 1;
        for (let r = 1; r < size; r++) {
          if (g[r][c] === runColor) {
            runLen++;
            if (runLen === 5) score += 3;
            else if (runLen > 5) score += 1;
          } else { runColor = g[r][c]; runLen = 1; }
        }
      }
      for (let r = 0; r < size - 1; r++) {
        for (let c = 0; c < size - 1; c++) {
          const v = g[r][c];
          if (v === g[r][c + 1] && v === g[r + 1][c] && v === g[r + 1][c + 1]) score += 3;
        }
      }
      let darkCnt = 0;
      for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) darkCnt += g[r][c];
      const k = Math.ceil(Math.abs(darkCnt * 20 - size * size * 10) / (size * size)) - 1;
      if (k > 0) score += k * 10;
      return score;
    };

    let bestGrid = null, bestScore = Infinity, bestMask = 0;
    for (let m = 0; m < 8; m++) {
      const cand = modules.map(row => new Uint8Array(row));
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!isFunc[r][c] && maskFn(m, r, c)) cand[r][c] ^= 1;
        }
      }
      writeFormatBits(cand, m);
      const sc = penaltyScore(cand);
      if (sc < bestScore) { bestScore = sc; bestGrid = cand; bestMask = m; }
    }

    return { size, grid: bestGrid, version: ver, mask: bestMask };
  }

  function renderQrSvg(text, { margin = 4, fg = '#111113', bg = '#ffffff' } = {}) {
    const { size, grid } = buildQrMatrix(text);
    const total = size + margin * 2;
    const parts = [];
    for (let r = 0; r < size; r++) {
      let c = 0;
      while (c < size) {
        if (grid[r][c]) {
          let run = 1;
          while (c + run < size && grid[r][c + run]) run++;
          parts.push(`M${c + margin} ${r + margin}h${run}v1h-${run}z`);
          c += run;
        } else {
          c++;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img" aria-label="QR 코드" style="display:block;width:100%;height:100%;border-radius:14px"><rect width="${total}" height="${total}" fill="${bg}"/><path d="${parts.join('')}" fill="${fg}"/></svg>`;
  }

  // =========================================================================
  // 2. 고엔트로피 12자리 일회용 키 (32^12 ≈ 115경 조합) + PBKDF2(30만 회) 토픽·AES-256-GCM 키 동시 파생
  // =========================================================================
  // 헷갈리는 문자(0, O, 1, I)를 제외한 32진 알파벳
  const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const CODE_LEN = 12;

  function generateOneTimeCode() {
    const rnd = new Uint8Array(CODE_LEN);
    crypto.getRandomValues(rnd);
    let out = '';
    for (let i = 0; i < CODE_LEN; i++) out += CODE_ALPHABET[rnd[i] & 31];
    return out;
  }

  function normalizeOneTimeCode(raw) {
    return String(raw || '')
      .toUpperCase()
      .replace(/0/g, 'O')
      .replace(/[^A-HJ-NP-Z2-9]/g, '')
      .slice(0, CODE_LEN);
  }

  function formatTransferCode(raw) {
    const c = normalizeOneTimeCode(raw);
    if (c.length > 8) return `${c.slice(0, 4)} - ${c.slice(4, 8)} - ${c.slice(8)}`;
    if (c.length > 4) return `${c.slice(0, 4)} - ${c.slice(4)}`;
    return c;
  }

  async function deriveSessionMaterial(rawCode) {
    const clean = normalizeOneTimeCode(rawCode);
    if (clean.length !== CODE_LEN) throw new Error('12자리 일회용 전송 코드(영문·숫자)를 모두 입력해 주세요.');
    const enc = new TextEncoder();

    // 토픽명과 AES-256 키를 모두 PBKDF2-SHA256(300,000회)에서 파생해 공용 브로커 스니핑 후 오프라인 역산 차단
    const baseKey = await crypto.subtle.importKey('raw', enc.encode('clib-e2ee-v13:' + clean), 'PBKDF2', false, ['deriveBits']);
    const derivedBits = new Uint8Array(await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: enc.encode('crack-library-ephemeral-salt-v13'), iterations: 300000, hash: 'SHA-256' },
      baseKey,
      384 // 앞 256비트(32B) = AES-256-GCM 키, 뒤 128비트(16B) = MQTT 토픽 ID
    ));
    const aesKeyBytes = derivedBits.slice(0, 32);
    const topicBytes = derivedBits.slice(32, 48);
    derivedBits.fill(0);

    const topicHex = Array.from(topicBytes).map(b => b.toString(16).padStart(2, '0')).join('');
    topicBytes.fill(0);

    const aesKey = await crypto.subtle.importKey(
      'raw',
      aesKeyBytes,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
    aesKeyBytes.fill(0);

    return { code: clean, topicBase: `clib13/${topicHex}`, aesKey };
  }

  async function encryptPacket(aesKey, plainBytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plainBytes));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv, 0);
    out.set(ct, 12);
    return out;
  }

  async function decryptPacket(aesKey, packetBytes) {
    const u8 = packetBytes instanceof Uint8Array ? packetBytes : new Uint8Array(packetBytes);
    if (u8.length < 28) return null;
    try {
      const iv = u8.subarray(0, 12);
      const ct = u8.subarray(12);
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ct);
      return new Uint8Array(pt);
    } catch (_) {
      return null;
    }
  }

  async function encryptJson(aesKey, obj) {
    const jsonBytes = new TextEncoder().encode(JSON.stringify(obj));
    const framed = new Uint8Array(1 + jsonBytes.length);
    framed[0] = 0x01;
    framed.set(jsonBytes, 1);
    return encryptPacket(aesKey, framed);
  }

  async function encryptChunk(aesKey, index, chunkBytes) {
    const framed = new Uint8Array(5 + chunkBytes.length);
    framed[0] = 0x02;
    const dv = new DataView(framed.buffer);
    dv.setUint32(1, index, false);
    framed.set(chunkBytes, 5);
    return encryptPacket(aesKey, framed);
  }

  function parseDecryptedFrame(pt) {
    if (!pt || !pt.length) return null;
    if (pt[0] === 0x01) {
      try {
        return { kind: 'ctrl', msg: JSON.parse(new TextDecoder().decode(pt.subarray(1))) };
      } catch (_) { return null; }
    }
    if (pt[0] === 0x02 && pt.length >= 5) {
      const dv = new DataView(pt.buffer, pt.byteOffset, pt.byteLength);
      return { kind: 'chunk', index: dv.getUint32(1, false), bytes: pt.subarray(5) };
    }
    return null;
  }

  async function compressBytes(u8, useGzip) {
    if (!useGzip || typeof CompressionStream !== 'function') return { bytes: u8, compressed: false };
    try {
      const cs = new CompressionStream('gzip');
      const writer = cs.writable.getWriter();
      writer.write(u8);
      writer.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      return { bytes: new Uint8Array(buf), compressed: true };
    } catch (_) {
      return { bytes: u8, compressed: false };
    }
  }

  async function decompressBytes(u8, compressed) {
    if (!compressed) return u8;
    if (typeof DecompressionStream !== 'function') {
      throw new Error('이 브라우저 버전에서는 압축 해제를 지원하지 않아요.');
    }
    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    writer.write(u8);
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buf);
  }

  // =========================================================================
  // 3. 무저장(CleanSession=1 · Retain=0 · QoS=0) 임시 중계 WebSocket 클라이언트
  // =========================================================================
  const DEFAULT_BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
  ];

  function getBrokerList() {
    if (Array.isArray(global.__CRACK_QR_BROKERS)) {
      return global.__CRACK_QR_BROKERS;
    }
    return DEFAULT_BROKERS;
  }

  function encodeMqttVarLen(len) {
    const out = [];
    do {
      let b = len % 128;
      len = Math.floor(len / 128);
      if (len > 0) b |= 0x80;
      out.push(b);
    } while (len > 0);
    return out;
  }

  function encodeMqttStr(str) {
    const b = new TextEncoder().encode(str);
    const out = new Uint8Array(2 + b.length);
    out[0] = (b.length >> 8) & 0xff;
    out[1] = b.length & 0xff;
    out.set(b, 2);
    return out;
  }

  function createMqttWsClient(url, subTopic, onBinaryMessage, onStatusChange) {
    let ws = null;
    let closed = false;
    let ready = false;
    let pingTimer = 0;
    // 기기 식별 정보를 전혀 담지 않는 순수 일회용 난수 세션 ID
    const rnd = new Uint8Array(8);
    crypto.getRandomValues(rnd);
    const clientId = 'ephem_' + Array.from(rnd).map(b => b.toString(16).padStart(2, '0')).join('');

    try {
      ws = new WebSocket(url, 'mqtt');
      ws.binaryType = 'arraybuffer';
    } catch (_) {
      onStatusChange?.(false);
      return { isReady: () => false, publish: () => false, close: () => {} };
    }

    ws.onopen = () => {
      if (closed) return;
      // 0x02 = CleanSession 1 (연결 종료 즉시 브로커가 세션 상태 완전 파기)
      const proto = new Uint8Array([0x00, 0x04, 0x4d, 0x51, 0x54, 0x54, 0x04, 0x02, 0x00, 0x3c]);
      const cid = encodeMqttStr(clientId);
      const rem = encodeMqttVarLen(proto.length + cid.length);
      const pkt = new Uint8Array(1 + rem.length + proto.length + cid.length);
      pkt[0] = 0x10;
      pkt.set(rem, 1);
      pkt.set(proto, 1 + rem.length);
      pkt.set(cid, 1 + rem.length + proto.length);
      ws.send(pkt);
    };

    ws.onmessage = ev => {
      if (closed) return;
      const buf = new Uint8Array(ev.data);
      let pos = 0;
      while (pos < buf.length) {
        const type = buf[pos++];
        let mul = 1, remLen = 0, byte = 0;
        do {
          if (pos >= buf.length) return;
          byte = buf[pos++];
          remLen += (byte & 0x7f) * mul;
          mul *= 128;
        } while (byte & 0x80);
        if (pos + remLen > buf.length) return;
        const body = buf.subarray(pos, pos + remLen);
        pos += remLen;

        const high = type & 0xf0;
        if (high === 0x20) {
          if (body[1] === 0x00) {
            const tBytes = encodeMqttStr(subTopic);
            const subBodyLen = 2 + tBytes.length + 1;
            const varLen = encodeMqttVarLen(subBodyLen);
            const subPkt = new Uint8Array(1 + varLen.length + subBodyLen);
            let o = 0;
            subPkt[o++] = 0x82;
            subPkt.set(varLen, o); o += varLen.length;
            subPkt[o++] = 0x00; subPkt[o++] = 0x01;
            subPkt.set(tBytes, o); o += tBytes.length;
            subPkt[o++] = 0x00; // QoS 0
            ws.send(subPkt);
            pingTimer = setInterval(() => {
              if (ws && ws.readyState === WebSocket.OPEN) {
                try { ws.send(new Uint8Array([0xc0, 0x00])); } catch (_) {}
              }
            }, 24000);
          }
        } else if (high === 0x90) {
          ready = true;
          onStatusChange?.(true);
        } else if (high === 0x30) {
          const qos = (type >> 1) & 0x03;
          const tLen = (body[0] << 8) | body[1];
          const pStart = 2 + tLen + (qos > 0 ? 2 : 0);
          if (pStart <= body.length) {
            onBinaryMessage(body.subarray(pStart));
          }
        }
      }
    };

    ws.onerror = () => { if (!closed) onStatusChange?.(false); };
    ws.onclose = () => {
      ready = false;
      clearInterval(pingTimer);
      if (!closed) onStatusChange?.(false);
    };

    return {
      isReady: () => ready && ws && ws.readyState === WebSocket.OPEN,
      bufferedAmount: () => (ws && ws.readyState === WebSocket.OPEN) ? ws.bufferedAmount : 0,
      publish(pubTopic, payloadBytes) {
        if (!ready || !ws || ws.readyState !== WebSocket.OPEN) return false;
        const tBytes = encodeMqttStr(pubTopic);
        const bodyLen = tBytes.length + payloadBytes.length;
        const varLen = encodeMqttVarLen(bodyLen);
        const pkt = new Uint8Array(1 + varLen.length + bodyLen);
        pkt[0] = 0x30; // QoS 0, Retain 0 (브로커 디스크·토픽 메모리 잔류 0바이트 보장)
        pkt.set(varLen, 1);
        pkt.set(tBytes, 1 + varLen.length);
        pkt.set(payloadBytes, 1 + varLen.length + tBytes.length);
        try { ws.send(pkt); return true; } catch (_) { return false; }
      },
      close() {
        closed = true;
        ready = false;
        clearInterval(pingTimer);
        if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(new Uint8Array([0xe0, 0x00])); } catch (_) {} // MQTT DISCONNECT
        }
        try { ws?.close(); } catch (_) {}
      },
    };
  }

  function createMultiTransport(subTopic, onPacket, onReadyChange) {
    const seenNonces = new Set();
    const dedupHandler = bytes => {
      if (!bytes || bytes.length < 28) return;
      let key = '';
      for (let i = 0; i < 12; i++) key += bytes[i].toString(16).padStart(2, '0');
      if (seenNonces.has(key)) return;
      seenNonces.add(key);
      if (seenNonces.size > 4096) {
        const first = seenNonces.values().next().value;
        seenNonces.delete(first);
      }
      onPacket(bytes);
    };

    let bc = null;
    try {
      if (typeof BroadcastChannel === 'function') {
        bc = new BroadcastChannel('crack-qr-bus');
        bc.onmessage = ev => {
          if (ev.data && ev.data.topic === subTopic && ev.data.bytes) {
            dedupHandler(new Uint8Array(ev.data.bytes));
          }
        };
      }
    } catch (_) {}

    const brokers = getBrokerList();
    const clients = [];
    let closed = false;
    let nextBrokerIdx = 0;
    let fallbackTimer = 0;

    function connectNextBroker() {
      if (closed || nextBrokerIdx >= brokers.length) return;
      const url = brokers[nextBrokerIdx++];
      const client = createMqttWsClient(url, subTopic, dedupHandler, isUp => {
        if (closed) return;
        const anyReady = clients.some(c => c.isReady());
        if (isUp) {
          clearTimeout(fallbackTimer);
          fallbackTimer = 0;
        } else if (!anyReady && nextBrokerIdx < brokers.length) {
          clearTimeout(fallbackTimer);
          fallbackTimer = 0;
          connectNextBroker();
        }
        onReadyChange?.(anyReady);
      });
      clients.push(client);
      if (nextBrokerIdx < brokers.length) {
        clearTimeout(fallbackTimer);
        fallbackTimer = setTimeout(() => {
          if (!closed && !clients.some(c => c.isReady())) {
            connectNextBroker();
          }
        }, 3500);
      }
    }

    if (brokers.length) {
      connectNextBroker();
    } else if (bc) {
      setTimeout(() => onReadyChange?.(true), 10);
    }

    return {
      isConnected: () => (bc && !brokers.length) || clients.some(c => c.isReady()),
      publish(pubTopic, packetBytes, primaryOnly = true) {
        let sent = false;
        if (bc) {
          try { bc.postMessage({ topic: pubTopic, bytes: packetBytes }); sent = true; } catch (_) {}
        }
        const readyClients = clients.filter(c => c.isReady());
        if (primaryOnly && readyClients.length) {
          if (readyClients[0].publish(pubTopic, packetBytes)) sent = true;
        } else {
          for (const c of readyClients) {
            if (c.publish(pubTopic, packetBytes)) sent = true;
          }
        }
        return sent;
      },
      async waitBufferLow() {
        const readyClients = clients.filter(c => c.isReady());
        if (!readyClients.length) return;
        while (readyClients[0].bufferedAmount() > 196608) {
          await new Promise(r => setTimeout(r, 18));
        }
      },
      close() {
        closed = true;
        clearTimeout(fallbackTimer);
        fallbackTimer = 0;
        try { bc?.close(); } catch (_) {}
        for (const c of clients) c.close();
      },
    };
  }

  // =========================================================================
  // 4. 1회성 보내기 세션 (Sender) & 받기 세션 (Receiver)
  // =========================================================================
  const CHUNK_SIZE = 28 * 1024;
  const WINDOW_SIZE = 6;
  const EXPIRE_MS = 3 * 60 * 1000; // 3분 뒤 자동 폐기
  const PUBLIC_LIBRARY_URL = 'https://dear-my-mrs.github.io/crack-library/';

  async function requestScreenWakeLock() {
    try {
      if (navigator.wakeLock?.request) return await navigator.wakeLock.request('screen');
    } catch (_) {}
    return null;
  }

  async function startSenderSession({ payloadObj, summary, onState }) {
    const code = generateOneTimeCode();
    const { topicBase, aesKey } = await deriveSessionMaterial(code);
    const isLocalOrFile = location.protocol === 'file:' || /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(location.hostname || '');
    const baseUrl = isLocalOrFile ? PUBLIC_LIBRARY_URL : (location.origin + location.pathname);
    const qrUrl = `${baseUrl}#qr=${code}`;
    const qrSvg = renderQrSvg(qrUrl);
    const rawBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
    const expiresAt = Date.now() + EXPIRE_MS;

    let wakeLock = await requestScreenWakeLock();
    let closed = false;
    let lockedRxId = null;
    let activeStreamBytes = null;
    let totalChunks = 0;
    let ackedNext = 0;
    let ackWaiters = [];

    const resolveAckWaiters = () => {
      const list = ackWaiters;
      ackWaiters = [];
      for (const fn of list) fn();
    };

    const transport = createMultiTransport(
      `${topicBase}/c2s`,
      async pkt => {
        if (closed) return;
        const pt = await decryptPacket(aesKey, pkt);
        const frame = parseDecryptedFrame(pt);
        if (!frame || frame.kind !== 'ctrl') return;
        const msg = frame.msg;

        if (msg.t === 'hello' && msg.rxId) {
          // 최초 1대의 수신 기기만 잠금 허용 (제3자 중복 접속 차단)
          if (lockedRxId && lockedRxId !== msg.rxId) return;
          const isFirst = !lockedRxId;
          lockedRxId = msg.rxId;
          if (isFirst) {
            beginStreaming(Boolean(msg.canGzip)).catch(err => {
              if (!closed) onState?.({ phase: 'error', message: err.message || '전송 중 오류가 발생했어요.' });
            });
          }
        } else if (msg.t === 'ack' && msg.rxId === lockedRxId) {
          if (typeof msg.next === 'number' && msg.next > ackedNext) {
            ackedNext = msg.next;
          }
          if (Array.isArray(msg.need) && activeStreamBytes) {
            for (const idx of msg.need) await sendOneChunk(idx);
          }
          resolveAckWaiters();
        } else if (msg.t === 'done' && msg.rxId === lockedRxId) {
          ackedNext = totalChunks;
          resolveAckWaiters();
          onState?.({ phase: 'done', progress: 100 });
          // 1회 전송 완료 즉시 중계 소켓 파기 및 메모리 버퍼 소거
          setTimeout(cleanup, 250);
        }
      },
      connected => {
        if (!closed && !lockedRxId) {
          onState?.({
            phase: connected ? 'waiting' : 'connecting',
            connected,
            rawSize: rawBytes.length,
          });
        }
      }
    );

    async function sendOneChunk(idx) {
      if (!activeStreamBytes || idx < 0 || idx >= totalChunks) return;
      const start = idx * CHUNK_SIZE;
      const slice = activeStreamBytes.subarray(start, Math.min(activeStreamBytes.length, start + CHUNK_SIZE));
      const enc = await encryptChunk(aesKey, idx, slice);
      await transport.waitBufferLow();
      transport.publish(`${topicBase}/s2c`, enc, true);
    }

    async function beginStreaming(rxCanGzip) {
      onState?.({ phase: 'preparing', progress: 2 });
      const { bytes, compressed } = await compressBytes(rawBytes, rxCanGzip);
      activeStreamBytes = bytes;
      totalChunks = Math.max(1, Math.ceil(bytes.length / CHUNK_SIZE));

      // 책 제목·권수 요약까지 전부 AES-256-GCM으로 암호화해 전송
      const metaPkt = await encryptJson(aesKey, {
        t: 'meta',
        rxId: lockedRxId,
        totalChunks,
        totalBytes: bytes.length,
        rawBytes: rawBytes.length,
        compressed,
        summary,
      });
      transport.publish(`${topicBase}/s2c`, metaPkt, false);

      onState?.({ phase: 'sending', progress: 5 });

      let cursor = 0;
      let retries = 0;
      while (!closed && ackedNext < totalChunks) {
        const winEnd = Math.min(totalChunks, ackedNext + WINDOW_SIZE);
        while (cursor < winEnd && !closed) {
          await sendOneChunk(cursor);
          cursor++;
        }
        const pct = Math.min(98, Math.round((Math.max(ackedNext, cursor * 0.85) / totalChunks) * 100));
        onState?.({ phase: 'sending', progress: Math.max(6, pct) });

        const prevAck = ackedNext;
        await new Promise(res => {
          const timer = setTimeout(res, 1800);
          ackWaiters.push(() => { clearTimeout(timer); res(); });
        });

        if (ackedNext === prevAck && ackedNext < totalChunks) {
          retries++;
          if (retries > 12) throw new Error('받는 기기 응답이 끊어졌어요. 두 기기 모두 화면을 켜 둔 채 다시 시도해 주세요.');
          transport.publish(`${topicBase}/s2c`, metaPkt, false);
          cursor = ackedNext;
        } else {
          retries = 0;
        }
      }
    }

    const expireTimer = setTimeout(() => {
      if (!closed && !lockedRxId) {
        onState?.({ phase: 'expired', message: '보안을 위해 3분 일회용 유효 시간이 지나 연결을 닫았어요. [새 QR 발급]을 눌러 주세요.' });
        cleanup();
      }
    }, EXPIRE_MS);

    function cleanup() {
      if (closed) return;
      closed = true;
      clearTimeout(expireTimer);
      resolveAckWaiters();
      transport.close();
      try { rawBytes.fill(0); } catch (_) {}
      try { activeStreamBytes?.fill(0); } catch (_) {}
      activeStreamBytes = null;
      try { wakeLock?.release?.(); } catch (_) {}
      wakeLock = null;
    }

    return {
      code,
      formattedCode: formatTransferCode(code),
      qrUrl,
      qrSvg,
      rawBytesLength: rawBytes.length,
      expiresAt,
      close: cleanup,
    };
  }

  async function startReceiverSession({ code, onState, onPayload }) {
    const { code: cleanCode, topicBase, aesKey } = await deriveSessionMaterial(code);
    const rnd = new Uint8Array(6);
    crypto.getRandomValues(rnd);
    const rxId = 'rx_' + Array.from(rnd).map(b => b.toString(16).padStart(2, '0')).join('');
    const canGzip = typeof DecompressionStream === 'function';

    let wakeLock = await requestScreenWakeLock();
    let closed = false;
    let meta = null;
    let chunks = null;
    let receivedCount = 0;
    let finishing = false;
    let helloTimer = 0;
    let gapTimer = 0;

    onState?.({ phase: 'connecting', progress: 0, code: formatTransferCode(cleanCode) });

    const sendHello = async () => {
      if (closed || meta) return;
      const pkt = await encryptJson(aesKey, { t: 'hello', rxId, canGzip });
      transport.publish(`${topicBase}/c2s`, pkt, false);
    };

    const sendAck = async (needList = undefined) => {
      if (closed || !meta) return;
      let next = 0;
      while (next < meta.totalChunks && chunks[next]) next++;
      const pkt = await encryptJson(aesKey, { t: 'ack', rxId, next, need: needList });
      transport.publish(`${topicBase}/c2s`, pkt, false);
    };

    const transport = createMultiTransport(
      `${topicBase}/s2c`,
      async pkt => {
        if (closed || finishing) return;
        const pt = await decryptPacket(aesKey, pkt);
        const frame = parseDecryptedFrame(pt);
        if (!frame) return;

        if (frame.kind === 'ctrl' && frame.msg.t === 'meta' && frame.msg.rxId === rxId) {
          if (!meta) {
            meta = frame.msg;
            chunks = new Array(meta.totalChunks).fill(null);
            clearInterval(helloTimer);
            onState?.({ phase: 'receiving', progress: 5, summary: meta.summary });

            gapTimer = setInterval(() => {
              if (closed || !meta || finishing) return;
              const missing = [];
              for (let i = 0; i < meta.totalChunks && missing.length < WINDOW_SIZE; i++) {
                if (!chunks[i]) missing.push(i);
              }
              if (missing.length) sendAck(missing);
            }, 1600);
          }
          return;
        }

        if (frame.kind === 'chunk' && meta && chunks) {
          const idx = frame.index;
          if (idx >= 0 && idx < meta.totalChunks && !chunks[idx]) {
            chunks[idx] = new Uint8Array(frame.bytes);
            receivedCount++;
            const pct = Math.min(97, Math.max(6, Math.round((receivedCount / meta.totalChunks) * 100)));
            onState?.({ phase: 'receiving', progress: pct, summary: meta.summary });

            if (receivedCount === meta.totalChunks) {
              finishing = true;
              clearInterval(gapTimer);
              let joined = null;
              let raw = null;
              try {
                const donePkt = await encryptJson(aesKey, { t: 'done', rxId });
                transport.publish(`${topicBase}/c2s`, donePkt, false);

                let totalLen = 0;
                for (const c of chunks) totalLen += c.length;
                joined = new Uint8Array(totalLen);
                let off = 0;
                for (const c of chunks) { joined.set(c, off); off += c.length; }

                raw = await decompressBytes(joined, Boolean(meta.compressed));
                const payload = JSON.parse(new TextDecoder().decode(raw));
                await onPayload?.(payload, meta.summary);
                onState?.({ phase: 'done', progress: 100, summary: meta.summary });
              } catch (err) {
                onState?.({ phase: 'error', message: '데이터 복원 실패: ' + (err.message || err) });
              } finally {
                try { joined?.fill(0); } catch (_) {}
                try { raw?.fill(0); } catch (_) {}
                if (chunks) for (const c of chunks) { try { c?.fill(0); } catch (_) {} }
                chunks = null;
                setTimeout(cleanup, 300);
              }
              return;
            }

            if (receivedCount % WINDOW_SIZE === 0) sendAck();
          }
        }
      },
      connected => {
        if (!closed && !meta && connected) {
          onState?.({ phase: 'handshaking', progress: 2, code: formatTransferCode(cleanCode) });
          sendHello();
        }
      }
    );

    setTimeout(sendHello, 60);
    let attempts = 0;
    helloTimer = setInterval(() => {
      attempts++;
      if (attempts > 20 && !meta) {
        onState?.({
          phase: 'error',
          message: '보내는 기기를 찾지 못했어요. 보내는 기기에 QR 화면이 열려 있는지, 12자리 코드가 맞는지 확인해 주세요!',
        });
        cleanup();
        return;
      }
      sendHello();
    }, 1100);

    function cleanup() {
      if (closed) return;
      closed = true;
      clearInterval(helloTimer);
      clearInterval(gapTimer);
      transport.close();
      try { wakeLock?.release?.(); } catch (_) {}
      wakeLock = null;
    }

    return { close: cleanup };
  }

  function detectInAppBrowser() {
    const ua = navigator.userAgent || '';
    const isAndroid = /Android/i.test(ua);
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const match = ua.match(/KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line\/|DaumApps|EverytimeApp/i);
    return {
      isInApp: Boolean(match),
      appName: match ? match[0] : '',
      isAndroid,
      isIOS,
    };
  }

  function openExternalChromeOnAndroid(targetUrl) {
    const u = targetUrl || location.href;
    const stripped = u.replace(/^https?:\/\//i, '');
    const scheme = /^https:/i.test(u) ? 'https' : 'http';
    location.href = `intent://${stripped}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(u)};end`;
  }

  global.CrackQrSync = {
    buildQrMatrix,
    renderQrSvg,
    normalizeOneTimeCode,
    formatTransferCode,
    startSenderSession,
    startReceiverSession,
    detectInAppBrowser,
    openExternalChromeOnAndroid,
  };
})(window);
