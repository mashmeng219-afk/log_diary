// ==UserScript==
// @name         크랙 라이브러리 연동
// @namespace    https://github.com/dear-my-mrs/crack-library
// @version      1.3.0
// @icon         data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 128 128'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='5.5' x2='0' y2='122.5' gradientUnits='userSpaceOnUse'%3E%3Cstop offset='0' stop-color='%232C9BFF'/%3E%3Cstop offset='1' stop-color='%23047CFF'/%3E%3C/linearGradient%3E%3C/defs%3E%3Cpath d='M122.5 64.0 L122.4 68.9 L122.0 73.2 L121.5 77.2 L120.7 81.1 L119.7 84.8 L118.4 88.4 L117.0 91.9 L115.3 95.2 L113.5 98.3 L111.4 101.3 L109.1 104.1 L106.7 106.7 L104.1 109.1 L101.3 111.4 L98.3 113.5 L95.2 115.3 L91.9 117.0 L88.4 118.4 L84.8 119.7 L81.1 120.7 L77.2 121.5 L73.2 122.0 L68.9 122.4 L64.0 122.5 L59.1 122.4 L54.8 122.0 L50.8 121.5 L46.9 120.7 L43.2 119.7 L39.6 118.4 L36.1 117.0 L32.8 115.3 L29.7 113.5 L26.7 111.4 L23.9 109.1 L21.3 21.3 L18.9 104.1 L16.6 101.3 L14.5 98.3 L12.7 95.2 L11.0 91.9 L9.6 88.4 L8.3 84.8 L7.3 81.1 L6.5 77.2 L6.0 73.2 L5.6 68.9 L5.5 64.0 L5.6 59.1 L6.0 54.8 L6.5 50.8 L7.3 46.9 L8.3 43.2 L9.6 39.6 L11.0 36.1 L12.7 32.8 L14.5 29.7 L16.6 26.7 L18.9 23.9 L21.3 21.3 L23.9 18.9 L26.7 16.6 L29.7 14.5 L32.8 12.7 L36.1 11.0 L39.6 9.6 L43.2 8.3 L46.9 7.3 L50.8 6.5 L54.8 6.0 L59.1 5.6 L64.0 5.5 L68.9 5.6 L73.2 6.0 L77.2 6.5 L81.1 7.3 L84.8 8.3 L88.4 9.6 L91.9 11.0 L95.2 12.7 L98.3 14.5 L101.3 16.6 L104.1 18.9 L106.7 21.3 L109.1 23.9 L111.4 26.7 L113.5 29.7 L115.3 32.8 L117.0 36.1 L118.4 39.6 L119.7 43.2 L120.7 46.9 L121.5 50.8 L122.0 54.8 L122.4 59.1Z' fill='url%28%23g%29'/%3E%3Cpath d='M28.5 38.5C39.5 34.8 50.8 36.6 60.5 43.2V91.8C50.8 85.4 39.5 83.8 28.5 87.4C26 88.2 24 86.4 24 83.8V42.4C24 40.3 25.9 39.4 28.5 38.5Z' fill='%23fff'/%3E%3Cpath d='M99.5 38.5C88.5 34.8 77.2 36.6 67.5 43.2V91.8C77.2 85.4 88.5 83.8 99.5 87.4C102 88.2 104 86.4 104 83.8V42.4C104 40.3 102.1 39.4 99.5 38.5Z' fill='%23fff'/%3E%3C/svg%3E
// @description  크랙(crack.wrtn.ai) 현재 채팅방은 물론 내 계정의 모든 채팅방(2,000턴+ 장편 · 크랙 페인터 AI 삽화 · 장기기억 포함) 로그를 1턴부터 빠짐없이 전체 내보내기(ZIP: TXT·MD·HTML·JSON)하거나 「크랙 라이브러리」 서재로 한 번에 보내요.
// @author       dear-my-mrs
// @match        https://crack.wrtn.ai/*
// @downloadURL  https://raw.githubusercontent.com/dear-my-mrs/crack-library/main/userscript/crack-library.user.js
// @updateURL    https://raw.githubusercontent.com/dear-my-mrs/crack-library/main/userscript/crack-library.user.js
// @grant        GM_registerMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';

  const APP_VER = '1.3.0';
  const DEFAULT_LIBRARY_URL = 'https://dear-my-mrs.github.io/crack-library/';
  const API = 'https://crack-api.wrtn.ai/crack-gen';
  const PAGE_LIMITS = [500, 200, 100];
  const ROW_MARK = 'data-crack-library';
  const ROW_ALL_MARK = 'data-crack-library-all';
  const LEFT_BTN_MARK = 'data-crack-library-left-all';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const getLibraryUrl = () => {
    try { return GM_getValue('libraryUrl', DEFAULT_LIBRARY_URL) || DEFAULT_LIBRARY_URL; }
    catch { return DEFAULT_LIBRARY_URL; }
  };

  function readToken() {
    const m = document.cookie.match(/(?:^|;\s*)access_token=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  function routeChat(path = location.pathname) {
    const s = String(path);
    const m = s.match(/\/stories\/([^/]+)\/episodes\/([0-9a-f]{24})/i);
    if (m) return { storyId: m[1], chatId: m[2] };
    const c = s.match(/\/(?:episodes|chats|chat|c)\/([0-9a-f]{24})(?:[/?#]|$)/i);
    return c ? { storyId: '', chatId: c[1] } : null;
  }

  const idTime = id => /^[0-9a-f]{24}$/i.test(id || '') ? new Date(parseInt(id.slice(0, 8), 16) * 1000).toISOString() : null;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function fileSafeName(s, maxLen = 52) {
    return Array.from(
      String(s || '크랙대화')
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    ).slice(0, maxLen).join('').trim() || '크랙대화';
  }

  function fmtYmd(d = new Date()) {
    const dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt)) return '';
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function fmtDateTime(d = new Date()) {
    const dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt)) return '';
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
  }

  function fmtShortDate(d) {
    if (!d) return '';
    const dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt)) return '';
    return `${dt.getFullYear()}. ${dt.getMonth() + 1}. ${dt.getDate()}.`;
  }

  function wait(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const onAbort = () => {
        clearTimeout(t);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      const t = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  async function api(path, signal, quick = false) {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(API + path, {
        headers: {
          accept: 'application/json, text/plain, */*',
          authorization: `Bearer ${readToken()}`,
          platform: 'web',
          'wrtn-locale': 'ko-KR',
        },
        signal,
      });
      if (res.ok) {
        const body = await res.json();
        return body && typeof body === 'object' && 'data' in body ? body.data : body;
      }
      if (res.status === 401 && attempt < 1) { await wait(1200, signal); continue; }
      if ((res.status === 429 || (res.status >= 500 && !quick)) && attempt < 5) {
        const after = Number(res.headers.get('retry-after'));
        await wait(after > 0 ? Math.min(after, 20) * 1000 : Math.min(8000, 700 * (2 ** attempt)), signal);
        continue;
      }
      const err = new Error(res.status === 401 ? '로그인이 풀렸어요. 크랙을 새로고침한 뒤 다시 눌러 주세요.' : `크랙 서버 응답 오류 (HTTP ${res.status})`);
      err.status = res.status;
      throw err;
    }
  }

  // 내 계정의 모든 채팅방 목록 전체 페이지네이션 조회
  async function fetchAllChatRooms(onProgress, signal) {
    const rooms = [];
    const seenIds = new Set();
    const visitedCursors = new Set();
    let cursor = '';

    for (let page = 0; page < 500; page++) {
      const qs = new URLSearchParams({ limit: '40' });
      if (cursor) qs.set('cursor', cursor);
      const data = await api(`/v3/chats?${qs.toString()}`, signal);
      const rows = Array.isArray(data?.chats) ? data.chats : (Array.isArray(data) ? data : null);
      if (!rows) {
        if (page === 0) throw new Error('채팅방 목록 형식을 확인하지 못했어요. 로그인 상태를 확인해 주세요.');
        break;
      }
      for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue;
        const chatId = String(raw._id || raw.id || '').trim();
        if (!chatId || seenIds.has(chatId)) continue;
        seenIds.add(chatId);
        const storyObj = raw.story || raw.character || {};
        const storyId = String(storyObj._id || storyObj.id || raw.storyId || '').trim();
        const storyName = String(storyObj.name || '').replace(/\s+/g, ' ').trim();
        const chatTitle = String(raw.title || '').replace(/\s+/g, ' ').trim();
        const title = storyName || chatTitle || '크랙 대화';
        const subTitle = (storyName && chatTitle && chatTitle !== storyName) ? chatTitle : '';
        const updatedAt = raw.updatedAt || raw.lastMessageAt || raw.createdAt || idTime(chatId) || '';
        rooms.push({
          chatId,
          storyId,
          title,
          subTitle,
          storyName,
          chatTitle,
          updatedAt,
          rawChat: raw,
        });
      }
      onProgress?.(rooms.length, page + 1);
      const next = data?.nextCursor || data?.cursor || data?.next || data?.pageInfo?.nextCursor || data?.pagination?.nextCursor || '';
      if (!next || !rows.length) break;
      const nextKey = String(next);
      if (visitedCursors.has(nextKey)) break;
      visitedCursors.add(nextKey);
      cursor = nextKey;
      await wait(45, signal);
    }
    return rooms;
  }

  // 2,000턴+ 초장편 채팅방도 프롤로그·1턴까지 단 1개도 빠짐없이 안전하게 전체 조회
  async function fetchAllMessages(chatId, onProgress, signal) {
    const ends = [false, true].map(asc => ({ asc, list: [], cursor: null, cursors: new Set(), done: false }));
    const owner = new Map();
    let sizeIdx = 0, pages = 0;

    for (;;) {
      let got;
      try {
        got = await Promise.all(ends.map(e =>
          e.done || (e.asc && !pages)
            ? null
            : api(`/v3/chats/${chatId}/messages?limit=${PAGE_LIMITS[sizeIdx]}${e.asc ? '&sortOrder=asc' : ''}${e.cursor ? `&cursor=${encodeURIComponent(e.cursor)}` : ''}`, signal, sizeIdx < PAGE_LIMITS.length - 1)
        ));
      } catch (err) {
        if (signal?.aborted) throw err;
        if (sizeIdx < PAGE_LIMITS.length - 1) { sizeIdx++; continue; }
        throw err;
      }
      pages++;
      let met = false;
      for (const [i, e] of ends.entries()) {
        const data = got[i];
        if (!data) continue;
        const list = Array.isArray(data.messages) ? data.messages : [];
        for (const m of list) {
          if (!m || !m._id) continue;
          const has = owner.get(m._id);
          if (has === undefined) { owner.set(m._id, i); e.list.push(m); }
          else if (has !== i) met = true;
        }
        const next = data.nextCursor ? String(data.nextCursor) : '';
        if (!data.hasNext || !next || !list.length || e.cursors.has(next)) {
          e.done = true;
          if (!e.asc || ends[0].done) met = true;
          continue;
        }
        e.cursors.add(next);
        e.cursor = next;
      }
      onProgress?.(owner.size, pages);
      if (met || (ends[0].done && ends[1].done)) {
        return ends[0].list.concat(ends[1].list.reverse());
      }
      await wait(60, signal);
    }
  }

  async function fetchSummaries(chatId, signal) {
    const list = [];
    let cursor = '';
    for (let page = 0; page < 120; page++) {
      try {
        const data = await api(`/v3/chats/${chatId}/summaries?limit=20&type=longTerm&orderBy=oldest&filter=all${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, signal);
        const items = Array.isArray(data?.summaries) ? data.summaries : [];
        for (const s of items) {
          if (s?._id) list.push({ id: s._id, title: String(s.title || '').trim(), summary: String(s.summary || '').trim() });
        }
        if (!data?.nextCursor || !items.length) break;
        cursor = String(data.nextCursor);
      } catch {
        break;
      }
    }
    return list;
  }

  // ---------- 숨김 프롬프트 · 확장 주입 블록 정리 (TXT / MD / HTML 로그용) ----------
  const OPEN_TAG = '(?:<|&lt;)', CLOSE_TAG = '(?:>|&gt;)';
  const FAMILIES = 'RP_CONTEXT_MANAGER|WISH_SESSION_SETUP|RP_CTX';
  const RE_HIDDEN_BLOCK = new RegExp(`(?:(^|\\n)[\\\\?])?${OPEN_TAG}!--\\s*(${FAMILIES})(?:_START)?\\b(?:(?!${OPEN_TAG}!--\\s*\\2(?:_START)?\\b)[\\s\\S])*?\\2_END\\s*--${CLOSE_TAG}`, 'gi');
  const RE_TAG_BLOCK = name => new RegExp(`${OPEN_TAG}${name}\\b(?:(?!${OPEN_TAG}${name}\\b)[\\s\\S])*?${OPEN_TAG}\\/${name}\\s*${CLOSE_TAG}`, 'gi');
  const RE_CB_NOTE = /\[CB-NOTE\][\s\S]*?\[\/CB-NOTE\]/gi;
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

  // ---------- 크랙 페인터(IndexedDB 'crack-painter') 로컬 AI 삽화 자동 병합 ----------
  function kpFingerprint(s) {
    const str = String(s || '');
    let h = 5381;
    for (let i = 0; i < str.length; i += 1) h = (Math.imul(h, 33) + str.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  function kpPlainText(md) {
    return String(md || '')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/\[CB-NOTE\][\s\S]*?\[\/CB-NOTE\]/gi, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[*_~`#>]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function insertIllustrationAtParagraph(rawContent, paraIdx, mdImgTag) {
    const text = String(rawContent ?? '').replace(/\r\n?/g, '\n');
    const parts = text.split(/\n{2,}/);
    const visIndices = [];
    for (let i = 0; i < parts.length; i++) {
      const tr = parts[i].trim();
      if (!tr) continue;
      if (/^<!--[\s\S]*-->$/.test(tr) || /^\[CB-NOTE\][\s\S]*\[\/CB-NOTE\]$/i.test(tr) || /^```[\s\S]*```$/.test(tr)) continue;
      visIndices.push(i);
    }
    if (!visIndices.length) return text ? `${text}\n\n${mdImgTag}` : mdImgTag;
    const targetVis = Math.max(0, Math.min(Number(paraIdx) || 0, visIndices.length - 1));
    const insertAfterPart = visIndices[targetVis];
    parts.splice(insertAfterPart + 1, 0, mdImgTag);
    return parts.join('\n\n');
  }

  async function openCrackPainterDbReadOnly() {
    if (typeof indexedDB === 'undefined') return null;
    if (typeof indexedDB.databases === 'function') {
      try {
        const dbs = await indexedDB.databases();
        if (!dbs.some(d => d && d.name === 'crack-painter')) return null;
      } catch {}
    }
    return await new Promise(resolve => {
      let abortedEmpty = false;
      let req;
      try { req = indexedDB.open('crack-painter'); } catch { resolve(null); return; }
      req.onupgradeneeded = ev => {
        if (ev.oldVersion === 0) {
          abortedEmpty = true;
          try { ev.target.transaction.abort(); } catch {}
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        if (abortedEmpty || !db.objectStoreNames.contains('records') || !db.objectStoreNames.contains('images')) {
          try { db.close(); } catch {}
          resolve(null);
          return;
        }
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    });
  }

  function idbReq(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function blobToCompactDataUrl(blob, maxDim = 1440, quality = 0.88) {
    if (!(blob instanceof Blob)) return '';
    try {
      const bmp = await createImageBitmap(blob);
      const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
      bmp.close?.();
      return cv.toDataURL('image/webp', quality);
    } catch {
      return await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(String(fr.result || ''));
        fr.onerror = () => rej(fr.error);
        fr.readAsDataURL(blob);
      });
    }
  }

  async function collectCrackPainterMap(chatId, allMessages, chain, onProgress, externalDb = undefined) {
    const ownsDb = externalDb === undefined;
    const db = ownsDb ? await openCrackPainterDbReadOnly() : externalDb;
    if (!db) return { contentOverrides: new Map(), offlineImages: {}, count: 0 };

    try {
      const recTx = db.transaction('records', 'readonly');
      const recStore = recTx.objectStore('records');
      let roomRecs = [];
      if (recStore.indexNames.contains('room')) {
        roomRecs = (await idbReq(recStore.index('room').getAll(chatId))) || [];
      } else {
        const all = (await idbReq(recStore.getAll())) || [];
        roomRecs = all.filter(r => r && r.roomId === chatId);
      }
      if (!roomRecs.length) return { contentOverrides: new Map(), offlineImages: {}, count: 0 };

      const recByKey = new Map();
      for (const r of roomRecs) {
        if (r && r.messageKey && Array.isArray(r.history) && r.history.length) {
          recByKey.set(r.messageKey, r);
        }
      }
      if (!recByKey.size) return { contentOverrides: new Map(), offlineImages: {}, count: 0 };

      const turnIdToIds = new Map();
      for (const m of allMessages) {
        if (!m || !m.turnId) continue;
        let set = turnIdToIds.get(m.turnId);
        if (!set) { set = new Set(); turnIdToIds.set(m.turnId, set); }
        if (m._id) set.add(String(m._id));
        if (m.id) set.add(String(m.id));
        if (m.messageGroupId) set.add(String(m.messageGroupId));
      }

      const domIdToKey = new Map();
      if (routeChat()?.chatId === chatId) {
        for (const g of document.querySelectorAll('[data-message-group-id]')) {
          const gid = g.getAttribute('data-message-group-id');
          const fig = g.querySelector('.kp-figure[data-key]');
          if (gid && fig?.dataset?.key) domIdToKey.set(gid, fig.dataset.key);
        }
      }

      const matched = [];
      for (const m of chain) {
        if (!m || m.role === 'user') continue;
        const candIds = new Set();
        if (m._id) candIds.add(String(m._id));
        if (m.id) candIds.add(String(m.id));
        if (m.messageGroupId) candIds.add(String(m.messageGroupId));
        if (m.turnId) {
          candIds.add(String(m.turnId));
          const sibs = turnIdToIds.get(m.turnId);
          if (sibs) for (const sid of sibs) candIds.add(sid);
        }

        let hit = null;
        for (const cid of candIds) {
          const domKey = domIdToKey.get(cid);
          if (domKey && recByKey.has(domKey)) { hit = recByKey.get(domKey); break; }
          const hashed = `msg_${kpFingerprint(cid)}`;
          if (recByKey.has(hashed)) { hit = recByKey.get(hashed); break; }
        }
        if (!hit) {
          const plain = kpPlainText(m.content).slice(0, 4000);
          if (plain) {
            const tKey = `text_${kpFingerprint(plain)}`;
            if (recByKey.has(tKey)) hit = recByKey.get(tKey);
          }
        }
        if (hit) matched.push({ msg: m, rec: hit });
      }

      const contentOverrides = new Map();
      const offlineImages = {};
      let count = 0;

      for (let i = 0; i < matched.length; i++) {
        const { msg, rec } = matched[i];
        const idx = Math.max(0, Math.min(rec.history.length - 1, Number(rec.index) || 0));
        const shot = rec.history[idx];
        if (!shot?.imageId) continue;
        try {
          const blob = await idbReq(db.transaction('images', 'readonly').objectStore('images').get(shot.imageId));
          if (!blob) continue;
          const dataUrl = await blobToCompactDataUrl(blob);
          if (!dataUrl) continue;
          const syntheticUrl = `https://crack-painter.local/img/${encodeURIComponent(shot.imageId)}.webp`;
          const safeAlt = String(rec.title || '').replace(/[\[\]\r\n]/g, ' ').trim();
          offlineImages[syntheticUrl] = dataUrl;
          contentOverrides.set(
            msg._id,
            insertIllustrationAtParagraph(msg.content, rec.paragraph, `![${safeAlt}](${syntheticUrl})`)
          );
          count++;
          onProgress?.(count, matched.length);
        } catch {}
      }

      return { contentOverrides, offlineImages, count };
    } finally {
      if (ownsDb) {
        try { db.close(); } catch {}
      }
    }
  }

  function extractActiveChain(messages) {
    if (!Array.isArray(messages) || !messages.length) return [];
    const byTurn = new Map();
    for (const m of messages) if (m?.turnId && !byTurn.has(m.turnId)) byTurn.set(m.turnId, m);
    const chain = [], seen = new Set();
    let cur = messages[0] || null;
    while (cur && cur.turnId && !seen.has(cur.turnId)) {
      seen.add(cur.turnId);
      chain.push(cur);
      cur = cur.parentTurnId ? byTurn.get(cur.parentTurnId) : null;
    }
    if (chain.length <= 1 && messages.length > 2) {
      return [...messages].reverse();
    }
    chain.reverse();
    return chain;
  }

  function mergeChatObjects(fallbackChat, detailChat) {
    if (!fallbackChat) return detailChat || null;
    if (!detailChat) return fallbackChat;
    return {
      ...fallbackChat,
      ...detailChat,
      story: {
        ...(fallbackChat.story || fallbackChat.character || {}),
        ...(detailChat.story || detailChat.character || {}),
      },
    };
  }

  function buildBookPayload(route, chat, chain, memories, painterData = null, fallbackTitle = '') {
    const contentOverrides = painterData?.contentOverrides || new Map();
    const offlineImages = painterData?.offlineImages || {};

    const extractImgs = m => {
      const out = [];
      for (const src of [m.situationImages, m.images, m.imageUrls, m.media, m.attachments]) {
        if (!Array.isArray(src)) continue;
        for (const it of src) {
          const u = typeof it === 'string' ? it : (it?.url || it?.imageUrl || it?.origin || it?.src);
          if (u && /^https?:\/\//i.test(u) && !out.includes(String(u))) out.push(String(u));
        }
      }
      return out;
    };

    const turns = [];
    let tCur = null;
    for (const m of chain) {
      const role = m.role === 'user' ? 'user' : 'assistant';
      const isPrologue = role !== 'user' && (m.isPrologue === true || !m.parentTurnId);
      const rawContent = contentOverrides.has(m._id) ? contentOverrides.get(m._id) : String(m.content ?? '');
      const norm = {
        content: rawContent,
        images: extractImgs(m),
        createdAt: m.createdAt || idTime(m._id),
        model: m.crackerModel || '',
      };
      if (role === 'user' || !tCur || tCur.replies.length > 0) {
        tCur = { no: null, prologue: isPrologue, user: role === 'user' ? norm : null, replies: [] };
        turns.push(tCur);
        if (role === 'user') continue;
      }
      tCur.replies.push(norm);
    }

    let n = 1;
    for (const t of turns) {
      if (t.prologue) { t.no = 0; t.label = '프롤로그'; }
      else { t.no = n++; t.label = `${t.no}턴`; }
    }

    const story = chat?.story || chat?.character || {};
    const title = story.name || chat?.title || fallbackTitle || '크랙 대화';
    const chatNote = typeof chat?.userNote === 'string' ? chat.userNote : (chat?.userNote?.content || '');
    const storyNote = typeof story.userNote === 'string' ? story.userNote : (story.userNote?.content || '');
    const userNote = chatNote || storyNote || '';
    const coverImage = story.profileImage?.origin || story.profileImage?.url || story.profileImageUrl || story.thumbnail || story.coverImage || '';
    const storyId = route?.storyId || story._id || story.id || chat?.storyId || '';
    const chatId = route?.chatId || chat?._id || chat?.id || '';

    return {
      title,
      coverImage,
      offlineImages,
      meta: {
        title,
        chatTitle: chat?.title || '',
        coverImage,
        storyId,
        chatId,
        userNote,
        painterImages: painterData?.count || 0,
        savedAt: new Date().toISOString(),
        app: `Crack Library Bridge ${APP_VER}`,
      },
      memories: Array.isArray(memories) ? memories : [],
      turns,
    };
  }

  // ---------- 다중 포맷 로그 빌더 (TXT · MD · HTML · JSON) + UTF-8 ZIP 생성기 ----------
  function payloadTurnRange(turns) {
    if (!turns?.length) return '0턴';
    const hasPrologue = Boolean(turns[0]?.prologue);
    const real = turns.filter(t => !t.prologue);
    if (!real.length) return hasPrologue ? '프롤로그' : '0턴';
    const first = real[0].no || 1;
    const last = real[real.length - 1].no || real.length;
    const span = first === last ? `${first}턴` : `${first}~${last}턴`;
    return hasPrologue ? `프롤로그 + ${span}` : span;
  }

  function cleanMsgText(raw, cleanHidden = true) {
    const s = String(raw ?? '').replace(/\r\n?/g, '\n');
    return cleanHidden ? stripHiddenBlocks(s) : s.trim();
  }

  function computePayloadStats(payload, cleanHidden = true) {
    const turns = payload.turns || [];
    const realTurns = turns.filter(t => !t.prologue).length;
    let userChars = 0, aiChars = 0;
    for (const t of turns) {
      if (t.user) userChars += cleanMsgText(t.user.content, cleanHidden).length;
      for (const r of (t.replies || [])) aiChars += cleanMsgText(r.content, cleanHidden).length;
    }
    return { realTurns, totalChars: userChars + aiChars, userChars, aiChars };
  }

  function buildTxtLog(payload, { cleanHidden = true, includeMeta = true } = {}) {
    const meta = payload.meta || {};
    const turns = payload.turns || [];
    const stats = computePayloadStats(payload, cleanHidden);
    const out = ['\uFEFF', `${payload.title || '크랙 대화'}\n`];
    if (includeMeta && meta.chatTitle && meta.chatTitle !== payload.title) {
      out.push(`대화: ${meta.chatTitle}\n`);
    }
    out.push(`범위: ${payloadTurnRange(turns)} · 저장 ${fmtDateTime(meta.savedAt ? new Date(meta.savedAt) : new Date())}\n`);
    out.push(`통계: 총 ${stats.realTurns.toLocaleString('ko-KR')}턴 · ${stats.totalChars.toLocaleString('ko-KR')}자 (내 입력 ${stats.userChars.toLocaleString('ko-KR')}자 / AI ${stats.aiChars.toLocaleString('ko-KR')}자)\n`);
    if (meta.chatId) out.push(`채팅방 ID: ${meta.chatId}\n`);
    if (includeMeta && meta.userNote) {
      out.push(`\n유저노트:\n${String(meta.userNote).trim()}\n`);
    }
    const mem = includeMeta && Array.isArray(payload.memories) ? payload.memories : [];
    if (mem.length) {
      out.push(`\n장기기억 ${mem.length.toLocaleString('ko-KR')}개:\n`);
      out.push(mem.map(m => `- ${m.title ? `${m.title}: ` : ''}${m.summary}`).join('\n') + '\n');
    }

    const fmtImgs = m => {
      const list = (m?.images || []).filter(u => u && !/^https:\/\/crack-painter\.local\//i.test(u));
      return list.length ? `\n${list.join('\n')}` : '';
    };

    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      const blocks = [];
      if (t.user) {
        const uTxt = cleanMsgText(t.user.content, cleanHidden)
          .replace(/!\[[^\]]*\]\(https:\/\/crack-painter\.local\/[^)]+\)/g, '')
          .trim();
        if (uTxt || t.user.images?.length) blocks.push(`[USER]\n${uTxt}${fmtImgs(t.user)}`);
      }
      for (const r of (t.replies || [])) {
        const rTxt = cleanMsgText(r.content, cleanHidden)
          .replace(/!\[([^\]]*)\]\(https:\/\/crack-painter\.local\/[^)]+\)/g, (_, alt) => alt ? `[크랙 페인터 삽화: ${alt}]` : '[크랙 페인터 삽화]')
          .trim();
        if (rTxt || r.images?.length) blocks.push(`[CHARACTER]\n${rTxt}${fmtImgs(r)}`);
      }
      if (!blocks.length) continue;
      const headNo = t.prologue ? '프롤로그' : (t.no ?? (i + 1));
      out.push(`\n===== TURN ${headNo} =====\n${blocks.join('\n\n')}\n`);
    }
    return out.join('');
  }

  function buildMdLog(payload, { cleanHidden = true, includeMeta = true } = {}) {
    const meta = payload.meta || {};
    const turns = payload.turns || [];
    const stats = computePayloadStats(payload, cleanHidden);
    const out = [`# ${payload.title || '크랙 대화'}\n\n`];
    if (includeMeta && meta.chatTitle && meta.chatTitle !== payload.title) {
      out.push(`- 대화: ${meta.chatTitle}\n`);
    }
    out.push(`- 범위: ${payloadTurnRange(turns)}\n`);
    out.push(`- 저장: ${fmtDateTime(meta.savedAt ? new Date(meta.savedAt) : new Date())}\n`);
    if (meta.chatId) out.push(`- 채팅방 ID: \`${meta.chatId}\`\n`);
    out.push(`\n> 총 ${stats.realTurns.toLocaleString('ko-KR')}턴 · ${stats.totalChars.toLocaleString('ko-KR')}자 (내 입력 ${stats.userChars.toLocaleString('ko-KR')}자 / AI ${stats.aiChars.toLocaleString('ko-KR')}자)\n\n`);

    if (includeMeta && meta.userNote) {
      const quoted = String(meta.userNote).trim().split('\n').map(l => `> ${l}`).join('\n');
      out.push(`## 유저노트\n\n${quoted}\n\n`);
    }
    const mem = includeMeta && Array.isArray(payload.memories) ? payload.memories : [];
    if (mem.length) {
      out.push(`## 장기기억 (${mem.length.toLocaleString('ko-KR')}개)\n\n`);
      out.push(mem.map(m => `- ${m.title ? `**${m.title}** — ` : ''}${m.summary}`).join('\n') + '\n\n');
    }
    out.push('---\n\n');

    const safeMd = s => {
      const end = s.lastIndexOf('-->');
      return s.replace(/<!--/g, (o, idx) => idx > end ? '&lt;!--' : o);
    };
    const fmtImgs = m => {
      const list = (m?.images || []).filter(u => u && !/^https:\/\/crack-painter\.local\//i.test(u));
      return list.length ? `\n\n${list.map((u, idx) => `[이미지 ${idx + 1}](${u})`).join(' · ')}` : '';
    };

    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      const heading = t.prologue ? '프롤로그' : `${t.no ?? (i + 1)}턴`;
      const parts = [];
      if (t.user) {
        const uTxt = safeMd(cleanMsgText(t.user.content, cleanHidden));
        if (uTxt || t.user.images?.length) parts.push(`**나**\n\n${uTxt}${fmtImgs(t.user)}\n\n`);
      }
      for (const r of (t.replies || [])) {
        let rTxt = cleanMsgText(r.content, cleanHidden);
        rTxt = rTxt.replace(/!\[([^\]]*)\]\((https:\/\/crack-painter\.local\/[^)]+)\)/g, (_, alt) =>
          alt ? `*[크랙 페인터 삽화: ${alt}]*` : `*[크랙 페인터 삽화]*`
        );
        rTxt = safeMd(rTxt);
        const who = t.prologue ? '프롤로그' : 'AI';
        if (rTxt || r.images?.length) parts.push(`**${who}**\n\n${rTxt}${fmtImgs(r)}\n\n`);
      }
      if (!parts.length) continue;
      out.push(`## ${heading}\n\n${parts.join('')}`);
    }
    return out.join('');
  }

  function buildHtmlLog(payload, { cleanHidden = true, includeMeta = true } = {}) {
    const meta = payload.meta || {};
    const turns = payload.turns || [];
    const offline = payload.offlineImages || {};
    const stats = computePayloadStats(payload, cleanHidden);
    const resolveUrl = u => offline[u] || u;

    const inlineFmt = safe => safe
      .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');

    const imgMdRe = /\[!\[([^\]]*)\]\(\s*((?:https?:\/\/|data:image\/)[^\s)]+)(?:\s+"[^"]*")?\s*\)\]\([^)\n]*\)|!\[([^\]]*)\]\(\s*((?:https?:\/\/|data:image\/)[^\s)]+)(?:\s+"[^"]*")?\s*\)/g;

    const renderBody = raw => {
      const cleaned = cleanMsgText(raw, cleanHidden);
      const parked = [];
      const park = (url, alt) => {
        const src = esc(resolveUrl(url));
        const cap = alt ? `<span class="cap">${esc(alt)}</span>` : '';
        return `\u0000IMG${parked.push(`<figure class="pic"><img src="${src}" loading="lazy" decoding="async" alt="${esc(alt || '')}">${cap}</figure>`) - 1}\u0000`;
      };
      const withTokens = cleaned.replace(imgMdRe, (_, a1, u1, a2, u2) => park(u1 || u2, a1 || a2 || ''));
      return inlineFmt(esc(withTokens)).replace(/\u0000IMG(\d+)\u0000/g, (_, idx) => parked[Number(idx)] || '');
    };

    const renderMsg = (m, who, isUser) => {
      const extraImgs = (m.images || []).filter(Boolean);
      const picsHtml = extraImgs.length
        ? `<div class="pics">${extraImgs.map(u => `<figure class="pic"><img src="${esc(resolveUrl(u))}" loading="lazy" decoding="async" alt=""></figure>`).join('')}</div>`
        : '';
      const timeStr = m.createdAt ? fmtDateTime(new Date(m.createdAt)) : '';
      return `<div class="m ${isUser ? 'u' : 'a'}"><div class="who"><span>${esc(who)}</span>${timeStr ? `<time>${esc(timeStr)}</time>` : ''}</div><div class="tx">${renderBody(m.content)}</div>${picsHtml}</div>`;
    };

    const mem = includeMeta && Array.isArray(payload.memories) ? payload.memories : [];
    const infoHtml = `
      <table class="meta">
        ${includeMeta && meta.chatTitle && meta.chatTitle !== payload.title ? `<tr><th>대화</th><td>${esc(meta.chatTitle)}</td></tr>` : ''}
        <tr><th>범위</th><td>${esc(payloadTurnRange(turns))}</td></tr>
        <tr><th>저장</th><td>${esc(fmtDateTime(meta.savedAt ? new Date(meta.savedAt) : new Date()))}</td></tr>
        ${meta.chatId ? `<tr><th>채팅방 ID</th><td><code>${esc(meta.chatId)}</code></td></tr>` : ''}
      </table>
      <div class="stats">
        <span>총 <b>${stats.realTurns.toLocaleString('ko-KR')}</b>턴</span>
        <span>전체 <b>${stats.totalChars.toLocaleString('ko-KR')}</b>자</span>
        <span>내 입력 <b>${stats.userChars.toLocaleString('ko-KR')}</b>자</span>
        <span>AI <b>${stats.aiChars.toLocaleString('ko-KR')}</b>자</span>
        ${meta.painterImages ? `<span>AI 삽화 <b>${meta.painterImages}</b>장</span>` : ''}
      </div>
      ${includeMeta && meta.userNote ? `<details class="box"><summary>유저노트</summary><div class="tx">${renderBody(meta.userNote)}</div></details>` : ''}
      ${mem.length ? `<details class="box"><summary>장기기억 ${mem.length.toLocaleString('ko-KR')}개</summary><ol class="mem">${mem.map(m => `<li>${m.title ? `<b>${esc(m.title)}</b> ` : ''}${esc(m.summary)}</li>`).join('')}</ol></details>` : ''}
    `;

    const sections = [];
    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      const id = t.prologue ? 'p' : `t${t.no ?? (i + 1)}`;
      const label = t.prologue ? '프롤로그' : `${t.no ?? (i + 1)}턴`;
      const msgs = [];
      if (t.user) msgs.push(renderMsg(t.user, '나', true));
      for (const r of (t.replies || [])) msgs.push(renderMsg(r, t.prologue ? '프롤로그' : 'AI', false));
      if (!msgs.length) continue;
      sections.push(`<section class="t" id="${id}"><h2>${esc(label)}</h2>${msgs.join('')}</section>`);
    }

    return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(payload.title || '크랙 대화')} · ${esc(payloadTurnRange(turns))}</title>
<style>
:root{--bg:#fbf8f1;--card:#ffffff;--ink:#24201c;--sub:#6e655b;--mute:#948a7e;--line:rgba(60,45,28,.13);--u:#f2ede2;--acc:#007aff}
@media(prefers-color-scheme:dark){:root{--bg:#18181b;--card:#232327;--ink:#ecebe8;--sub:#a2a2a8;--mute:#7c7c84;--line:rgba(255,255,255,.11);--u:#2c2c31;--acc:#0a84ff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.78 -apple-system,BlinkMacSystemFont,"Pretendard Variable","Apple SD Gothic Neo",sans-serif}
.wrap{max-width:820px;margin:0 auto;padding:28px 18px 84px}
header{padding-bottom:18px;border-bottom:1px solid var(--line)}
.k{font-size:12px;font-weight:600;color:var(--acc)}
h1{font-size:23px;font-weight:700;margin:6px 0 12px;line-height:1.35}
.meta{border-collapse:collapse;font-size:13px}.meta th{text-align:left;color:var(--sub);font-weight:550;padding:2px 14px 2px 0;white-space:nowrap}.meta td{padding:2px 0}
.stats{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:13px;color:var(--sub);margin-top:10px}.stats b{color:var(--ink)}
.box{border:1px solid var(--line);background:var(--card);border-radius:11px;padding:10px 14px;margin-top:11px}.box summary{cursor:pointer;font-weight:600;font-size:13.5px}
.mem{margin:8px 0 0;padding-left:20px;font-size:13.5px;line-height:1.65}.mem li{margin:4px 0}
.bar{position:sticky;top:0;z-index:10;display:flex;gap:8px;padding:11px 0;background:var(--bg);border-bottom:1px solid var(--line)}
.bar input{flex:1;min-width:0;height:38px;font:inherit;font-size:13.5px;padding:0 12px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:inherit}
.bar #go{flex:0 0 128px}.bar span{font-size:12px;color:var(--sub);align-self:center;white-space:nowrap}
.t{padding:16px 0;border-bottom:1px solid var(--line);scroll-margin-top:64px}
.t h2{font-size:12px;font-weight:650;color:var(--mute);margin:0 0 8px}
.m{border-radius:12px;padding:12px 16px;margin:8px 0;background:var(--card);border:1px solid var(--line)}
.m.u{background:var(--u)}
.who{font-size:12px;font-weight:650;color:var(--sub);display:flex;gap:8px;margin-bottom:5px}.who time{margin-left:auto;font-weight:400;color:var(--mute)}
.tx{white-space:pre-wrap;word-break:keep-all;overflow-wrap:anywhere}.tx em{color:var(--sub)}
.pic{margin:10px 0;text-align:center}.pic img{max-width:100%;max-height:480px;height:auto;border-radius:10px}.pic .cap{display:block;font-size:12px;color:var(--sub);margin-top:4px}
.pics{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.hide{display:none!important}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="k">CRACK LIBRARY · 전체 대화 로그</div>
    <h1>${esc(payload.title || '크랙 대화')}</h1>
    ${infoHtml}
  </header>
  <div class="bar">
    <input id="q" type="search" placeholder="대사 · 내용 검색…">
    <input id="go" type="number" min="0" placeholder="턴 번호 이동">
    <span id="n"></span>
  </div>
  <main>${sections.join('\n')}</main>
</div>
<script>
(function(){
  var q=document.getElementById('q'),go=document.getElementById('go'),n=document.getElementById('n');
  var ts=[].slice.call(document.querySelectorAll('.t')),tm=0;
  function run(){
    var v=q.value.trim().toLowerCase(),c=0;
    ts.forEach(function(t){
      var hit=!v||t.textContent.toLowerCase().indexOf(v)>=0;
      t.classList.toggle('hide',!hit);
      if(hit)c++;
    });
    n.textContent=v?(c+'개 턴'):'';
  }
  q.addEventListener('input',function(){clearTimeout(tm);tm=setTimeout(run,150);});
  go.addEventListener('keydown',function(e){
    if(e.key!=='Enter')return;
    var el=go.value==='0'?document.getElementById('p'):document.getElementById('t'+go.value);
    if(el){q.value='';run();el.scrollIntoView({behavior:'smooth'});}
  });
})();
</script>
</body>
</html>`;
  }

  // 순수 JS UTF-8 ZIP 생성기 (대용량 Blob 청크 CRC 지원)
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crcStep(c, u8) {
    for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return c;
  }

  async function crc32Any(data) {
    let c = 0xFFFFFFFF;
    if (data instanceof Blob) {
      const step = 4 * 1024 * 1024;
      for (let off = 0; off < data.size; off += step) {
        const buf = await data.slice(off, off + step).arrayBuffer();
        c = crcStep(c, new Uint8Array(buf));
      }
    } else {
      c = crcStep(c, data);
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  async function makeZipBlob(entries) {
    const enc = new TextEncoder();
    const parts = [], central = [];
    let offset = 0, centralSize = 0;
    const d = new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();

    for (const e of entries) {
      const name = enc.encode(e.name);
      const data = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
      const size = data instanceof Blob ? data.size : data.length;
      const crc = await crc32Any(data);

      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(6, 0x0800, true);
      h.setUint16(8, 0, true);
      h.setUint16(10, time, true);
      h.setUint16(12, date, true);
      h.setUint32(14, crc, true);
      h.setUint32(18, size, true);
      h.setUint32(22, size, true);
      h.setUint16(26, name.length, true);
      parts.push(h.buffer, name, data);

      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true);
      c.setUint16(10, 0, true);
      c.setUint16(12, time, true);
      c.setUint16(14, date, true);
      c.setUint32(16, crc, true);
      c.setUint32(20, size, true);
      c.setUint32(24, size, true);
      c.setUint16(28, name.length, true);
      c.setUint32(42, offset, true);
      central.push(c.buffer, name);

      centralSize += 46 + name.length;
      offset += 30 + name.length + size;
    }

    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 90000);
  }

  function uniqueZipPath(usedPaths, folder, stem, ext) {
    const prefix = folder ? `${folder}/` : '';
    let candidate = `${prefix}${stem}.${ext}`;
    let seq = 2;
    while (usedPaths.has(candidate.toLowerCase())) {
      candidate = `${prefix}${stem}_${seq++}.${ext}`;
    }
    usedPaths.add(candidate.toLowerCase());
    return candidate;
  }

  function buildPayloadFilesByFormat(payload, format, logOpts) {
    const out = [];
    if (format === 'txt' || format === 'all') {
      out.push({ ext: 'txt', folder: format === 'all' ? 'txt' : '', mime: 'text/plain;charset=utf-8', content: buildTxtLog(payload, logOpts) });
    }
    if (format === 'md' || format === 'all') {
      out.push({ ext: 'md', folder: format === 'all' ? 'md' : '', mime: 'text/markdown;charset=utf-8', content: buildMdLog(payload, logOpts) });
    }
    if (format === 'html' || format === 'all') {
      out.push({ ext: 'html', folder: format === 'all' ? 'html' : '', mime: 'text/html;charset=utf-8', content: buildHtmlLog(payload, logOpts) });
    }
    if (format === 'json' || format === 'all') {
      out.push({ ext: 'json', folder: format === 'all' ? 'json' : '', mime: 'application/json;charset=utf-8', content: JSON.stringify(payload, null, 2) });
    }
    return out;
  }

  async function collectRoomBookPayload(roomSpec, opts, hooks, signal, sharedPainterDb = undefined) {
    const [detailChat, messages, memories] = await Promise.all([
      api(`/v3/chats/${roomSpec.chatId}`, signal).catch(() => null),
      fetchAllMessages(roomSpec.chatId, hooks?.onMessages, signal),
      opts.includeMeta !== false ? fetchSummaries(roomSpec.chatId, signal) : Promise.resolve([]),
    ]);
    const mergedChat = mergeChatObjects(roomSpec.rawChat, detailChat);
    const chain = extractActiveChain(messages);
    const painterData = opts.includePainter !== false
      ? await collectCrackPainterMap(roomSpec.chatId, messages, chain, hooks?.onPainter, sharedPainterDb)
          .catch(() => ({ contentOverrides: new Map(), offlineImages: {}, count: 0 }))
      : { contentOverrides: new Map(), offlineImages: {}, count: 0 };

    return buildBookPayload(
      { storyId: roomSpec.storyId || mergedChat?.story?._id || '', chatId: roomSpec.chatId },
      mergedChat,
      chain,
      memories,
      painterData,
      roomSpec.title || ''
    );
  }

  // ---------- 서재 창 열기 & postMessage 브릿지 핸드셰이크 ----------
  function parseLibraryOrigin() {
    const targetUrl = getLibraryUrl();
    const parsedUrl = new URL(targetUrl);
    if (!/^https?:$/i.test(parsedUrl.protocol)) throw new Error('지원하지 않는 서재 주소 형식이에요.');
    return { targetUrl, targetOrigin: parsedUrl.origin };
  }

  async function waitForLibraryWindowReady(win, targetOrigin, signal) {
    let ready = false;
    const onMsg = ev => {
      if (ev.origin === targetOrigin && ev.source === win && ev.data?.type === 'CRACK_LIBRARY_READY') {
        ready = true;
      }
    };
    window.addEventListener('message', onMsg);
    try {
      for (let i = 0; i < 48 && !ready && !win.closed; i++) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        try { win.postMessage({ type: 'CRACK_LIBRARY_PING' }, targetOrigin); } catch {}
        await wait(250, signal);
      }
      if (win.closed) throw new Error('서재 탭이 닫혔어요.');
      if (!ready) throw new Error('서재 창과의 출처 확인(origin)에 실패했어요. 파일 받기로 저장해 주세요!');
    } finally {
      window.removeEventListener('message', onMsg);
    }
  }

  async function pushSingleBookToWindow(win, targetOrigin, payload, extra = {}, signal) {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let confirmed = false;
    const onMsg = ev => {
      if (ev.origin !== targetOrigin || ev.source !== win) return;
      if (ev.data?.type === 'CRACK_LIBRARY_IMPORT_OK') {
        if (!ev.data.requestId || ev.data.requestId === requestId) confirmed = true;
      }
    };
    window.addEventListener('message', onMsg);
    try {
      win.postMessage({ type: 'CRACK_LIBRARY_PUSH_BOOK', payload, requestId, ...extra }, targetOrigin);
      for (let i = 0; i < 24 && !confirmed && !win.closed; i++) {
        await wait(250, signal);
      }
      return confirmed;
    } finally {
      window.removeEventListener('message', onMsg);
    }
  }

  // ---------- macOS 미니 진행/전송 창 (현재 채팅방 + 모든 채팅방 전체 내보내기) ----------
  let openHost = null;
  function openBridgeModal(initialMode = 'auto') {
    const currentRoute = routeChat();
    const startTab = initialMode === 'all' ? 'all' : (currentRoute ? 'current' : 'all');

    if (openHost) { openHost.remove(); openHost = null; }

    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        * { box-sizing: border-box; }
        [hidden] { display: none !important; }
        .bg { position: fixed; inset: 0; z-index: 2147483640; background: rgba(0,0,0,.32); backdrop-filter: blur(3px); display: flex; align-items: flex-start; justify-content: center; padding: 48px 14px 24px; overflow-y: auto; font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Pretendard Variable", "Apple SD Gothic Neo", sans-serif; }
        .win { width: 470px; max-width: 100%; background: #f5f5f7; color: rgba(0,0,0,.88); border-radius: 13px; box-shadow: 0 24px 72px rgba(0,0,0,.34), 0 0 0 .5px rgba(0,0,0,.18); overflow: hidden; }
        .hd { display: flex; align-items: center; justify-content: space-between; padding: 11px 14px; background: rgba(245,245,247,.92); border-bottom: .5px solid rgba(0,0,0,.1); }
        .lights { display: flex; gap: 7px; align-items: center; width: 48px; }
        .dot { width: 12px; height: 12px; border-radius: 50%; border: 0; padding: 0; cursor: pointer; }
        .dot.r { background: #ff5f57; } .dot.y { background: #febc2e; cursor: default; } .dot.g { background: #28c840; cursor: default; }
        .bd { padding: 14px 16px 16px; display: flex; flex-direction: column; gap: 11px; }
        .seg { display: flex; background: rgba(0,0,0,.07); border-radius: 8px; padding: 2px; gap: 2px; }
        .seg button { flex: 1; appearance: none; border: 0; background: transparent; color: inherit; font: inherit; font-size: 12.5px; font-weight: 550; padding: 5px 8px; border-radius: 6px; cursor: pointer; white-space: nowrap; }
        .seg button.on { background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.14); font-weight: 650; }
        .seg button:disabled { opacity: .42; cursor: default; }
        .box { background: #fff; border: .5px solid rgba(0,0,0,.1); border-radius: 10px; padding: 11px 13px; }
        .sub { font-size: 12px; color: rgba(0,0,0,.58); }
        .row { display: flex; gap: 8px; justify-content: flex-end; align-items: center; flex-wrap: wrap; }
        .row-between { display: flex; gap: 8px; justify-content: space-between; align-items: center; flex-wrap: wrap; }
        .btn { appearance: none; border: .5px solid rgba(0,0,0,.15); background: #fff; color: #111; border-radius: 7px; padding: 6px 12px; font: inherit; font-size: 12.5px; font-weight: 550; cursor: pointer; white-space: nowrap; }
        .btn.sm { padding: 3px 9px; font-size: 11.5px; border-radius: 6px; }
        .btn.pri { background: #007aff !important; color: #fff !important; border-color: transparent !important; }
        .btn.warn { background: #ff9500 !important; color: #fff !important; border-color: transparent !important; }
        .btn:disabled { opacity: .45; cursor: default; }
        .inp { width: 100%; border: .5px solid rgba(0,0,0,.15); background: #fff; color: inherit; border-radius: 7px; padding: 5px 10px; font: inherit; font-size: 12.5px; outline: none; }
        .inp:focus { border-color: #007aff; box-shadow: 0 0 0 2.5px rgba(0,122,255,.18); }
        .room-list { max-height: 196px; overflow-y: auto; border: .5px solid rgba(0,0,0,.1); border-radius: 8px; background: #fff; margin-top: 7px; }
        .room-item { display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-bottom: .5px solid rgba(0,0,0,.06); cursor: pointer; font-size: 12.5px; }
        .room-item:last-child { border-bottom: 0; }
        .room-item:hover { background: rgba(0,122,255,.05); }
        .room-meta { flex: 1; min-width: 0; }
        .room-ttl { font-weight: 580; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .room-sub { font-size: 11px; color: rgba(0,0,0,.5); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .room-dt { font-size: 11px; color: rgba(0,0,0,.44); white-space: nowrap; font-variant-numeric: tabular-nums; }
        .opts { display: flex; gap: 12px; flex-wrap: wrap; font-size: 12px; margin-top: 6px; }
        .opts label { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; user-select: none; }
        .prog-wrap { height: 6px; border-radius: 999px; background: rgba(0,0,0,.09); overflow: hidden; margin-top: 8px; }
        .prog-bar { height: 100%; width: 0%; background: #007aff; transition: width .18s ease; }
        @media (prefers-color-scheme: dark) {
          .win { background: #242427; color: rgba(255,255,255,.92); box-shadow: 0 24px 72px rgba(0,0,0,.68), 0 0 0 .5px rgba(255,255,255,.15); }
          .hd { border-color: rgba(255,255,255,.1); background: rgba(36,36,40,.9); }
          .seg { background: rgba(255,255,255,.09); }
          .seg button.on { background: #48484d; color: #fff; }
          .box, .room-list, .inp { background: #2f2f34; border-color: rgba(255,255,255,.11); color: rgba(255,255,255,.92); }
          .room-item { border-color: rgba(255,255,255,.07); }
          .room-item:hover { background: rgba(10,132,255,.14); }
          .room-sub { color: rgba(255,255,255,.54); }
          .room-dt { color: rgba(255,255,255,.42); }
          .btn { background: #3a3a40; color: #fff; border-color: rgba(255,255,255,.13); }
          .sub { color: rgba(255,255,255,.6); }
          .prog-wrap { background: rgba(255,255,255,.12); }
        }
      </style>
      <div class="bg" id="bg">
        <div class="win" onclick="event.stopPropagation()">
          <div class="hd">
            <div class="lights"><button class="dot r" id="closeDot" title="닫기"></button><span class="dot y"></span><span class="dot g"></span></div>
            <strong style="font-size:13px">크랙 라이브러리 · 로그 내보내기</strong>
            <span style="width:48px"></span>
          </div>
          <div class="bd">
            <div class="seg" id="modeTabs">
              <button type="button" data-tab="current" ${!currentRoute ? 'disabled title="채팅방을 열면 현재 방만 따로 내보낼 수 있어요"' : ''}>현재 채팅방</button>
              <button type="button" data-tab="all">모든 채팅방 전체</button>
            </div>

            <!-- 탭 1: 현재 채팅방 -->
            <div id="paneCurrent">
              <div class="box">
                <div style="font-weight:620;margin-bottom:4px">이 채팅방의 1턴~최신 턴 전체 로그를 가져올까요?</div>
                <div class="sub" id="curStatusTxt">2,000턴+ 장편 대화는 물론 크랙 페인터(AI 삽화)와 장기기억까지 빠짐없이 담아 와요. 이미 서재에 있는 방이면 표지·형광펜은 유지한 채 새 턴만 합쳐 드려요.</div>
                <div style="margin-top:10px">
                  <div class="sub" style="margin-bottom:4px;font-weight:550">파일 다운로드 형식</div>
                  <div class="seg" id="curFmtSeg">
                    <button type="button" data-fmt="json" class="on">JSON (서재 호환)</button>
                    <button type="button" data-fmt="txt">TXT</button>
                    <button type="button" data-fmt="md">MD</button>
                    <button type="button" data-fmt="html">HTML</button>
                  </div>
                </div>
              </div>
              <div class="row" style="margin-top:10px">
                <button class="btn" id="btnCurDownload">전체 파일 받기</button>
                <button class="btn pri" id="btnCurSend">서재 열어서 바로 읽기</button>
              </div>
            </div>

            <!-- 탭 2: 모든 채팅방 전체 내보내기 -->
            <div id="paneAll" hidden>
              <div class="box">
                <div class="row-between">
                  <strong style="font-size:12.5px" id="allCountLabel">내 채팅방 목록 불러오는 중…</strong>
                  <div style="display:flex;gap:5px">
                    <button type="button" class="btn sm" id="btnSelectAll">전체 선택</button>
                    <button type="button" class="btn sm" id="btnSelectNone">전체 해제</button>
                    <button type="button" class="btn sm" id="btnReloadRooms" title="채팅방 목록 새로고침">↻</button>
                  </div>
                </div>
                <div style="margin-top:7px">
                  <input type="search" class="inp" id="roomSearchInp" placeholder="작품명 · 채팅방 제목으로 필터…">
                </div>
                <div class="room-list" id="roomListBox">
                  <div style="padding:18px 12px;text-align:center" class="sub">채팅방 목록을 조회하고 있어요…</div>
                </div>
              </div>

              <div class="box">
                <div class="sub" style="margin-bottom:5px;font-weight:600">전체 로그 내보내기 형식 (.zip 일괄 압축)</div>
                <div class="seg" id="allFmtSeg">
                  <button type="button" data-fmt="txt" class="on">TXT</button>
                  <button type="button" data-fmt="md">MD</button>
                  <button type="button" data-fmt="html">HTML</button>
                  <button type="button" data-fmt="json">JSON</button>
                  <button type="button" data-fmt="all">통합팩(전부)</button>
                </div>
                <div class="opts">
                  <label><input type="checkbox" id="chkAllMeta" checked> 유저노트 · 장기기억 · AI 삽화 포함</label>
                  <label><input type="checkbox" id="chkAllClean" checked> 숨김 프롬프트 · 주석 정리</label>
                </div>
                <div class="sub" id="allStatusTxt" style="margin-top:8px">선택한 모든 채팅방을 1턴부터 끝까지 순차 수집해 ZIP 파일 하나로 묶어 주거나 웹 서재에 한 번에 꽂아 드려요.</div>
                <div class="prog-wrap" id="allProgWrap" hidden><div class="prog-bar" id="allProgBar"></div></div>
              </div>

              <div class="row">
                <button class="btn warn" id="btnStopSavePartial" hidden>중단 · 받은 방만 저장</button>
                <button class="btn" id="btnCancelBatch" hidden>취소</button>
                <button class="btn" id="btnAllZip">전체 로그 ZIP 받기</button>
                <button class="btn pri" id="btnAllSend">서재로 한 번에 보내기</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(host);
    openHost = host;

    const $ = id => root.getElementById(id);
    let activeTab = startTab;
    let curFmt = 'json';
    let allFmt = 'txt';
    let ctrl = null;
    let isBatchRunning = false;
    let savePartialRequested = false;

    let allRooms = [];
    let selectedIds = new Set();
    let roomsLoaded = false;
    let roomsLoading = false;
    let roomFilter = '';

    const close = () => {
      if (isBatchRunning && !confirm('채팅방 로그 수집이 진행 중이에요. 창을 닫고 중단할까요?')) return;
      ctrl?.abort();
      host.remove();
      openHost = null;
    };
    $('bg').onclick = () => { if (!isBatchRunning) close(); };
    $('closeDot').onclick = close;

    function syncTabUi() {
      root.querySelectorAll('#modeTabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === activeTab));
      $('paneCurrent').hidden = activeTab !== 'current';
      $('paneAll').hidden = activeTab !== 'all';
      if (activeTab === 'all' && !roomsLoaded && !roomsLoading) {
        loadAllRooms();
      }
    }

    $('modeTabs').onclick = e => {
      if (isBatchRunning) return;
      const btn = e.target.closest('button[data-tab]');
      if (!btn || btn.disabled) return;
      activeTab = btn.dataset.tab;
      syncTabUi();
    };

    $('curFmtSeg').onclick = e => {
      const btn = e.target.closest('button[data-fmt]');
      if (!btn) return;
      curFmt = btn.dataset.fmt;
      root.querySelectorAll('#curFmtSeg button').forEach(b => b.classList.toggle('on', b.dataset.fmt === curFmt));
    };

    $('allFmtSeg').onclick = e => {
      if (isBatchRunning) return;
      const btn = e.target.closest('button[data-fmt]');
      if (!btn) return;
      allFmt = btn.dataset.fmt;
      root.querySelectorAll('#allFmtSeg button').forEach(b => b.classList.toggle('on', b.dataset.fmt === allFmt));
    };

    // ---------- 탭 1: 현재 채팅방 동작 ----------
    let cachedCurPayload = null;
    async function collectCurrentPayload() {
      if (!currentRoute) throw new Error('먼저 내보낼 크랙 채팅방을 열어 주세요.');
      if (cachedCurPayload) return cachedCurPayload;
      ctrl = new AbortController();
      $('btnCurSend').disabled = true;
      $('btnCurDownload').disabled = true;
      $('curStatusTxt').textContent = '1턴부터 최신 턴까지 채팅 내역을 모두 불러오는 중이에요…';
      const payload = await collectRoomBookPayload(
        { storyId: currentRoute.storyId, chatId: currentRoute.chatId, title: document.title.replace(/\s*\|\s*크랙\s*$/, '').trim() },
        { includeMeta: true, includePainter: true },
        {
          onMessages: (cnt, pages) => { $('curStatusTxt').textContent = `메시지 ${cnt.toLocaleString('ko-KR')}개 읽는 중… (${pages}페이지)`; },
          onPainter: (cur, tot) => { $('curStatusTxt').textContent = `크랙 페인터 AI 삽화 구워 담는 중… (${cur} / ${tot}장)`; },
        },
        ctrl.signal
      );
      const realTurns = payload.turns.filter(t => !t.prologue).length;
      const pCnt = payload.meta?.painterImages || 0;
      $('curStatusTxt').textContent = `총 ${realTurns.toLocaleString('ko-KR')}턴${pCnt ? ` · AI 삽화 ${pCnt}장` : ''} 준비 완료!`;
      cachedCurPayload = payload;
      return payload;
    }

    $('btnCurSend').onclick = async () => {
      let targetUrl, targetOrigin;
      try {
        ({ targetUrl, targetOrigin } = parseLibraryOrigin());
      } catch (err) {
        $('curStatusTxt').textContent = err.message;
        return;
      }
      const win = window.open(targetUrl, 'crack_library_window');
      if (!win) {
        $('curStatusTxt').textContent = '브라우저 팝업이 차단되었어요. 팝업 허용 후 다시 누르거나 [전체 파일 받기]를 써 주세요!';
        return;
      }
      try {
        const payload = await collectCurrentPayload();
        $('curStatusTxt').textContent = '서재 화면으로 책을 넘기는 중…';
        await waitForLibraryWindowReady(win, targetOrigin, ctrl?.signal);
        const ok = await pushSingleBookToWindow(win, targetOrigin, payload, {}, ctrl?.signal);
        if (!ok) {
          $('curStatusTxt').textContent = '서재 창 응답을 확인하지 못했어요. 서재에 책이 보이지 않으면 [전체 파일 받기]로 바로 저장해 주세요!';
          $('btnCurSend').disabled = false;
          $('btnCurDownload').disabled = false;
          return;
        }
        host.remove();
        openHost = null;
      } catch (err) {
        if (err.name !== 'AbortError') {
          $('curStatusTxt').textContent = '오류: ' + err.message;
          $('btnCurSend').disabled = false;
          $('btnCurDownload').disabled = false;
        }
      }
    };

    $('btnCurDownload').onclick = async () => {
      try {
        const payload = await collectCurrentPayload();
        const turnCnt = payload.turns.filter(t => !t.prologue).length;
        const files = buildPayloadFilesByFormat(payload, curFmt, { cleanHidden: true, includeMeta: true });
        const f = files[0];
        const blob = new Blob([f.content], { type: f.mime });
        triggerDownload(blob, `${fileSafeName(payload.title)}_전체${turnCnt}턴.${f.ext}`);
        $('btnCurSend').disabled = false;
        $('btnCurDownload').disabled = false;
      } catch (err) {
        if (err.name !== 'AbortError') {
          $('curStatusTxt').textContent = '오류: ' + err.message;
          $('btnCurSend').disabled = false;
          $('btnCurDownload').disabled = false;
        }
      }
    };

    // ---------- 탭 2: 모든 채팅방 전체 내보내기 동작 ----------
    function getFilteredRooms() {
      const q = roomFilter.trim().toLowerCase();
      if (!q) return allRooms;
      return allRooms.filter(r =>
        r.title.toLowerCase().includes(q) ||
        r.subTitle.toLowerCase().includes(q) ||
        r.chatId.toLowerCase().includes(q)
      );
    }

    function updateRoomCountHeader() {
      if (!roomsLoaded) return;
      $('allCountLabel').textContent = `선택 ${selectedIds.size.toLocaleString('ko-KR')} / 전체 ${allRooms.length.toLocaleString('ko-KR')}개 채팅방`;
      const disableActions = isBatchRunning || selectedIds.size === 0;
      $('btnAllZip').disabled = disableActions;
      $('btnAllSend').disabled = disableActions;
    }

    function paintRoomList() {
      const box = $('roomListBox');
      if (!roomsLoaded) return;
      if (!allRooms.length) {
        box.innerHTML = `<div style="padding:18px 12px;text-align:center" class="sub">조회된 채팅방이 없어요.</div>`;
        updateRoomCountHeader();
        return;
      }
      const list = getFilteredRooms();
      if (!list.length) {
        box.innerHTML = `<div style="padding:16px 12px;text-align:center" class="sub">검색어와 일치하는 채팅방이 없어요.</div>`;
        updateRoomCountHeader();
        return;
      }
      box.innerHTML = list.map(r => `
        <label class="room-item">
          <input type="checkbox" data-cid="${esc(r.chatId)}" ${selectedIds.has(r.chatId) ? 'checked' : ''} ${isBatchRunning ? 'disabled' : ''}>
          <div class="room-meta">
            <div class="room-ttl">${esc(r.title)}</div>
            ${r.subTitle ? `<div class="room-sub">${esc(r.subTitle)}</div>` : ''}
          </div>
          <span class="room-dt">${esc(fmtShortDate(r.updatedAt))}</span>
        </label>
      `).join('');
      updateRoomCountHeader();
    }

    $('roomListBox').addEventListener('change', e => {
      const cb = e.target.closest('input[data-cid]');
      if (!cb) return;
      if (cb.checked) selectedIds.add(cb.dataset.cid);
      else selectedIds.delete(cb.dataset.cid);
      updateRoomCountHeader();
    });

    $('roomSearchInp').oninput = e => {
      roomFilter = e.target.value || '';
      paintRoomList();
    };

    $('btnSelectAll').onclick = () => {
      if (isBatchRunning) return;
      for (const r of getFilteredRooms()) selectedIds.add(r.chatId);
      paintRoomList();
    };

    $('btnSelectNone').onclick = () => {
      if (isBatchRunning) return;
      for (const r of getFilteredRooms()) selectedIds.delete(r.chatId);
      paintRoomList();
    };

    $('btnReloadRooms').onclick = () => {
      if (!isBatchRunning && !roomsLoading) loadAllRooms();
    };

    async function loadAllRooms() {
      roomsLoading = true;
      roomsLoaded = false;
      $('btnAllZip').disabled = true;
      $('btnAllSend').disabled = true;
      $('allCountLabel').textContent = '내 채팅방 목록 불러오는 중…';
      $('roomListBox').innerHTML = `<div style="padding:18px 12px;text-align:center" class="sub">크랙 서버에서 전체 채팅방 목록을 가져오고 있어요…</div>`;
      const listCtrl = new AbortController();
      ctrl = listCtrl;
      try {
        allRooms = await fetchAllChatRooms((cnt, page) => {
          $('allCountLabel').textContent = `채팅방 목록 불러오는 중… (${cnt.toLocaleString('ko-KR')}개 · ${page}페이지)`;
        }, listCtrl.signal);
        selectedIds = new Set(allRooms.map(r => r.chatId));
        roomsLoaded = true;
        paintRoomList();
        $('allStatusTxt').textContent = allRooms.length
          ? `총 ${allRooms.length.toLocaleString('ko-KR')}개 채팅방을 찾았어요. 버튼을 누르면 1턴부터 최신 턴까지 빠짐없이 내보내요.`
          : '내보낼 채팅방이 없어요.';
      } catch (err) {
        if (err.name !== 'AbortError') {
          $('allCountLabel').textContent = '채팅방 목록 조회 실패';
          $('roomListBox').innerHTML = `<div style="padding:16px 12px;text-align:center;color:#d70015">${esc(err.message)}</div>`;
        }
      } finally {
        roomsLoading = false;
      }
    }

    function setBatchUiState(running) {
      isBatchRunning = running;
      $('btnAllZip').hidden = running;
      $('btnAllSend').hidden = running;
      $('btnStopSavePartial').hidden = !running;
      $('btnCancelBatch').hidden = !running;
      $('allProgWrap').hidden = !running;
      $('btnSelectAll').disabled = running;
      $('btnSelectNone').disabled = running;
      $('btnReloadRooms').disabled = running;
      $('chkAllMeta').disabled = running;
      $('chkAllClean').disabled = running;
      paintRoomList();
    }

    $('btnStopSavePartial').onclick = () => {
      if (!isBatchRunning) return;
      savePartialRequested = true;
      ctrl?.abort();
      $('allStatusTxt').textContent = '현재 진행 중인 방 이후 중단하고 지금까지 수집한 채팅방만 저장해요…';
    };

    $('btnCancelBatch').onclick = () => {
      if (!isBatchRunning) return;
      savePartialRequested = false;
      ctrl?.abort();
    };

    // 모드 A: 모든 선택 채팅방 로그를 ZIP 하나로 일괄 내보내기
    $('btnAllZip').onclick = async () => {
      const targets = allRooms.filter(r => selectedIds.has(r.chatId));
      if (!targets.length) return;

      const includeMeta = $('chkAllMeta').checked;
      const cleanHidden = $('chkAllClean').checked;
      const fmt = allFmt;

      savePartialRequested = false;
      setBatchUiState(true);
      $('allProgBar').style.width = '2%';

      const entries = [];
      const usedPaths = new Set();
      const summaryLines = [];
      const failedRooms = [];
      let exportedCount = 0;
      let totalTurnsAll = 0;
      let totalCharsAll = 0;

      const sharedPainterDb = includeMeta ? await openCrackPainterDbReadOnly().catch(() => null) : null;

      try {
        for (let idx = 0; idx < targets.length; idx++) {
          if (savePartialRequested) break;
          const room = targets[idx];
          ctrl = new AbortController();
          const pctBase = Math.round((idx / targets.length) * 100);
          $('allProgBar').style.width = `${Math.max(2, pctBase)}%`;
          $('allStatusTxt').textContent = `[${idx + 1} / ${targets.length}] 『${room.title}』 대화 불러오는 중…`;

          try {
            const payload = await collectRoomBookPayload(
              room,
              { includeMeta, includePainter: includeMeta },
              {
                onMessages: cnt => {
                  $('allStatusTxt').textContent = `[${idx + 1} / ${targets.length}] 『${room.title}』 메시지 ${cnt.toLocaleString('ko-KR')}개 읽는 중…`;
                },
                onPainter: (c, t) => {
                  $('allStatusTxt').textContent = `[${idx + 1} / ${targets.length}] 『${room.title}』 AI 삽화 ${c}/${t}장 병합 중…`;
                },
              },
              ctrl.signal,
              sharedPainterDb
            );

            if (!payload.turns.length) {
              failedRooms.push({ room, reason: '대화 메시지가 없는 빈 채팅방' });
              continue;
            }

            const stats = computePayloadStats(payload, cleanHidden);
            const subPart = (payload.meta?.chatTitle && payload.meta.chatTitle !== payload.title)
              ? `_${fileSafeName(payload.meta.chatTitle, 28)}`
              : '';
            const shortId = String(room.chatId).slice(-6);
            const stem = `${fileSafeName(payload.title, 42)}${subPart}_${stats.realTurns}턴_${shortId}`;

            const builtFiles = buildPayloadFilesByFormat(payload, fmt, { cleanHidden, includeMeta });
            for (const bf of builtFiles) {
              const zipPath = uniqueZipPath(usedPaths, bf.folder, stem, bf.ext);
              entries.push({ name: zipPath, data: new Blob([bf.content], { type: bf.mime }) });
            }

            exportedCount++;
            totalTurnsAll += stats.realTurns;
            totalCharsAll += stats.totalChars;
            summaryLines.push(
              `${String(exportedCount).padStart(3, '0')}. ${payload.title}${payload.meta?.chatTitle && payload.meta.chatTitle !== payload.title ? ` (${payload.meta.chatTitle})` : ''} — ${stats.realTurns.toLocaleString('ko-KR')}턴 · ${stats.totalChars.toLocaleString('ko-KR')}자 [ID: ${room.chatId}]`
            );
          } catch (err) {
            if (err.name === 'AbortError') {
              if (savePartialRequested) break;
              throw err;
            }
            failedRooms.push({ room, reason: err.message || '알 수 없는 오류' });
          }

          if (idx + 1 < targets.length && !savePartialRequested) {
            await wait(110, ctrl.signal).catch(e => {
              if (!savePartialRequested) throw e;
            });
          }
        }

        if (!entries.length) {
          $('allStatusTxt').textContent = failedRooms.length
            ? `내보낼 수 있는 대화가 없었어요. (${failedRooms[0].reason})`
            : '저장된 채팅방이 없어요.';
          return;
        }

        const report = [
          '\uFEFF크랙 라이브러리 — 전체 채팅방 로그 내보내기 요약',
          `저장 시각: ${fmtDateTime(new Date())}`,
          `내보낸 형식: ${fmt.toUpperCase()}`,
          `저장된 채팅방: ${exportedCount.toLocaleString('ko-KR')}개${savePartialRequested ? ' (사용자 중간 저장)' : ''}`,
          `합계 분량: 총 ${totalTurnsAll.toLocaleString('ko-KR')}턴 · ${totalCharsAll.toLocaleString('ko-KR')}자`,
          '',
          '=== 저장된 채팅방 목록 ===',
          ...summaryLines,
        ];
        if (failedRooms.length) {
          report.push('', `=== 건너뛴 채팅방 (${failedRooms.length}개) ===`);
          for (const f of failedRooms) {
            report.push(`- ${f.room.title} [ID: ${f.room.chatId}]: ${f.reason}`);
          }
        }
        entries.unshift({ name: '_전체목록_요약.txt', data: report.join('\n') + '\n' });

        $('allProgBar').style.width = '98%';
        $('allStatusTxt').textContent = `총 ${exportedCount.toLocaleString('ko-KR')}개 채팅방 로그를 ZIP 파일로 묶는 중…`;
        const zipBlob = await makeZipBlob(entries);
        const fmtTag = fmt === 'all' ? '통합팩' : fmt.toUpperCase();
        const zipName = `크랙_전체채팅로그_${fmtYmd(new Date())}_${exportedCount}개방_${fmtTag}.zip`;
        triggerDownload(zipBlob, zipName);

        $('allProgBar').style.width = '100%';
        $('allStatusTxt').textContent = `✓ 완료! 채팅방 ${exportedCount.toLocaleString('ko-KR')}개(총 ${totalTurnsAll.toLocaleString('ko-KR')}턴)${failedRooms.length ? ` · 건너뜀 ${failedRooms.length}개` : ''}를 ZIP으로 저장했어요.`;
      } catch (err) {
        $('allStatusTxt').textContent = err.name === 'AbortError'
          ? '전체 내보내기를 취소했어요.'
          : `오류: ${err.message}`;
      } finally {
        try { sharedPainterDb?.close(); } catch {}
        setBatchUiState(false);
        updateRoomCountHeader();
      }
    };

    // 모드 B: 모든 선택 채팅방을 크랙 라이브러리 웹 서재로 실시간 스트리밍 전송
    $('btnAllSend').onclick = async () => {
      const targets = allRooms.filter(r => selectedIds.has(r.chatId));
      if (!targets.length) return;

      let targetUrl, targetOrigin;
      try {
        ({ targetUrl, targetOrigin } = parseLibraryOrigin());
      } catch (err) {
        $('allStatusTxt').textContent = err.message;
        return;
      }

      const win = window.open(targetUrl, 'crack_library_window');
      if (!win) {
        $('allStatusTxt').textContent = '브라우저 팝업이 차단되었어요. 팝업 허용 후 다시 누르거나 [전체 로그 ZIP 받기]로 저장해 주세요!';
        return;
      }

      const includeMeta = $('chkAllMeta').checked;
      savePartialRequested = false;
      setBatchUiState(true);
      $('allProgBar').style.width = '2%';

      const sharedPainterDb = includeMeta ? await openCrackPainterDbReadOnly().catch(() => null) : null;
      let pushedCount = 0;
      let failedCount = 0;

      try {
        ctrl = new AbortController();
        $('allStatusTxt').textContent = '크랙 라이브러리 서재 창과 연결하는 중…';
        await waitForLibraryWindowReady(win, targetOrigin, ctrl.signal);

        for (let idx = 0; idx < targets.length; idx++) {
          if (savePartialRequested) break;
          if (win.closed) throw new Error('서재 탭이 중간에 닫혔어요.');
          const room = targets[idx];
          ctrl = new AbortController();
          $('allProgBar').style.width = `${Math.max(3, Math.round((idx / targets.length) * 100))}%`;
          $('allStatusTxt').textContent = `[${idx + 1} / ${targets.length}] 『${room.title}』 읽어서 서재에 꽂는 중…`;

          try {
            const payload = await collectRoomBookPayload(
              room,
              { includeMeta, includePainter: includeMeta },
              {
                onMessages: cnt => {
                  $('allStatusTxt').textContent = `[${idx + 1} / ${targets.length}] 『${room.title}』 메시지 ${cnt.toLocaleString('ko-KR')}개 읽는 중…`;
                },
              },
              ctrl.signal,
              sharedPainterDb
            );
            if (!payload.turns.length) continue;

            const ok = await pushSingleBookToWindow(
              win,
              targetOrigin,
              payload,
              { batch: { current: idx + 1, total: targets.length, silent: true } },
              ctrl.signal
            );
            if (ok) pushedCount++;
            else failedCount++;
          } catch (err) {
            if (err.name === 'AbortError') {
              if (savePartialRequested) break;
              throw err;
            }
            failedCount++;
          }

          if (idx + 1 < targets.length && !savePartialRequested) {
            await wait(110, ctrl.signal).catch(e => {
              if (!savePartialRequested) throw e;
            });
          }
        }

        try {
          win.postMessage({ type: 'CRACK_LIBRARY_BATCH_DONE', count: pushedCount, failed: failedCount }, targetOrigin);
        } catch {}

        $('allProgBar').style.width = '100%';
        $('allStatusTxt').textContent = `✓ 서재 전송 완료! 총 ${pushedCount.toLocaleString('ko-KR')}권을 서재에 꽂았어요${failedCount ? ` (실패/건너뜀 ${failedCount}개)` : ''}.`;
      } catch (err) {
        $('allStatusTxt').textContent = err.name === 'AbortError'
          ? '서재 일괄 전송을 취소했어요.'
          : `오류: ${err.message}`;
      } finally {
        try { sharedPainterDb?.close(); } catch {}
        setBatchUiState(false);
        updateRoomCountHeader();
      }
    };

    syncTabUi();
  }

  // ---------- 크랙 패널 & 사이드바에 진입 버튼 넣기 ----------
  const OPEN_BOOK_PATH = 'M260-320q47 0 91.5 10.5T440-278v-394q-41-24-87-36t-93-12q-36 0-71.5 7T120-692v396q35-12 69.5-18t70.5-6Zm260 42q44-21 88.5-31.5T700-320q36 0 70.5 6t69.5 18v-396q-33-14-68.5-21t-71.5-7q-47 0-93 12t-87 36v394Zm-40 118q-48-38-104-59t-116-21q-42 0-82.5 11T100-198q-21 11-40.5-1T40-234v-482q0-11 5.5-21T62-752q46-24 96-36t102-12q58 0 113.5 15T480-740q51-30 106.5-45T700-800q52 0 102 12t96 36q11 5 16.5 15t5.5 21v482q0 23-19.5 35t-40.5 1q-37-20-77.5-31T700-240q-60 0-116 21t-104 59ZM280-494Z';
  const STACK_ARCHIVE_PATH = 'M480-320 280-520l56-58 104 104v-326h80v326l104-104 56 58-200 200ZM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160H240Z';

  function buildMatchedSvg(sampleSvg, pathD) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    if (sampleSvg) {
      for (const attr of ['width', 'height', 'color', 'class']) {
        if (sampleSvg.hasAttribute(attr)) svg.setAttribute(attr, sampleSvg.getAttribute(attr));
      }
      const sampleFill = sampleSvg.getAttribute('fill');
      svg.setAttribute('fill', sampleFill && sampleFill !== 'none' ? sampleFill : 'var(--icon_secondary, currentColor)');
    } else {
      svg.setAttribute('width', '24');
      svg.setAttribute('height', '24');
      svg.setAttribute('fill', 'var(--icon_secondary, currentColor)');
    }
    svg.setAttribute('viewBox', '0 -960 960 960');
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', pathD);
    svg.appendChild(p);
    return svg;
  }

  function makePanelActionRow(anchor, sample, markAttr, labelText, iconPath, onClick) {
    const wrap = document.createElement('div');
    wrap.className = anchor.className;
    wrap.setAttribute(markAttr, '');

    const row = document.createElement('div');
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    row.className = sample.className;

    const inner = document.createElement('span');
    inner.className = sample.firstElementChild?.className || 'flex space-x-2 items-center';
    const labelCls = sample.querySelector('span span')?.className || 'whitespace-nowrap overflow-hidden text-ellipsis typo-text-sm_leading-none_medium';
    inner.appendChild(buildMatchedSvg(sample.querySelector('svg'), iconPath));
    const txt = document.createElement('span');
    txt.className = labelCls;
    txt.textContent = labelText;
    inner.appendChild(txt);
    row.appendChild(inner);

    row.addEventListener('click', e => { e.stopPropagation(); onClick(); });
    row.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onClick(); }
    });
    wrap.appendChild(row);
    return wrap;
  }

  function placeRow() {
    // 1) 채팅방 우측 사이드패널: 「크랙 라이브러리로 보내기」 & 「모든 채팅방 로그 내보내기」
    if (routeChat()) {
      for (const panel of document.querySelectorAll('div.bg-background.border-l')) {
        let anchor = panel.querySelector('[data-ccu-capture-row]') || panel.querySelector('[data-crack-transcript]');
        if (!anchor) {
          const heading = [...panel.querySelectorAll('span,p')].find(e => !e.children.length && e.textContent.trim() === '채팅방 설정');
          for (let el = heading?.nextElementSibling; el && el.querySelector?.('[role="button"]'); el = el.nextElementSibling) anchor = el;
        }
        if (!anchor) {
          anchor = [...panel.querySelectorAll('[role="button"]')].find(r => /^(키보드 단축키|요약 메모리|유저 노트)$/.test(r.textContent.trim()))?.parentElement || null;
        }
        const sample = anchor?.querySelector('[role="button"]');
        if (!sample) continue;

        let curRow = panel.querySelector(`[${ROW_MARK}]`);
        if (!curRow) {
          curRow = makePanelActionRow(anchor, sample, ROW_MARK, '크랙 라이브러리로 보내기', OPEN_BOOK_PATH, () => openBridgeModal('current'));
          anchor.after(curRow);
        }
        if (!panel.querySelector(`[${ROW_ALL_MARK}]`)) {
          const allRow = makePanelActionRow(anchor, sample, ROW_ALL_MARK, '모든 채팅방 로그 내보내기', STACK_ARCHIVE_PATH, () => openBridgeModal('all'));
          curRow.after(allRow);
        }
      }
    }

    // 2) 채팅방 밖에서도 바로 접근할 수 있도록 왼쪽 채팅 목록 사이드바 하단에 깔끔한 버튼 부착
    for (const side of document.querySelectorAll('aside, nav, div.border-r')) {
      if (side.querySelector(`[${LEFT_BTN_MARK}]`)) continue;
      if (!side.querySelector('a[href*="/episodes/"], a[href*="/chats/"], a[href*="/c/"]')) continue;
      const rect = side.getBoundingClientRect();
      if (rect.width < 160 || rect.width > 420) continue;

      const bar = document.createElement('div');
      bar.setAttribute(LEFT_BTN_MARK, '');
      bar.style.cssText = 'padding:8px 12px;border-top:1px solid rgba(128,128,128,.16);flex:none;';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.style.cssText = 'width:100%;display:flex;align-items:center;justify-content:center;gap:6px;padding:7px 10px;border-radius:8px;border:1px solid rgba(128,128,128,.22);background:rgba(128,128,128,.08);color:inherit;font:550 12.5px/1.2 -apple-system,BlinkMacSystemFont,"Pretendard Variable",sans-serif;cursor:pointer;';
      btn.appendChild(buildMatchedSvg(null, STACK_ARCHIVE_PATH));
      btn.firstChild.setAttribute('width', '16');
      btn.firstChild.setAttribute('height', '16');
      const span = document.createElement('span');
      span.textContent = '모든 채팅방 로그 내보내기';
      btn.appendChild(span);
      btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); openBridgeModal('all'); });
      bar.appendChild(btn);
      side.appendChild(bar);
    }
  }

  try {
    GM_registerMenuCommand('모든 채팅방 로그 전체 내보내기', () => openBridgeModal('all'));
    GM_registerMenuCommand('크랙 라이브러리로 지금 채팅 보내기', () => openBridgeModal('current'));
    GM_registerMenuCommand('크랙 라이브러리 열기', () => window.open(getLibraryUrl(), 'crack_library_window'));
    GM_registerMenuCommand('서재 주소 변경 (로컬 테스트용)', () => {
      const next = prompt('크랙 라이브러리 웹 주소를 입력해 주세요:', getLibraryUrl());
      if (next && next.trim()) GM_setValue('libraryUrl', next.trim());
    });
  } catch {}

  let timer = 0, until = 0, lastPath = location.pathname;
  const tick = () => {
    timer = 0;
    if (location.pathname !== lastPath) { lastPath = location.pathname; until = Math.max(until, Date.now() + 10000); }
    placeRow();
    if (Date.now() < until) timer = setTimeout(tick, 500);
  };
  const soon = (ms = 3000) => { until = Math.max(until, Date.now() + ms); if (!timer) timer = setTimeout(tick, 250); };
  document.addEventListener('click', () => soon(), true);
  window.addEventListener('popstate', () => soon(10000));
  soon(10000);

  if (typeof window !== 'undefined' && window.__CL_BRIDGE_TEST) {
    window.__CL_BRIDGE_TEST = {
      openBridgeModal,
      fetchAllChatRooms,
      buildBookPayload,
      buildTxtLog,
      buildMdLog,
      buildHtmlLog,
      makeZipBlob,
      stripHiddenBlocks,
    };
  }
})();
