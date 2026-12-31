/* 크랙 라이브러리 — 만능 크랙 로그 파서
 * 지원 포맷:
 * 1) Crack Chat Downloader (CCD): 단일 HTML · 전체 채팅 백업 HTML(#compressed-chat-data gzip) · TXT([user/assistant message] ===) · JSON(최신순 배열)
 * 2) 크랙 채팅 편의 기능 (로그 저장): TXT(===== TURN N =====) · HTML(section.t) · MD(## N턴) · JSON · EPUB · 분할 저장 ZIP 자동 합본
 * 3) 크랙 라이브러리 연동 유저스크립트 / 단독 소장본(.html) / 전체 백업(.zip)
 */
(function (global) {
  'use strict';

  const uid = () => (crypto.randomUUID ? crypto.randomUUID().slice(0, 12) : (Date.now().toString(36) + Math.random().toString(36).slice(2, 8)));

  // ---------- 숨김 프롬프트 · 확장 주입 블록 정리 ----------
  const OPEN = '(?:<|&lt;)', CLOSE = '(?:>|&gt;)';
  const FAMILIES = 'RP_CONTEXT_MANAGER|WISH_SESSION_SETUP|RP_CTX';
  const RE_HIDDEN_BLOCK = new RegExp(`(?:(^|\\n)[\\\\?])?${OPEN}!--\\s*(${FAMILIES})(?:_START)?\\b(?:(?!${OPEN}!--\\s*\\2(?:_START)?\\b)[\\s\\S])*?\\2_END\\s*--${CLOSE}`, 'gi');
  const RE_TAG_BLOCK = name => new RegExp(`${OPEN}${name}\\b(?:(?!${OPEN}${name}\\b)[\\s\\S])*?${OPEN}\\/${name}\\s*${CLOSE}`, 'gi');
  const RE_CB_NOTE = /\[CB-NOTE\][\s\S]*?\[\/CB-NOTE\]/gi;
  // 한 줄짜리 마크다운 주석만 안전하게 제거 (\s 대신 [ \t]를 써서 여러 줄을 삼키지 않도록 방어)
  const RE_COG_LINE = /^[ \t]*\[(?:\/\/|comment)\]:[ \t]*#[ \t]*(?:\([^\n]*\)|"[^\n]*")[ \t]*(?:\n|$)/gim;
  const RE_HTML_COMMENT = /<!--[\s\S]*?-->/g;

  function stripHiddenBlocks(raw) {
    let text = String(raw ?? '').replace(/\r\n?/g, '\n').replace(/\uFEFF/g, '');
    for (let i = 0; i < 4; i++) {
      const before = text;
      text = text
        .replace(RE_HIDDEN_BLOCK, (_, nl) => nl || '')
        .replace(RE_TAG_BLOCK('rp_context_manager'), '')
        .replace(RE_TAG_BLOCK('ooc_lore_context'), '')
        .replace(RE_CB_NOTE, '')
        .replace(RE_COG_LINE, '');
      if (text === before) break;
    }
    text = text.replace(RE_HTML_COMMENT, '').replace(RE_COG_LINE, '');
    return text.replace(/\n{3,}/g, '\n\n').trim();
  }

  // ---------- 순수 JS Deflate / Gzip 압축 해제기 ----------
  async function decompressBytes(bytes, format) {
    if (typeof DecompressionStream === 'undefined') throw new Error('이 브라우저는 압축 해제를 지원하지 않아요.');
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const out = [];
    const reader = ds.readable.getReader();
    let total = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      out.push(value);
      total += value.byteLength;
    }
    const merged = new Uint8Array(total);
    let off = 0;
    for (const chunk of out) { merged.set(chunk, off); off += chunk.byteLength; }
    return merged;
  }

  const inflateRaw = bytes => decompressBytes(bytes, 'deflate-raw');
  const gunzipBytes = bytes => decompressBytes(bytes, 'gzip');

  async function unzipBuffer(arrayBuffer) {
    const u8 = new Uint8Array(arrayBuffer);
    const dv = new DataView(arrayBuffer);
    const dec = new TextDecoder('utf-8');
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65558); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('올바른 ZIP/EPUB 파일이 아니에요.');
    const count = dv.getUint16(eocd + 10, true);
    let cdPos = dv.getUint32(eocd + 16, true);
    const files = new Map();
    for (let i = 0; i < count; i++) {
      if (dv.getUint32(cdPos, true) !== 0x02014b50) break;
      const method = dv.getUint16(cdPos + 10, true);
      const compSize = dv.getUint32(cdPos + 20, true);
      const nameLen = dv.getUint16(cdPos + 28, true);
      const extraLen = dv.getUint16(cdPos + 30, true);
      const cmtLen = dv.getUint16(cdPos + 32, true);
      const localOff = dv.getUint32(cdPos + 42, true);
      const name = dec.decode(u8.subarray(cdPos + 46, cdPos + 46 + nameLen));
      cdPos += 46 + nameLen + extraLen + cmtLen;
      if (name.endsWith('/')) continue;
      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const slice = u8.subarray(dataStart, dataStart + compSize);
      let raw = null;
      if (method === 0) raw = slice;
      else if (method === 8) raw = await inflateRaw(slice);
      if (raw) files.set(name, raw);
    }
    return files;
  }

  // ---------- 표지 기본 팔레트 ----------
  const COVER_PALETTES = [
    { id: 'midnight', bg: 'linear-gradient(155deg, #1f2942 0%, #121726 100%)', ink: '#f5efe6', accent: '#d6b77c' },
    { id: 'rosewood', bg: 'linear-gradient(155deg, #5b2e3a 0%, #2f161e 100%)', ink: '#fbeee8', accent: '#e7b5ac' },
    { id: 'forest',   bg: 'linear-gradient(155deg, #243e36 0%, #14241f 100%)', ink: '#eef4ef', accent: '#a8cbb7' },
    { id: 'cream',    bg: 'linear-gradient(155deg, #f5efe4 0%, #e4d8c5 100%)', ink: '#2c231b', accent: '#8c6b4f' },
    { id: 'lavender', bg: 'linear-gradient(155deg, #e7e1f5 0%, #cfc5ea 100%)', ink: '#2b2340', accent: '#6b569c' },
    { id: 'sky',      bg: 'linear-gradient(155deg, #dceaf7 0%, #bfd6ee 100%)', ink: '#1d2d42', accent: '#3c6ea8' },
    { id: 'noir',     bg: 'linear-gradient(155deg, #2b2b2e 0%, #151517 100%)', ink: '#f0f0f2', accent: '#9ea0a8' },
    { id: 'peach',    bg: 'linear-gradient(155deg, #fae5dc 0%, #efc9bc 100%)', ink: '#3c241d', accent: '#b35c47' },
  ];

  function hashPickPalette(title) {
    let h = 0;
    const s = String(title || '');
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return COVER_PALETTES[Math.abs(h) % COVER_PALETTES.length].id;
  }

  // 책 속 삽화 추출
  const IMG_URL_BODY = String.raw`(?:https?:\/\/|data:image\/|\.?\/?assets\/)(?:[^\s()<>]+|\([^\s()<>]*\))+`;
  const RE_LINKED_OR_PLAIN_IMG_MD = new RegExp(
    String.raw`\[!\[([^\]]*)\]\(\s*(${IMG_URL_BODY})(?:\s+"[^"]*")?\s*\)\]\([^)\n]*\)|!\[([^\]]*)\]\(\s*(${IMG_URL_BODY})(?:\s+"[^"]*")?\s*\)`,
    'g'
  );
  const RE_IMG_LINK_MD = /\[이미지\s*\d*\]\(\s*(https?:\/\/[^\s)]+)\s*\)/g;
  const RE_HTML_IMG_TAG = /<img\b[^>]*?\bsrc=["']((?:https?:\/\/|data:image\/|\.?\/?assets\/)[^"']+)["'][^>]*>/gi;
  const RE_IMG_LINE = /^[ \t]*(https?:\/\/\S+\.(?:png|jpe?g|webp|gif|avif)(?:\?\S*)?)[ \t]*$/gim;

  function collectBookImages(turns, insertedImages = []) {
    const urls = [];
    const seen = new Set();
    const add = u => { if (u && (/^(?:https?:\/\/|data:image\/|\.?\/?assets\/)/i.test(u)) && !seen.has(u)) { seen.add(u); urls.push(u); } };
    for (const t of (turns || [])) {
      for (const m of [t.user, ...(t.replies || [])]) {
        if (!m) continue;
        (m.images || []).forEach(add);
        const c = m.content || '';
        let match;
        RE_LINKED_OR_PLAIN_IMG_MD.lastIndex = 0;
        while ((match = RE_LINKED_OR_PLAIN_IMG_MD.exec(c))) add(match[2] || match[4]);
        RE_IMG_LINK_MD.lastIndex = 0;
        while ((match = RE_IMG_LINK_MD.exec(c))) add(match[1]);
        RE_HTML_IMG_TAG.lastIndex = 0;
        while ((match = RE_HTML_IMG_TAG.exec(c))) add(match[1]);
        RE_IMG_LINE.lastIndex = 0;
        while ((match = RE_IMG_LINE.exec(c))) add(match[1]);
      }
    }
    for (const ins of (insertedImages || [])) {
      if (ins) add(ins.url || ins.dataUrl);
    }
    return urls;
  }

  function extractMsgImages(m) {
    const out = [];
    if (!m || typeof m !== 'object') return out;
    for (const src of [m.images, m.situationImages, m.imageUrls, m.media, m.attachments]) {
      if (!Array.isArray(src)) continue;
      for (const it of src) {
        const u = typeof it === 'string' ? it : (it?.url || it?.imageUrl || it?.origin || it?.src);
        if (u && !out.includes(String(u))) out.push(String(u));
      }
    }
    return out;
  }

  function idToIsoTime(id) {
    return /^[0-9a-f]{24}$/i.test(String(id || ''))
      ? new Date(parseInt(String(id).slice(0, 8), 16) * 1000).toISOString()
      : null;
  }

  // 메시지 배열이 최신순(역순 — CCD JSON이나 크랙 원본 API 응답)인지 판별해 항상 시간순(오래된 순)으로 정렬
  function ensureChronologicalMessages(messages) {
    if (!Array.isArray(messages) || messages.length <= 1) return messages || [];
    const list = [...messages];

    // 1) parentTurnId 체인이 있으면 정확한 스레드 순서 복원
    if (list.some(m => m && m.parentTurnId && m.turnId)) {
      const byTurn = new Map();
      for (const m of list) if (m?.turnId && !byTurn.has(m.turnId)) byTurn.set(m.turnId, m);
      const first = list[0], last = list[list.length - 1];
      // 첫 요소가 자식을 가리키고 마지막 요소가 루트면 최신순
      if (first?.parentTurnId && !last?.parentTurnId) {
        const chain = [], seen = new Set();
        let cur = first;
        while (cur && !seen.has(cur.turnId)) {
          seen.add(cur.turnId);
          chain.push(cur);
          cur = cur.parentTurnId ? byTurn.get(cur.parentTurnId) : null;
        }
        if (chain.length >= Math.min(2, list.length)) return chain.reverse();
      }
    }

    // 2) 명시적 turn 번호가 있는 경우 (예: crack-chat-plus JSON)
    const firstTurnNo = list.find(m => Number.isFinite(Number(m?.turn)))?.turn;
    const lastTurnNo = [...list].reverse().find(m => Number.isFinite(Number(m?.turn)))?.turn;
    if (firstTurnNo != null && lastTurnNo != null && Number(firstTurnNo) !== Number(lastTurnNo)) {
      return Number(firstTurnNo) > Number(lastTurnNo) ? list.reverse() : list;
    }

    // 3) createdAt 또는 MongoDB _id 타임스탬프가 있는 경우
    const tsOf = m => {
      const raw = m?.createdAt || m?.created_at || idToIsoTime(m?._id || m?.id);
      const t = raw ? Date.parse(raw) : NaN;
      return Number.isFinite(t) ? t : null;
    };
    const t0 = tsOf(list[0]), t1 = tsOf(list[list.length - 1]);
    if (t0 != null && t1 != null && t0 !== t1) {
      return t0 > t1 ? list.reverse() : list;
    }

    // 4) HUD 페이지 번호(p. 1 ... p. 200) 단서 확인
    const pageNums = [];
    for (let i = 0; i < list.length; i++) {
      const c = String(list[i]?.content || '');
      const pm = c.match(/(?:^|\n)\s*>?\s*p\.\s*(\d+)\b/i);
      if (pm) pageNums.push({ idx: i, p: Number(pm[1]) });
    }
    if (pageNums.length >= 2) {
      const a = pageNums[0].p, b = pageNums[pageNums.length - 1].p;
      if (a > b) return list.reverse();
      if (a < b) return list;
    }

    // 5) Crack Chat Downloader(CCD) JSON 특성: 키가 role, content 두 개뿐이며 API 최신순 그대로 저장됨
    const isBareRoleContent = list.every(m => m && typeof m === 'object' && !('turn' in m) && !('id' in m) && !('_id' in m) && !('createdAt' in m));
    if (isBareRoleContent) {
      const firstRole = String(list[0]?.role || '').toLowerCase();
      const lastRole = String(list[list.length - 1]?.role || '').toLowerCase();
      // CCD 최신순 저장은 항상 최신 AI 답변([0]=assistant)으로 시작하고 [last]=user(짝수 슬라이스) 또는 프롤로그로 끝남
      if (firstRole !== 'user' && firstRole !== 'system') {
        if (lastRole === 'user') return list.reverse();
        // 홀수 개일 때: 마지막 메시지에 유저 입력 뒤에 붙는 RP_COG 주석이 없고 첫 메시지 쪽에 있거나 CCD 기본 최신순인 경우
        const firstHasSetup = /WISH_SESSION_SETUP/i.test(list[0]?.content || '');
        const lastHasSetup = /WISH_SESSION_SETUP/i.test(list[list.length - 1]?.content || '');
        if (lastHasSetup && !firstHasSetup) return list.reverse();
        // CCD generateJson은 모든 경우에 reverse() 없이 최신순으로 저장함
        return list.reverse();
      }
    }

    return list;
  }

  // 시간순 메시지 목록을 정확한 턴(유저 입력 + AI 답변 쌍) 배열로 변환
  function messagesToTurns(rawMessages) {
    const ordered = ensureChronologicalMessages(rawMessages);
    const turns = [];
    let cur = null;

    for (let i = 0; i < ordered.length; i++) {
      const m = ordered[i];
      if (!m || typeof m !== 'object') continue;
      const rawRole = String(m.role || '').toLowerCase();
      if (rawRole === 'system') continue;
      const role = (rawRole === 'user' || rawRole === 'human' || rawRole === '나') ? 'user' : 'assistant';
      const explicitTurn = Number.isFinite(Number(m.turn)) ? Number(m.turn) : null;
      const isPrologue = Boolean(
        m.prologue || m.isPrologue || explicitTurn === 0 ||
        (turns.length === 0 && role !== 'user' && !m.parentTurnId)
      );
      const normMsg = {
        content: String(m.content ?? ''),
        images: extractMsgImages(m),
        createdAt: m.createdAt || idToIsoTime(m._id || m.id) || null,
        model: m.model || m.crackerModel || '',
      };

      if (role === 'user') {
        // 직전 턴이 아직 답변이 없는 유저 턴이고 같은 턴 번호면 내 메시지 합치기, 아니면 새 턴 시작
        if (cur && !cur.prologue && cur.user && !cur.replies.length && (explicitTurn == null || cur.no === explicitTurn)) {
          cur.user.content = [cur.user.content, normMsg.content].filter(Boolean).join('\n\n');
          cur.user.images.push(...normMsg.images);
        } else {
          cur = {
            no: explicitTurn,
            prologue: false,
            user: normMsg,
            replies: [],
          };
          turns.push(cur);
        }
      } else {
        if (isPrologue && turns.length === 0) {
          cur = { no: 0, prologue: true, user: null, replies: [normMsg] };
          turns.push(cur);
          cur = null; // 프롤로그 다음 메시지는 반드시 새 1턴으로 시작
        } else if (!cur) {
          cur = { no: explicitTurn, prologue: false, user: null, replies: [normMsg] };
          turns.push(cur);
        } else if (cur.replies.length > 0 && !(explicitTurn != null && cur.no === explicitTurn)) {
          // 유저 입력 없이 이어서 생성된 새 턴(계속 진행)은 이전 턴에 합치지 않고 독립된 새 턴으로 카운트!
          cur = { no: explicitTurn, prologue: false, user: null, replies: [normMsg] };
          turns.push(cur);
        } else if (explicitTurn != null && cur.no != null && explicitTurn !== cur.no) {
          cur = { no: explicitTurn, prologue: false, user: null, replies: [normMsg] };
          turns.push(cur);
        } else {
          cur.replies.push(normMsg);
        }
      }
    }
    return turns;
  }

  // 본문 속 상태줄([ #392 | ... ] 등)에 적힌 실제 턴 번호 연속성 감지 (CCD 등 1,000턴 잘림 파일 자동 복원)
  function detectEmbeddedTurnStart(nonPrologueTurns) {
    if (!Array.isArray(nonPrologueTurns) || nonPrologueTurns.length < 2) return null;
    const samples = [];
    const reHudTurn = /(?:^|\n)[ \t]*>?(?:[`\[]+[ \t]*#(\d{1,5})[ \t]*(?:[|｜\]`\n])|#[ \t]*(\d{1,5})[ \t]*[|｜]|\[[ \t]*(\d{1,5})\s*턴\b|[ \t]*Turn[ \t]+#?(\d{1,5})\b)/im;
    for (let i = 0; i < nonPrologueTurns.length; i++) {
      const t = nonPrologueTurns[i];
      const rawMsg = (t.replies && t.replies[0]?.content) || t.user?.content || '';
      if (!rawMsg) continue;
      const cleaned = stripHiddenBlocks(rawMsg);
      const lines = cleaned.split('\n');
      const probe = lines.length <= 18
        ? cleaned
        : [...lines.slice(0, 10), ...lines.slice(-8)].join('\n');
      const m = reHudTurn.exec(probe);
      if (m) {
        const num = Number(m[1] || m[2] || m[3] || m[4]);
        if (Number.isFinite(num) && num >= 1) samples.push({ idx: i, num });
      }
    }
    if (samples.length < 2) return null;
    let linearPairs = 0;
    for (let k = 1; k < samples.length; k++) {
      const dIdx = samples[k].idx - samples[k - 1].idx;
      const dNum = samples[k].num - samples[k - 1].num;
      if (dIdx > 0 && Math.abs(dNum - dIdx) <= Math.max(1, Math.round(dIdx * 0.15))) linearPairs++;
    }
    if (linearPairs < Math.ceil((samples.length - 1) * 0.65)) return null;
    const offsets = samples.map(s => s.num - s.idx).sort((a, b) => a - b);
    const startNo = offsets[Math.floor(offsets.length / 2)];
    return Number.isFinite(startNo) && startNo >= 1 ? startNo : null;
  }

  // 이미 저장된 도서의 턴 ID·형광펜·스티커를 보존한 채 본문 내장 #턴 번호(#392 등)가 있으면 실제 번호로 보정
  function auditBookEmbeddedTurns(book) {
    if (!book || !Array.isArray(book.turns) || book.dismissedPartialNotice) return false;
    const nonPrologue = book.turns.filter(t => !t.prologue);
    if (nonPrologue.length < 2) return false;
    if ((book.stats?.firstTurnNo || nonPrologue[0]?.no || 1) > 1) return false;
    const startNo = detectEmbeddedTurnStart(nonPrologue);
    if (!startNo || startNo <= 1) return false;
    let n = startNo;
    for (const t of book.turns) {
      if (t.prologue) {
        t.no = 0;
        t.label = '프롤로그';
      } else {
        t.no = n++;
        t.label = `${t.no}턴`;
      }
    }
    const lastNo = n - 1;
    book.stats = {
      ...(book.stats || {}),
      turnCount: nonPrologue.length,
      firstTurnNo: startNo,
      lastTurnNo: lastNo,
      truncatedStartTurn: startNo,
    };
    return true;
  }

  function finalizeBook(partial) {
    const rawTurns = partial.turns || [];
    const turns = rawTurns.map((t, idx) => {
      const prologue = Boolean(t.prologue || (idx === 0 && !t.user && (t.no === 0 || t.label === '프롤로그')));
      let user = null;
      if (t.user) {
        const cleanedUser = stripHiddenBlocks(t.user.content || '');
        const uImgs = Array.isArray(t.user.images) ? t.user.images : [];
        if (cleanedUser || uImgs.length) {
          user = { content: cleanedUser, images: uImgs, createdAt: t.user.createdAt || null };
        }
      }
      const replies = (t.replies || [])
        .map(r => ({
          content: stripHiddenBlocks(r.content || ''),
          images: Array.isArray(r.images) ? r.images : [],
          createdAt: r.createdAt || null,
          model: r.model || '',
        }))
        .filter(r => r.content || r.images.length);

      const cleanNo = prologue ? 0 : (Number.isFinite(Number(t.no)) && Number(t.no) > 0 ? Math.floor(Number(t.no)) : null);
      return {
        id: t.id || `t_${idx}_${uid()}`,
        no: cleanNo,
        label: prologue ? '프롤로그' : (cleanNo ? `${cleanNo}턴` : ''),
        prologue,
        user,
        replies,
      };
    }).filter(t => t.user || t.replies.length);

    // 턴 번호 정리: 연속성 검증, 본문 내장 #턴 번호(#392 등) 복원, 누락 번호 채우기
    const nonPrologue = turns.filter(t => !t.prologue);
    const allHavePositiveNo = nonPrologue.length > 0 && nonPrologue.every(t => Number.isFinite(t.no) && t.no > 0);
    let strictlyIncreasing = allHavePositiveNo;
    if (strictlyIncreasing) {
      for (let i = 1; i < nonPrologue.length; i++) {
        if (nonPrologue[i].no <= nonPrologue[i - 1].no) { strictlyIncreasing = false; break; }
      }
    }

    const embeddedStart = (!partial.forceRenumberFromOne && (!strictlyIncreasing || partial.preserveTurnNumbers === false || partial.isRelativeRecent))
      ? detectEmbeddedTurnStart(nonPrologue)
      : null;

    let truncatedStartTurn = partial.truncatedStartTurn || 0;
    if (embeddedStart && embeddedStart > 1) {
      let n = embeddedStart;
      for (const t of turns) {
        if (t.prologue) { t.no = 0; t.label = '프롤로그'; }
        else { t.no = n++; t.label = `${t.no}턴`; }
      }
      truncatedStartTurn = embeddedStart;
    } else if (strictlyIncreasing && partial.preserveTurnNumbers !== false && !partial.forceRenumberFromOne) {
      // 부분/구간 저장본(예: 392~2000턴)이거나 정상 1~2000턴인 경우 번호 유지
      for (const t of turns) {
        if (t.prologue) { t.no = 0; t.label = '프롤로그'; }
        else { t.label = `${t.no}턴`; }
      }
      if (nonPrologue[0]?.no > 1 && !turns[0]?.prologue) {
        truncatedStartTurn = nonPrologue[0].no;
      }
    } else {
      // 번호가 비어 있거나 뒤섞여 있으면 1턴부터 순서대로 깔끔하게 번호 부여
      let n = 1;
      for (const t of turns) {
        if (t.prologue) { t.no = 0; t.label = '프롤로그'; }
        else { t.no = n++; t.label = `${t.no}턴`; }
      }
    }

    let charCount = 0, userTurnCount = 0;
    let firstDate = null, lastDate = null;
    for (const t of turns) {
      if (t.user && (t.user.content || t.user.images?.length)) userTurnCount++;
      for (const m of [t.user, ...t.replies]) {
        if (!m) continue;
        charCount += (m.content || '').length;
        if (m.createdAt) {
          const d = new Date(m.createdAt);
          if (!isNaN(d)) {
            if (!firstDate || d < firstDate) firstDate = d;
            if (!lastDate || d > lastDate) lastDate = d;
          }
        }
      }
    }

    const realTurns = turns.filter(t => !t.prologue);
    const firstTurnNo = realTurns.length ? realTurns[0].no : 0;
    const lastTurnNo = realTurns.length ? realTurns[realTurns.length - 1].no : 0;

    const insertedImages = Array.isArray(partial.insertedImages)
      ? partial.insertedImages.filter(x => x && (x.url || x.dataUrl))
      : [];
    const allImages = collectBookImages(turns, insertedImages);
    const defaultCoverImg = partial.coverImage || allImages[0] || '';
    const title = String(partial.title || '제목 없는 이야기').trim();
    const nowIso = new Date().toISOString();

    return {
      id: partial.id || `book_${uid()}`,
      title,
      subtitle: partial.subtitle || partial.chatTitle || '',
      author: partial.author || '크랙 로그',
      tags: Array.isArray(partial.tags) ? partial.tags : [],
      favorite: Boolean(partial.favorite),
      createdAt: partial.createdAt || (firstDate ? firstDate.toISOString() : nowIso),
      updatedAt: partial.updatedAt || (lastDate ? lastDate.toISOString() : nowIso),
      importedAt: partial.importedAt || nowIso,
      storyId: partial.storyId || '',
      chatId: partial.chatId || '',
      userNote: partial.userNote || '',
      memories: Array.isArray(partial.memories) ? partial.memories : [],
      turns,
      stats: {
        turnCount: realTurns.length,
        firstTurnNo,
        lastTurnNo,
        truncatedStartTurn: firstTurnNo > 1 ? firstTurnNo : (truncatedStartTurn || 0),
        isRelativeRecent: Boolean(partial.isRelativeRecent),
        userTurnCount,
        charCount,
        imageCount: allImages.length,
      },
      cover: partial.cover || {
        layout: defaultCoverImg ? 'illust' : 'classic',
        palette: hashPickPalette(title),
        imageUrl: defaultCoverImg,
        badge: 'NOVEL READER',
        obiText: '',
        font: 'serif',
      },
      progress: partial.progress || { chapter: 0, ratio: 0, lastReadAt: null },
      highlights: partial.highlights || {},
      stickers: Array.isArray(partial.stickers) ? partial.stickers : [],
      insertedImages,
      offlineImages: partial.offlineImages || {},
    };
  }

  // 두 도서(분할 저장된 파트 또는 기존 도서 + 새 턴 저장본)의 턴을 덮어쓰지 않고 번호순으로 병합!
  function mergeTwoBooksTurns(baseBook, incomingBook) {
    let prologueTurn = baseBook.turns.find(t => t.prologue) || incomingBook.turns.find(t => t.prologue) || null;
    const byNo = new Map();
    const unnumbered = [];

    for (const src of [baseBook.turns, incomingBook.turns]) {
      for (const t of src) {
        if (t.prologue) continue;
        if (Number.isFinite(t.no) && t.no > 0) {
          const prev = byNo.get(t.no);
          if (!prev) {
            byNo.set(t.no, t);
          } else {
            // 같은 턴 번호가 있으면 유저 메시지·답변이 더 충실한 쪽으로 병합
            byNo.set(t.no, {
              ...prev,
              ...t,
              id: prev.id || t.id,
              user: (t.user && t.user.content) ? t.user : (prev.user || t.user),
              replies: (t.replies && t.replies.length) ? t.replies : prev.replies,
            });
          }
        } else {
          unnumbered.push(t);
        }
      }
    }

    const sorted = [...byNo.entries()].sort((a, b) => a[0] - b[0]).map(([, t]) => t);
    const mergedTurns = [
      ...(prologueTurn ? [prologueTurn] : []),
      ...sorted,
      ...unnumbered,
    ];

    const firstMergedReal = mergedTurns.find(t => !t.prologue);
    const hasStartFromOne = Boolean(prologueTurn || (firstMergedReal && firstMergedReal.no === 1));

    const insMap = new Map();
    for (const it of [...(baseBook.insertedImages || []), ...(incomingBook.insertedImages || [])]) {
      if (it && it.id) insMap.set(it.id, it);
    }

    return finalizeBook({
      ...baseBook,
      ...incomingBook,
      id: baseBook.id,
      title: baseBook.title || incomingBook.title,
      subtitle: baseBook.subtitle || incomingBook.subtitle,
      author: baseBook.author || incomingBook.author,
      storyId: baseBook.storyId || incomingBook.storyId || '',
      chatId: baseBook.chatId || incomingBook.chatId || '',
      createdAt: baseBook.createdAt || incomingBook.createdAt,
      importedAt: baseBook.importedAt || incomingBook.importedAt,
      tags: baseBook.tags?.length ? baseBook.tags : incomingBook.tags,
      favorite: Boolean(baseBook.favorite || incomingBook.favorite),
      userNote: incomingBook.userNote || baseBook.userNote,
      memories: (incomingBook.memories?.length || 0) >= (baseBook.memories?.length || 0) ? incomingBook.memories : baseBook.memories,
      cover: baseBook.cover || incomingBook.cover,
      highlights: { ...(incomingBook.highlights || {}), ...(baseBook.highlights || {}) },
      stickers: baseBook.stickers?.length ? baseBook.stickers : (incomingBook.stickers || []),
      insertedImages: [...insMap.values()],
      offlineImages: { ...(baseBook.offlineImages || {}), ...(incomingBook.offlineImages || {}) },
      progress: baseBook.progress || incomingBook.progress,
      truncatedStartTurn: hasStartFromOne ? 0 : (incomingBook.stats?.truncatedStartTurn || baseBook.stats?.truncatedStartTurn || 0),
      isRelativeRecent: hasStartFromOne ? false : Boolean(baseBook.stats?.isRelativeRecent && incomingBook.stats?.isRelativeRecent),
      turns: mergedTurns,
    });
  }

  // 분할 파일 이름에서 공통 베이스 제목 추출 (예: "작품명_20261226-1130_1-1000턴_1of2.txt" -> "작품명")
  function normalizeSplitBaseKey(book, filename = '') {
    if (book.chatId) return `chat:${book.chatId}`;
    const fn = filename.replace(/\.[^.]+$/, '');
    const m = fn.match(/^(.+?)(?:_\d{8}-\d{4})?_(?:프롤로그|\d+(?:-\d+)?턴)(?:_\d+of\d+)?$/i)
      || fn.match(/^(.+?)_(?:part|split)?\d+of\d+$/i);
    if (m) return `split:${m[1].trim()}`;
    return '';
  }

  function mergeSplitBookList(items) {
    // items: [{ book, filename }]
    if (items.length <= 1) return items.map(x => x.book);
    const groups = new Map();
    const result = [];

    for (const item of items) {
      const key = normalizeSplitBaseKey(item.book, item.filename)
        || (items.every(x => x.book.title === items[0].book.title) ? `title:${item.book.title}` : '');
      if (!key) {
        result.push(item.book);
        continue;
      }
      if (!groups.has(key)) {
        groups.set(key, item.book);
        result.push(item.book);
      } else {
        const prev = groups.get(key);
        const merged = mergeTwoBooksTurns(prev, item.book);
        groups.set(key, merged);
        const idx = result.indexOf(prev);
        if (idx >= 0) result[idx] = merged;
      }
    }
    return result;
  }

  // ---------- 1. JSON 파서 (CCD 배열 JSON / crack-chat-plus JSON / .book.json / 브릿지 페이로드) ----------
  function cleanFilenameTitle(filename = '') {
    return String(filename || '')
      .replace(/\.[^.]+$/, '')
      .replace(/(?:_\d{8}-\d{4})?_(?:프롤로그|\d+(?:-\d+)?턴)(?:_\d+of\d+)?$/i, '')
      .replace(/_\d+of\d+$/i, '')
      .trim();
  }

  function parseJsonText(text, filename = '') {
    const data = JSON.parse(text);

    // 1) CCD(Crack Chat Downloader) 등 최상위 배열 JSON: [ { role, content }, ... ]
    if (Array.isArray(data)) {
      const title = cleanFilenameTitle(filename) || '크랙 대화';
      const turns = messagesToTurns(data);
      return {
        kind: 'book',
        book: finalizeBook({ title, turns, preserveTurnNumbers: false }),
      };
    }

    // 2) 크랙 라이브러리 전체 백업 JSON
    if (data && data.crackLibraryBackup && Array.isArray(data.books)) {
      return { kind: 'backup', payload: data };
    }
    // 3) 이미 완성된 크랙 라이브러리 단일 도서 (.book.json)
    if (data && Array.isArray(data.turns) && data.cover && data.stats) {
      return { kind: 'book', book: finalizeBook(data) };
    }

    // 4) crack-chat-plus JSON / 유저스크립트 브릿지 JSON / CCD 채팅방 객체
    const meta = data.meta || {};
    const story = data.story || data.character || {};
    const title = data.title || meta.title || story.name || cleanFilenameTitle(filename) || '크랙 대화';
    const chatTitle = meta.chatTitle || (story.name && data.title && story.name !== data.title ? data.title : '');
    const memories = Array.isArray(data.memories) ? data.memories : (Array.isArray(meta.memories) ? meta.memories : []);
    const rawUserNote = meta.userNote || data.userNote || (typeof story.userNote === 'string' ? story.userNote : story.userNote?.content) || '';
    const coverImage = meta.coverImage || data.coverImage || story.profileImage?.origin || story.profileImage?.w600 || story.profileImage?.w200 || story.profileImage?.url || '';
    let turns = [];

    if (Array.isArray(data.turns)) {
      turns = data.turns.map((t, idx) => ({
        no: t.no ?? (t.prologue ? 0 : idx + 1),
        prologue: Boolean(t.prologue || t.no === 0),
        label: t.label || (t.prologue ? '프롤로그' : `${t.no ?? idx + 1}턴`),
        user: t.user ? { content: t.user.content || '', images: extractMsgImages(t.user), createdAt: t.user.createdAt } : null,
        replies: Array.isArray(t.replies)
          ? t.replies.map(r => ({ content: r.content || '', images: extractMsgImages(r), createdAt: r.createdAt, model: r.model }))
          : (t.assistant || t.character ? [{ content: (t.assistant || t.character).content || '' }] : []),
      }));
    } else if (Array.isArray(data.messages)) {
      turns = messagesToTurns(data.messages);
    }

    return {
      kind: 'book',
      book: finalizeBook({
        title,
        chatTitle,
        coverImage,
        storyId: meta.storyId || data.storyId || story._id || '',
        chatId: meta.chatId || data.chatId || data._id || '',
        userNote: rawUserNote,
        memories,
        offlineImages: (data.offlineImages && typeof data.offlineImages === 'object') ? data.offlineImages : {},
        turns,
      }),
    };
  }

  // ---------- 2. TXT 파서 (CCD [user/assistant message] === · crack-chat-plus ===== TURN N ===== · 일반 TXT) ----------
  function parseTxtText(raw, filename = '') {
    const text = String(raw || '').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
    const fallbackTitle = cleanFilenameTitle(filename) || '크랙 대화';

    // A) Crack Chat Downloader (CCD) TXT 형식: [user message] / [assistant message] (=== 구분자)
    const reCcdHeader = /^\[(?:user|assistant)\s+message\]\s*$/im;
    if (reCcdHeader.test(text)) {
      const normalized = '\n' + text.trim();
      // === 구분선이 있든 없든 줄 시작의 [user message] / [assistant message] 마커로 정확히 분리
      const chunks = normalized.split(/\n(?:[ \t]*===[ \t]*\n+)?\[((?:user|assistant))\s+message\][ \t]*\n+/i);
      const msgs = [];
      for (let i = 1; i < chunks.length; i += 2) {
        const role = chunks[i].toLowerCase() === 'user' ? 'user' : 'assistant';
        const body = (chunks[i + 1] || '').replace(/\n+[ \t]*===[ \t]*$/, '').trim();
        msgs.push({ role, content: body });
      }
      // CCD TXT는 generateTxt(chronologicalMessages)로 이미 시간순(오래된 순) 저장됨
      const turns = [];
      let cur = null;
      for (const m of msgs) {
        if (m.role === 'user') {
          if (cur && !cur.prologue && cur.user && !cur.replies.length) {
            cur.user.content = [cur.user.content, m.content].filter(Boolean).join('\n\n');
          } else {
            cur = { prologue: false, user: { content: m.content }, replies: [] };
            turns.push(cur);
          }
        } else {
          if (turns.length === 0) {
            turns.push({ no: 0, prologue: true, user: null, replies: [{ content: m.content }] });
            cur = null;
          } else if (!cur || cur.replies.length > 0) {
            cur = { prologue: false, user: null, replies: [{ content: m.content }] };
            turns.push(cur);
          } else {
            cur.replies.push({ content: m.content });
          }
        }
      }
      return { kind: 'book', book: finalizeBook({ title: fallbackTitle, turns, preserveTurnNumbers: false }) };
    }

    // B) crack-chat-plus TXT 형식: ===== TURN N ===== (숫자 · 프롤로그 · 최근 N 모두 지원)
    const turnMarker = /(?:^|\n)={4,}\s*TURN\s+([^\n=]+?)\s*={4,}\n/;
    if (turnMarker.test(text)) {
      const firstSplit = text.search(/={4,}\s*TURN\s+/);
      const header = text.slice(0, firstSplit).trim();
      const body = text.slice(firstSplit);

      const hLines = header.split('\n');
      const title = (hLines[0] || fallbackTitle).trim();
      let chatTitle = '';
      let userNote = '';
      const memories = [];

      const mChat = header.match(/^대화:\s*(.+)$/m);
      if (mChat) chatTitle = mChat[1].trim();
      const mChatId = header.match(/^채팅방\s*ID:\s*(\S+)$/m);
      const chatId = mChatId ? mChatId[1].trim() : '';

      const memIdx = header.search(/^장기기억\s+[\d,]+개:/m);
      const unIdx = header.search(/^유저노트:/m);
      if (unIdx >= 0) {
        const slice = header.slice(unIdx, memIdx > unIdx ? memIdx : undefined).replace(/^유저노트:\s*\n?/, '');
        userNote = slice.trim();
      }
      if (memIdx >= 0) {
        const mLines = header.slice(memIdx).split('\n').slice(1);
        for (const l of mLines) {
          const s = l.replace(/^-\s*/, '').trim();
          if (!s) continue;
          const colon = s.indexOf(': ');
          if (colon > 0 && colon < 40) memories.push({ title: s.slice(0, colon), summary: s.slice(colon + 2) });
          else memories.push({ title: '', summary: s });
        }
      }

      const parts = body.split(/={4,}\s*TURN\s+([^\n=]+?)\s*={4,}\n/);
      const turns = [];
      let hasRecentLabel = false;
      for (let i = 1; i < parts.length; i += 2) {
        const noStr = parts[i].trim();
        const seg = (parts[i + 1] || '').replace(/\n?\(다른 버전 \d+\)\n[\s\S]*$/, '').trim();
        if (/^최근\s*\d+/.test(noStr)) hasRecentLabel = true;
        const numMatch = noStr.match(/^(\d+)$/) || noStr.match(/^최근\s*(\d+)$/);
        const no = numMatch ? Number(numMatch[1]) : null;
        const isPrologue = no === 0 || noStr === '프롤로그';

        const userParts = [];
        const replies = [];
        const blocks = seg.split(/\n(?=\[(?:USER|CHARACTER)\]\n)/);
        for (const b of blocks) {
          if (b.startsWith('[USER]\n')) {
            userParts.push(b.slice(7).trim());
          } else if (b.startsWith('[CHARACTER]\n')) {
            replies.push({ content: b.slice(12).trim() });
          } else if (b.trim()) {
            replies.push({ content: b.trim() });
          }
        }
        const joinedUser = userParts.filter(Boolean).join('\n\n');
        turns.push({
          no: isPrologue ? 0 : no,
          prologue: isPrologue || (turns.length === 0 && !joinedUser && no === 0),
          user: joinedUser ? { content: joinedUser } : null,
          replies,
        });
      }

      return { kind: 'book', book: finalizeBook({ title, chatTitle, chatId, userNote, memories, turns, isRelativeRecent: hasRecentLabel }) };
    }

    // C) [USER] / [CHARACTER] 또는 [나] / [AI] 태그만 있는 일반 로그 TXT
    if (/^\[(?:USER|CHARACTER|AI|ASSISTANT|나)\]\s*$/im.test(text)) {
      const blocks = ('\n' + text).split(/\n\[((?:USER|CHARACTER|AI|ASSISTANT|나))\][ \t]*\n/i);
      const msgs = [];
      for (let i = 1; i < blocks.length; i += 2) {
        const tag = blocks[i].toUpperCase();
        const role = (tag === 'USER' || tag === '나') ? 'user' : 'assistant';
        msgs.push({ role, content: (blocks[i + 1] || '').trim() });
      }
      return { kind: 'book', book: finalizeBook({ title: fallbackTitle, turns: messagesToTurns(msgs), preserveTurnNumbers: false }) };
    }

    // D) 순수 일반 소설 TXT 폴백
    const chunks = text.split(/\n{3,}/).map(s => s.trim()).filter(Boolean);
    const turns = (chunks.length ? chunks : [text]).map((c, idx) => ({
      no: idx + 1,
      prologue: false,
      replies: [{ content: c }],
    }));
    return { kind: 'book', book: finalizeBook({ title: fallbackTitle, turns, preserveTurnNumbers: false }) };
  }

  // ---------- 3. Markdown 파서 (crack-chat-plus MD — 본문 안의 ## 소제목 오인식 원천 방지!) ----------
  function parseMdText(raw, filename = '') {
    const text = String(raw || '').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
    const titleMatch = text.match(/^#\s+(.+)$/m);
    const title = titleMatch ? titleMatch[1].trim() : (cleanFilenameTitle(filename) || '마크다운 이야기');
    const chatMatch = text.match(/^-\s*대화:\s*(.+)$/m);
    const chatTitle = chatMatch ? chatMatch[1].trim() : '';

    // 실제 턴 헤더(## 프롤로그 / ## 12턴 / ## 최근 12 뒤에 **나** 또는 **AI** 또는 **프롤로그**가 오는 패턴)만 매칭!
    const turnHeaderRe = /^##\s+(프롤로그|\d+\s*턴|최근\s+\d+)\s*\n+(?=\*\*(?:나|AI|프롤로그)\*\*)/gm;
    const matches = [...text.matchAll(turnHeaderRe)];
    if (!matches.length) {
      return parseTxtText(text, filename);
    }

    const headerPart = text.slice(0, matches[0].index);
    const mdChatIdM = headerPart.match(/^-\s*채팅방\s*ID:\s*`?([^`\s\n]+)`?/m);
    const chatId = mdChatIdM ? mdChatIdM[1].trim() : '';
    let userNote = '';
    const memories = [];
    const unMatch = headerPart.match(/^##\s+유저노트\s*\n+([\s\S]*?)(?=\n##\s+|\n---+\s*(?:\n|$)|$)/m);
    if (unMatch) {
      userNote = unMatch[1].split('\n').map(l => l.replace(/^>\s?/, '')).join('\n').trim();
    }
    const memMatch = headerPart.match(/^##\s+장기기억(?:\s*\([\d,]+개\))?\s*\n+([\s\S]*?)(?=\n##\s+|\n---+\s*(?:\n|$)|$)/m);
    if (memMatch) {
      for (const line of memMatch[1].split('\n')) {
        const s = line.replace(/^-\s*/, '').trim();
        if (!s) continue;
        const boldM = s.match(/^\*\*(.+?)\*\*\s*(?:—|–|-|:)\s*(.+)$/);
        if (boldM) memories.push({ title: boldM[1].trim(), summary: boldM[2].trim() });
        else memories.push({ title: '', summary: s });
      }
    }

    const turns = [];
    let hasRecentMd = false;
    for (let i = 0; i < matches.length; i++) {
      const heading = matches[i][1].trim();
      if (/^최근\s+\d+/.test(heading)) hasRecentMd = true;
      const start = matches[i].index + matches[i][0].length;
      const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
      let chunk = text.slice(start, end).replace(/<details><summary>다른 버전[\s\S]*?<\/details>/g, '').trim();

      const isPrologue = heading === '프롤로그';
      const noM = heading.match(/^(\d+)\s*턴$/) || heading.match(/^최근\s+(\d+)$/);
      const no = isPrologue ? 0 : (noM ? Number(noM[1]) : null);

      const userParts = [];
      const replies = [];
      const roleBlocks = ('\n' + chunk).split(/\n\*\*(나|AI|프롤로그)\*\*[ \t]*\n+/);
      if (roleBlocks.length >= 3) {
        for (let k = 1; k < roleBlocks.length; k += 2) {
          const who = roleBlocks[k];
          const c = (roleBlocks[k + 1] || '').trim();
          if (who === '나') userParts.push(c);
          else if (c) replies.push({ content: c });
        }
      } else if (chunk) {
        replies.push({ content: chunk });
      }
      const joinedUser = userParts.filter(Boolean).join('\n\n');
      turns.push({
        no,
        prologue: isPrologue,
        label: heading,
        user: joinedUser ? { content: joinedUser } : null,
        replies,
      });
    }

    return { kind: 'book', book: finalizeBook({ title, chatTitle, chatId, userNote, memories, turns, isRelativeRecent: hasRecentMd }) };
  }

  // ---------- 4. HTML 파서 (단독 소장본 · CCD 전체 채팅 백업 HTML · CCD 단일 HTML · crack-chat-plus HTML) ----------
  function domBlockToPlainMarkdown(rootEl) {
    if (!rootEl) return '';
    const clone = rootEl.cloneNode(true);
    // CCD 편집/삭제 버튼 UI 제거
    clone.querySelectorAll('.message-actions, script, style, button').forEach(el => el.remove());
    clone.querySelectorAll('img').forEach(img => {
      const src = img.getAttribute('src') || '';
      const alt = img.getAttribute('alt') || '';
      if (src) img.replaceWith(`\n![${alt}](${src})\n`);
    });
    clone.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
    clone.querySelectorAll('hr').forEach(hr => hr.replaceWith('\n\n---\n\n'));
    clone.querySelectorAll('p, div, li, blockquote, pre, h1, h2, h3, h4, h5, h6').forEach(blk => {
      blk.append('\n\n');
    });
    return (clone.textContent || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function base64ToU8(b64) {
    const clean = String(b64 || '').replace(/\s+/g, '');
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function parseHtmlTextAsync(raw, filename = '') {
    // 1) 크랙 라이브러리 단독 소장본 HTML 무손실 복원
    const embedMatch = raw.match(/<script[^>]*id="crack-library-book-data"[^>]*>([\s\S]*?)<\/script>/i);
    if (embedMatch) {
      try { return parseJsonText(embedMatch[1].trim(), filename); } catch (_) {}
    }

    const doc = new DOMParser().parseFromString(raw, 'text/html');

    // 2) CCD 「전체 채팅 저장」 백업 HTML (<script id="compressed-chat-data"> 내장 다중 채팅방 gzip)
    const ccdFullEl = doc.getElementById('compressed-chat-data');
    if (ccdFullEl && ccdFullEl.textContent) {
      const store = JSON.parse(ccdFullEl.textContent);
      const dec = new TextDecoder('utf-8');
      const books = [];
      for (const b64 of Object.values(store)) {
        if (!b64) continue;
        try {
          const ungzipped = await gunzipBytes(base64ToU8(b64));
          const roomObj = JSON.parse(dec.decode(ungzipped));
          if (!Array.isArray(roomObj?.messages) || !roomObj.messages.length) continue;
          const info = roomObj.story || roomObj.character || {};
          const title = info.name || roomObj.title || '크랙 대화';
          const coverImage = info.profileImage?.origin || info.profileImage?.w600 || info.profileImage?.w200 || '';
          const userNote = typeof info.userNote === 'string' ? info.userNote : (info.userNote?.content || '');
          // CCD startFullDownloadProcess는 messages.reverse()로 이미 시간순 저장함
          const turns = [];
          let cur = null;
          for (const m of roomObj.messages) {
            const role = m.role === 'user' ? 'user' : 'assistant';
            const norm = {
              content: String(m.content ?? ''),
              images: extractMsgImages(m),
              createdAt: m.createdAt || idToIsoTime(m._id),
              model: m.crackerModel || '',
            };
            if (role === 'user') {
              if (cur && !cur.prologue && cur.user && !cur.replies.length) {
                cur.user.content = [cur.user.content, norm.content].filter(Boolean).join('\n\n');
              } else {
                cur = { prologue: false, user: norm, replies: [] };
                turns.push(cur);
              }
            } else if (!turns.length) {
              turns.push({ no: 0, prologue: true, user: null, replies: [norm] });
              cur = null;
            } else if (!cur || cur.replies.length > 0) {
              cur = { prologue: false, user: null, replies: [norm] };
              turns.push(cur);
            } else {
              cur.replies.push(norm);
            }
          }
          books.push(finalizeBook({
            title,
            chatTitle: roomObj.title && roomObj.title !== title ? roomObj.title : '',
            coverImage,
            storyId: info._id || '',
            chatId: roomObj._id || '',
            userNote,
            turns,
            preserveTurnNumbers: false,
          }));
        } catch (err) {
          console.warn('[크랙 라이브러리] CCD 전체 백업 방 복원 건너뜀:', err);
        }
      }
      if (books.length) return { kind: 'books', books };
    }

    // 3) CCD 단일 채팅방 HTML (.chat-container .message-wrapper.user / .assistant)
    const ccdWrappers = [...doc.querySelectorAll('.chat-container .message-wrapper, .message-wrapper.user, .message-wrapper.assistant')];
    if (ccdWrappers.length) {
      const charNameEl = doc.querySelector('.character-name');
      const rawDocTitle = (doc.title || '').replace(/\s*(?:Chat Log|-\s*채팅 로그|수정본)\s*$/gi, '').trim();
      const title = (charNameEl?.textContent || rawDocTitle || cleanFilenameTitle(filename) || '크랙 대화').trim();
      let userNote = '';
      const unMatch = raw.match(/const\s+userNoteContent\s*=\s*("(?:\\.|[^"\\])*")\s*;/);
      if (unMatch) {
        try { userNote = JSON.parse(unMatch[1]); } catch (_) {}
      }

      const turns = [];
      let cur = null;
      for (const w of ccdWrappers) {
        const isUser = w.classList.contains('user');
        const bubble = w.querySelector('.message-bubble') || w;
        const content = domBlockToPlainMarkdown(bubble);
        if (!content) continue;
        if (isUser) {
          if (cur && !cur.prologue && cur.user && !cur.replies.length) {
            cur.user.content = [cur.user.content, content].filter(Boolean).join('\n\n');
          } else {
            cur = { prologue: false, user: { content }, replies: [] };
            turns.push(cur);
          }
        } else if (!turns.length) {
          turns.push({ no: 0, prologue: true, user: null, replies: [{ content }] });
          cur = null;
        } else if (!cur || cur.replies.length > 0) {
          cur = { prologue: false, user: null, replies: [{ content }] };
          turns.push(cur);
        } else {
          cur.replies.push({ content });
        }
      }
      return { kind: 'book', book: finalizeBook({ title, userNote, turns, preserveTurnNumbers: false }) };
    }

    // 4) crack-chat-plus / 크랙 라이브러리 HTML 로그 (section.t > .m.u / .m.a)
    const sections = [...doc.querySelectorAll('section.t')];
    if (sections.length) {
      const rawH1 = (doc.querySelector('header h1, h1')?.textContent || doc.title || cleanFilenameTitle(filename) || '크랙 대화').trim();
      const title = rawH1.replace(/\s*·\s*(?:프롤로그|\d+(?:-\d+)?턴).*$/, '').trim() || rawH1;
      let chatTitle = '';
      let chatId = '';
      for (const tr of doc.querySelectorAll('table.meta tr')) {
        const th = (tr.querySelector('th')?.textContent || '').trim();
        const td = (tr.querySelector('td')?.textContent || '').trim();
        if (th === '대화' && td) chatTitle = td;
        if (th === '채팅방 ID' && td) chatId = td;
      }

      const htmlToContent = txEl => {
        if (!txEl) return '';
        const clone = txEl.cloneNode(true);
        clone.querySelectorAll('img').forEach(img => {
          const src = img.getAttribute('src') || '';
          if (src) img.replaceWith(`\n![](${src})\n`);
        });
        clone.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
        return clone.textContent || '';
      };

      let hasRecentHtml = false;
      const turns = sections.map((sec, idx) => {
        const h2 = sec.querySelector(':scope > h2');
        const label = (h2?.textContent || '').trim();
        if (/^최근\s*\d+/.test(label)) hasRecentHtml = true;
        const isPrologue = label === '프롤로그' || sec.id === 'p';
        const noM = label.match(/^(\d+)\s*턴$/) || label.match(/^최근\s*(\d+)$/) || (sec.id || '').match(/^t(\d+)$/);
        const no = isPrologue ? 0 : (noM ? Number(noM[1]) : idx + 1);
        const userParts = [];
        const userImgs = [];
        let userTime = null;
        const replies = [];

        for (const mEl of sec.querySelectorAll(':scope > .m')) {
          const isUser = mEl.classList.contains('u');
          const tx = htmlToContent(mEl.querySelector('.tx'));
          const imgs = [...mEl.querySelectorAll('.pics img')].map(i => i.getAttribute('src')).filter(Boolean);
          const timeTxt = mEl.querySelector('time')?.textContent?.trim() || null;
          if (isUser) {
            if (tx) userParts.push(tx);
            userImgs.push(...imgs);
            if (!userTime && timeTxt) userTime = timeTxt;
          } else {
            replies.push({ content: tx, images: imgs, createdAt: timeTxt });
          }
        }
        const user = (userParts.length || userImgs.length)
          ? { content: userParts.join('\n\n'), images: userImgs, createdAt: userTime }
          : null;
        return { no, prologue: isPrologue, label, user, replies };
      });

      return { kind: 'book', book: finalizeBook({ title, chatTitle, chatId, turns, isRelativeRecent: hasRecentHtml }) };
    }

    return parseTxtText(doc.body?.textContent || raw, filename);
  }

  function parseHtmlText(raw, filename = '') {
    // 동기 호출 호환용 (CCD 전체 채팅 gzip이 아닌 단일 HTML 처리)
    const embedMatch = raw.match(/<script[^>]*id="crack-library-book-data"[^>]*>([\s\S]*?)<\/script>/i);
    if (embedMatch) {
      try { return parseJsonText(embedMatch[1].trim(), filename); } catch (_) {}
    }
    const doc = new DOMParser().parseFromString(raw, 'text/html');
    const ccdWrappers = [...doc.querySelectorAll('.chat-container .message-wrapper, .message-wrapper.user, .message-wrapper.assistant')];
    if (ccdWrappers.length || doc.querySelector('section.t')) {
      // parseHtmlTextAsync의 동기 분기와 동일하게 실행하기 위해 텍스트 파싱 대신 즉시 DOM 처리
    }
    // 비동기 진입점(parseAnyFile / parseTextByExtAsync)을 기본으로 사용
    throw new Error('HTML 파일은 parseAnyFile로 불러와 주세요.');
  }

  // ---------- 5. EPUB / ZIP 파일 파서 (분할 저장된 파트 자동 합본 지원!) ----------
  async function parseArchiveFile(file) {
    const buf = await file.arrayBuffer();
    const entries = await unzipBuffer(buf);
    const dec = new TextDecoder('utf-8');

    // 1) 크랙 라이브러리 ZIP 백업인지 확인
    if (entries.has('crack-library-backup.json')) {
      const txt = dec.decode(entries.get('crack-library-backup.json'));
      return parseJsonText(txt, file.name);
    }

    // 2) ZIP 안에 분할 저장된 로그(.txt / .json / .md / .html)들이 들어 있는 경우 -> 이름순 정렬 후 같은 방 자동 합본!
    const opfEntry = [...entries.keys()].find(k => k.endsWith('.opf'));
    if (!opfEntry) {
      const sortedEntries = [...entries.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ko', { numeric: true }));
      const collected = [];
      for (const [name, bytes] of sortedEntries) {
        if (/(?:^|\/)\.|__MACOSX/i.test(name)) continue;
        if (/(?:^|\/)_전체목록_요약\.txt$/i.test(name)) continue;
        if (/\.(json|txt|md|html|htm)$/i.test(name)) {
          const text = dec.decode(bytes);
          const baseName = name.split('/').pop();
          const res = await parseTextByExtAsync(text, baseName);
          if (res.kind === 'backup') return res;
          if (res.kind === 'book') collected.push({ book: res.book, filename: baseName });
          else if (res.kind === 'books') {
            for (const b of res.books) collected.push({ book: b, filename: baseName });
          }
        }
      }
      const mergedBooks = mergeSplitBookList(collected);
      if (mergedBooks.length === 1) return { kind: 'book', book: mergedBooks[0] };
      return { kind: 'books', books: mergedBooks };
    }

    // 3) EPUB (crack-chat-plus EPUB 포함)
    const opfXml = dec.decode(entries.get(opfEntry));
    const opfDoc = new DOMParser().parseFromString(opfXml, 'application/xml');
    let title = (opfDoc.querySelector('title')?.textContent || cleanFilenameTitle(file.name)).replace(/\s*·\s*(?:프롤로그|\d+(?:-\d+)?턴).*$/, '').trim();

    const chapterKeys = [...entries.keys()]
      .filter(k => /OEBPS\/c\d+\.xhtml$/i.test(k) || (/\.xhtml$/i.test(k) && !/(nav|info)\.xhtml$/i.test(k)))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

    const turns = [];
    for (const key of chapterKeys) {
      const xhtml = dec.decode(entries.get(key));
      const doc = new DOMParser().parseFromString(xhtml, 'application/xhtml+xml');
      const secs = [...doc.querySelectorAll('section.t')];
      if (secs.length) {
        for (const sec of secs) {
          const label = (sec.querySelector(':scope > h2')?.textContent || '').trim();
          const isPrologue = label === '프롤로그';
          const noM = label.match(/^(\d+)\s*턴$/) || label.match(/^최근\s*(\d+)$/);
          const userParts = [];
          const userImgs = [];
          const replies = [];
          for (const mEl of sec.querySelectorAll(':scope > div.m')) {
            const isU = mEl.classList.contains('u');
            const pList = [...mEl.querySelectorAll('p:not(.who):not(.img)')];
            const content = pList.map(p => {
              const c = p.cloneNode(true);
              c.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
              return c.textContent || '';
            }).join('\n\n');
            const imgs = [...mEl.querySelectorAll('p.img a')].map(a => a.getAttribute('href')).filter(Boolean);
            if (isU) {
              if (content) userParts.push(content);
              userImgs.push(...imgs);
            } else {
              replies.push({ content, images: imgs });
            }
          }
          const user = (userParts.length || userImgs.length) ? { content: userParts.join('\n\n'), images: userImgs } : null;
          turns.push({ no: isPrologue ? 0 : (noM ? Number(noM[1]) : null), prologue: isPrologue, label, user, replies });
        }
      } else {
        const bodyText = doc.body?.textContent?.trim();
        if (bodyText) turns.push({ replies: [{ content: bodyText }] });
      }
    }
    return { kind: 'book', book: finalizeBook({ title, turns }) };
  }

  async function parseTextByExtAsync(text, filename = '') {
    const lower = filename.toLowerCase();
    const trimmed = text.trim();
    if (lower.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try { return parseJsonText(text, filename); } catch (e) {
        if (lower.endsWith('.json')) throw e;
      }
    }
    if (lower.endsWith('.html') || lower.endsWith('.htm') || /^<!doctype html|^<html/i.test(trimmed)) {
      return parseHtmlTextAsync(text, filename);
    }
    if (lower.endsWith('.md') && !/={4,}\s*TURN\s+/.test(text)) {
      return parseMdText(text, filename);
    }
    return parseTxtText(text, filename);
  }

  async function parseAnyFile(file) {
    const lower = (file.name || '').toLowerCase();
    if (lower.endsWith('.epub') || lower.endsWith('.zip')) {
      return parseArchiveFile(file);
    }
    const text = await file.text();
    return parseTextByExtAsync(text, file.name);
  }

  // ---------- 웹소설 문단 AST 조판기 ----------
  const RE_HUD_LINE = /^(?:p\.\s*\d+\b.*|>\s*p\.\s*\d+.*|```[^`\n]{2,120}```|\[\s*\d{2,4}[년./-].*\]|\[\s*#?\d+\s*(?:턴|화|장|일)?\b.*\])$/i;
  const RE_SINGLE_PIPE_HUD = /^(?:\[[^\]\n]+[|｜][^\]\n]+\]|(?:p\.\s*\d+|#\s*\d+|\d{2,4}\s*(?:년|[./-])\s*\d{1,2}[^|\n｜]*|(?:Day|Turn|Episode|EP|Stage|제\s*\d+\s*[화장일턴])\b[^|\n｜]*)\s*[|｜]\s*.+)$/i;
  const RE_MULTI_PIPE_STATUS = /^[^|\n｜]{1,24}[|｜][^|\n｜]{1,36}[|｜].+$/;
  const RE_PIPE_DIALOGUE = /^(?:\*\*([^*\n|｜[\]]{1,20})\*\*|([^\s|｜*<>"“[\]#\-•>][^\n|｜*<>"“[\]]{0,17}))\s*[|｜]\s*(.+)$/;
  const RE_SPEAKER_LINE = /^(?:—|―|--)\s*\*\*([^*]+)\*\*\.?\s*$|^(?:—|―)\s*([^\s\n"—.!?…,;:~'”’()[\]][^\n"—.!?…,;:~'”’()[\]]{0,15})\s*$/;
  const RE_HR_LINE = /^\s*(?:---+|\*\*\*+|___+)\s*$/;
  const RE_SINGLE_IMG = new RegExp(
    String.raw`^\s*(?:\[!\[([^\]]*)\]\(\s*(${IMG_URL_BODY})(?:\s+"[^"]*")?\s*\)\]\([^)\n]*\)|!\[([^\]]*)\]\(\s*(${IMG_URL_BODY})(?:\s+"[^"]*")?\s*\))\s*$`
  );
  const RE_SINGLE_HTML_IMG = /^\s*<img\b[^>]*?\bsrc=["']((?:https?:\/\/|data:image\/|\.?\/?assets\/)[^"']+)["'][^>]*>\s*$/i;
  const RE_MD_IMG_LINKS_LINE = /^\s*(?:\[이미지\s*\d*\]\(\s*https?:\/\/[^\s)]+\s*\)(?:\s*·\s*)?)+\s*$/;
  const RE_RAW_IMG_URL = /^\s*(https?:\/\/\S+\.(?:png|jpe?g|webp|gif|avif)(?:\?\S*)?)\s*$/i;

  function escHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function unescapeHtml(s) {
    return String(s ?? '').replace(/&(?:amp|lt|gt|quot|#39);/g, m => (
      { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }[m] || m
    ));
  }

  function safeCssUrl(u) {
    return String(u ?? '').trim().replace(/['"()\\\r\n]/g, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'));
  }

  function highlightHtmlText(safeHtml, searchQuery) {
    const q = String(searchQuery ?? '').trim();
    if (!q) return safeHtml;
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    return safeHtml.split(/(<[^>]+>)/g).map((part, idx) => {
      if (idx % 2 === 1 || !part) return part;
      const raw = unescapeHtml(part);
      re.lastIndex = 0;
      let m = re.exec(raw);
      if (!m) return part;
      let out = '', pos = 0;
      while (m) {
        if (m.index > pos) out += escHtml(raw.slice(pos, m.index));
        out += `<mark class="nv-hit">${escHtml(m[0])}</mark>`;
        pos = m.index + m[0].length;
        if (!m[0].length) { re.lastIndex++; break; }
        m = re.exec(raw);
      }
      if (pos < raw.length) out += escHtml(raw.slice(pos));
      return out;
    }).join('');
  }

  function formatNovelInline(text, { highlightDialogue = true, searchQuery = '' } = {}) {
    let safe = escHtml(text);
    safe = safe.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
    safe = safe.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em class="nar">$2</em>');
    if (highlightDialogue) {
      safe = safe.replace(/(&quot;(?:(?!&quot;)[^\n])+&quot;|“[^”\n]+?”)/g, '<span class="nv-dlg">$1</span>');
    }
    if (searchQuery) {
      safe = highlightHtmlText(safe, searchQuery);
    }
    return safe.replace(/\n/g, '<br>');
  }

  function parseMessageBlocks(content, attachedImages = [], role = 'assistant') {
    const cleaned = stripHiddenBlocks(content);
    const lines = cleaned.split('\n');
    const blocks = [];
    const seenImgs = new Set();
    let paraBuf = [];
    let currentSpeaker = '';

    const flushPara = () => {
      if (!paraBuf.length) return;
      const joined = paraBuf.join('\n').trim();
      paraBuf = [];
      if (!joined) return;
      const isDialogue = /^(?:["“‘']|—\s*["“])/.test(joined);
      blocks.push({ type: 'p', text: joined, isDialogue, role, speaker: currentSpeaker });
    };

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      const trimmed = rawLine.trim();

      if (!trimmed) {
        flushPara();
        continue;
      }

      const imgM = RE_SINGLE_IMG.exec(trimmed);
      if (imgM) {
        flushPara();
        const alt = imgM[1] || imgM[3] || '';
        const url = imgM[2] || imgM[4];
        seenImgs.add(url);
        blocks.push({ type: 'illust', alt, url, role });
        continue;
      }
      const htmlImgM = RE_SINGLE_HTML_IMG.exec(trimmed);
      if (htmlImgM) {
        flushPara();
        seenImgs.add(htmlImgM[1]);
        blocks.push({ type: 'illust', alt: '', url: htmlImgM[1], role });
        continue;
      }
      if (RE_MD_IMG_LINKS_LINE.test(trimmed)) {
        flushPara();
        let lm;
        RE_IMG_LINK_MD.lastIndex = 0;
        while ((lm = RE_IMG_LINK_MD.exec(trimmed))) {
          seenImgs.add(lm[1]);
          blocks.push({ type: 'illust', alt: '', url: lm[1], role });
        }
        continue;
      }
      const rawImgM = RE_RAW_IMG_URL.exec(trimmed);
      if (rawImgM) {
        flushPara();
        seenImgs.add(rawImgM[1]);
        blocks.push({ type: 'illust', alt: '', url: rawImgM[1], role });
        continue;
      }

      if (trimmed.includes('![')) {
        RE_LINKED_OR_PLAIN_IMG_MD.lastIndex = 0;
        if (RE_LINKED_OR_PLAIN_IMG_MD.test(trimmed)) {
          flushPara();
          let last = 0, m;
          RE_LINKED_OR_PLAIN_IMG_MD.lastIndex = 0;
          while ((m = RE_LINKED_OR_PLAIN_IMG_MD.exec(trimmed))) {
            const before = trimmed.slice(last, m.index).trim();
            if (before) blocks.push({ type: 'p', text: before, isDialogue: /^["“]/.test(before), role, speaker: currentSpeaker });
            const alt = m[1] || m[3] || '';
            const url = m[2] || m[4];
            seenImgs.add(url);
            blocks.push({ type: 'illust', alt, url, role });
            last = m.index + m[0].length;
          }
          const after = trimmed.slice(last).trim();
          if (after) blocks.push({ type: 'p', text: after, isDialogue: /^["“]/.test(after), role, speaker: currentSpeaker });
          continue;
        }
      }

      if (RE_HR_LINE.test(trimmed)) {
        flushPara();
        blocks.push({ type: 'hr', role });
        continue;
      }

      if (
        RE_MULTI_PIPE_STATUS.test(trimmed) ||
        RE_SINGLE_PIPE_HUD.test(trimmed) ||
        (i < 4 && (RE_HUD_LINE.test(trimmed) || (trimmed.startsWith('>') && trimmed.length < 140)))
      ) {
        flushPara();
        const cleanHud = trimmed.replace(/^>\s*/, '').replace(/^```|```$/g, '').trim();
        blocks.push({ type: 'hud', text: cleanHud, role });
        continue;
      }

      const pipeM = RE_PIPE_DIALOGUE.exec(trimmed);
      if (pipeM) {
        flushPara();
        const spName = (pipeM[1] || pipeM[2] || '').trim();
        const spoken = (pipeM[3] || '').trim();
        currentSpeaker = spName;
        blocks.push({ type: 'pipe_dlg', speaker: spName, text: spoken, isDialogue: true, role });
        continue;
      }

      const spM = RE_SPEAKER_LINE.exec(trimmed);
      if (spM) {
        flushPara();
        currentSpeaker = (spM[1] || spM[2] || '').trim();
        blocks.push({ type: 'speaker', text: currentSpeaker, role });
        continue;
      }

      if (paraBuf.length && (/^["“‘]/.test(trimmed) || /["”’]\s*$/.test(paraBuf[paraBuf.length - 1]))) {
        flushPara();
      }
      paraBuf.push(trimmed);
    }
    flushPara();

    for (const u of (attachedImages || [])) {
      if (u && !seenImgs.has(u)) {
        seenImgs.add(u);
        blocks.push({ type: 'illust', alt: '', url: u, role });
      }
    }
    return blocks;
  }

  // 책 분량에 맞춘 회차당 턴 수 계산 ('auto'면 200턴 이하는 20턴, 1000턴 이하는 50턴, 그 이상 장편은 100턴 단위)
  function effectiveTurnsPerChapter(book, turnsPerChapter = 0) {
    const n = Number(turnsPerChapter);
    if (n > 0) return Math.max(5, n);
    const total = book?.stats?.turnCount || (book?.turns || []).length;
    if (total > 1000) return 100;
    if (total > 200) return 50;
    return 20;
  }

  // 턴 수 기준으로 정확히 회차 나누기 (예: 1화당 20턴이면 1~20턴 = 제 1화, 21~40턴 = 제 2화, 401~420턴 = 제 21화)
  function splitBookChapters(book, turnsPerChapter = 20) {
    const turns = book?.turns || [];
    if (!turns.length) return [];
    const size = effectiveTurnsPerChapter(book, turnsPerChapter);
    const chapters = [];
    let idx = 0;

    if (turns[0]?.prologue && turns.length > 1) {
      chapters.push({
        index: 0,
        title: '프롤로그',
        subtitle: extractFirstHud(turns[0]) || book.subtitle || '시작 장면',
        firstTurnNo: 0,
        lastTurnNo: 0,
        turns: [turns[0]],
        unitSize: size,
      });
      idx = 1;
    }

    const rest = turns.slice(idx);
    if (!rest.length) return chapters;

    if (size >= 9999) {
      const firstNo = rest[0]?.no ?? 1;
      const lastNo = rest[rest.length - 1]?.no ?? rest.length;
      const hudHint = extractFirstHud(rest[0]);
      chapters.push({
        index: chapters.length,
        title: '전체 본문',
        subtitle: `${firstNo === lastNo ? `${firstNo}턴` : `${firstNo} ~ ${lastNo}턴`}${hudHint ? ` · ${hudHint}` : ''}`,
        firstTurnNo: firstNo,
        lastTurnNo: lastNo,
        unitSize: size,
        turns: rest,
      });
      return chapters;
    }

    // 실제 턴 번호 기준 구간(1~20, 21~40, ...)으로 엄격하게 묶기
    const buckets = [];
    let curBucketIdx = null;
    let curGroup = [];
    for (let i = 0; i < rest.length; i++) {
      const t = rest[i];
      const no = (Number.isFinite(t.no) && t.no > 0) ? t.no : (i + 1);
      const bIdx = Math.floor((no - 1) / size);
      if (curBucketIdx !== null && bIdx !== curBucketIdx) {
        buckets.push({ bIdx: curBucketIdx, slice: curGroup });
        curGroup = [];
      }
      curBucketIdx = bIdx;
      curGroup.push(t);
    }
    if (curGroup.length) buckets.push({ bIdx: curBucketIdx, slice: curGroup });

    for (let k = 0; k < buckets.length; k++) {
      const { bIdx, slice } = buckets[k];
      const firstNo = slice[0]?.no ?? (bIdx * size + 1);
      const lastNo = slice[slice.length - 1]?.no ?? (firstNo + slice.length - 1);
      const epNo = bIdx + 1;
      const hudHint = extractFirstHud(slice[0]);
      chapters.push({
        index: chapters.length,
        title: `제 ${epNo}화`,
        subtitle: `${firstNo === lastNo ? `${firstNo}턴` : `${firstNo} ~ ${lastNo}턴`}${hudHint ? ` · ${hudHint}` : ''}`,
        firstTurnNo: firstNo,
        lastTurnNo: lastNo,
        unitSize: size,
        turns: slice,
      });
    }
    return chapters;
  }

  function extractFirstHud(turn) {
    if (!turn) return '';
    const firstMsg = turn.replies?.[0] || turn.user;
    if (!firstMsg) return '';
    const lines = stripHiddenBlocks(firstMsg.content).split('\n').slice(0, 4);
    for (const l of lines) {
      const t = l.trim().replace(/^>\s*/, '');
      if (/^p\.\s*\d+/i.test(t)) return t.replace(/^p\.\s*\d+\s*[·|/-]?\s*/i, '').slice(0, 36);
      const bm = t.match(/^\[\s*#\d+\s*[|｜]\s*([^|｜\]]+)/);
      if (bm) return bm[1].trim().slice(0, 32);
    }
    return '';
  }

  global.CrackParser = {
    uid,
    escHtml,
    safeCssUrl,
    highlightHtmlText,
    COVER_PALETTES,
    stripHiddenBlocks,
    finalizeBook,
    auditBookEmbeddedTurns,
    mergeTwoBooksTurns,
    mergeSplitBookList,
    parseAnyFile,
    parseTextByExtAsync,
    parseJsonText,
    parseTxtText,
    parseMdText,
    parseHtmlText: parseHtmlTextAsync,
    parseHtmlTextAsync,
    parseMessageBlocks,
    formatNovelInline,
    effectiveTurnsPerChapter,
    splitBookChapters,
    collectBookImages,
  };
})(window);
