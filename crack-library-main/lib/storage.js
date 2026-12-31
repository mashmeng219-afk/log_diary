/* 크랙 라이브러리 — 로컬 저장소 (IndexedDB + 내 컴퓨터 폴더 자동 동기화 + ZIP 전체 백업 + 삽화 오프라인 영구 박제) */
(function (global) {
  'use strict';

  const DB_NAME = 'crack-library-v1';
  const DB_VER = 1;

  let dbPromise = null;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('diary')) db.createObjectStore('diary', { keyPath: 'date' });
        if (!db.objectStoreNames.contains('stickers')) db.createObjectStore('stickers', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function txStore(storeName, mode, fn) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = fn(store);
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
    });
  }

  const idb = {
    getAll: store => txStore(store, 'readonly', s => s.getAll()),
    get: (store, key) => txStore(store, 'readonly', s => s.get(key)),
    put: (store, val) => txStore(store, 'readwrite', s => s.put(val)),
    del: (store, key) => txStore(store, 'readwrite', s => s.delete(key)),
    getKv: key => txStore('kv', 'readonly', s => s.get(key)),
    setKv: (key, val) => txStore('kv', 'readwrite', s => s.put(val, key)),
    delKv: key => txStore('kv', 'readwrite', s => s.delete(key)),
  };

  // ---------- 내 컴퓨터 폴더 연결 (File System Access API) ----------
  let activeDirHandle = null;
  const fsQueues = new Map();

  function enqueueFs(key, taskFn) {
    const prev = fsQueues.get(key) || Promise.resolve();
    const next = prev.catch(() => {}).then(taskFn);
    fsQueues.set(key, next);
    next.finally(() => {
      if (fsQueues.get(key) === next) fsQueues.delete(key);
    });
    return next;
  }

  function fileSafeName(s) {
    return Array.from(String(s || '제목없음').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 48).join('').trim() || '제목없음';
  }

  async function getSavedFolderHandle() {
    try { return await idb.getKv('localFolderHandle') || null; } catch { return null; }
  }

  async function verifyFolderPermission(handle, write = true) {
    if (!handle) return false;
    const opts = write ? { mode: 'readwrite' } : {};
    try {
      if ((await handle.queryPermission(opts)) === 'granted') return true;
      if ((await handle.requestPermission(opts)) === 'granted') return true;
    } catch (_) {}
    return false;
  }

  async function writeTextToDir(root, parts, filename, text) {
    let dir = root;
    for (const p of parts) dir = await dir.getDirectoryHandle(p, { create: true });
    const fh = await dir.getFileHandle(filename, { create: true });
    const w = await fh.createWritable();
    await w.write(text);
    await w.close();
  }

  async function deleteFromDir(root, parts, filename) {
    try {
      let dir = root;
      for (const p of parts) dir = await dir.getDirectoryHandle(p, { create: false });
      await dir.removeEntry(filename);
    } catch (_) {}
  }

  function syncBookToFolder(book) {
    if (!activeDirHandle || !book?.id) return Promise.resolve(false);
    const snapshot = JSON.stringify(book, null, 2);
    const titleSnap = book.title;
    const bookId = book.id;
    return enqueueFs(`book:${bookId}`, async () => {
      if (!activeDirHandle) return false;
      try {
        const fname = `${fileSafeName(titleSnap)}__${bookId}.book.json`;
        // 파일 이름이 바뀌었을 수 있으므로 같은 id로 끝나는 이전 파일 정리
        try {
          const bDir = await activeDirHandle.getDirectoryHandle('books', { create: true });
          for await (const [name, entry] of bDir.entries()) {
            if (entry.kind === 'file' && name.endsWith(`__${bookId}.book.json`) && name !== fname) {
              await bDir.removeEntry(name);
            }
          }
        } catch (_) {}
        await writeTextToDir(activeDirHandle, ['books'], fname, snapshot);
        return true;
      } catch (e) {
        console.warn('[크랙 라이브러리] 폴더 동기화 실패:', e);
        return false;
      }
    });
  }

  function syncDiaryAndStickersToFolder() {
    if (!activeDirHandle) return Promise.resolve(false);
    return enqueueFs('diary_stickers', async () => {
      if (!activeDirHandle) return false;
      try {
        const diary = await idb.getAll('diary');
        const stickers = await idb.getAll('stickers');
        await writeTextToDir(activeDirHandle, ['diary'], 'diary.json', JSON.stringify(diary, null, 2));
        await writeTextToDir(activeDirHandle, ['stickers'], 'custom_stickers.json', JSON.stringify(stickers, null, 2));
        return true;
      } catch (e) {
        console.warn('[크랙 라이브러리] 다이어리 폴더 저장 실패:', e);
        return false;
      }
    });
  }

  async function loadAllFromConnectedFolder(handle) {
    let importedBooks = 0, importedDiary = 0;
    try {
      const bDir = await handle.getDirectoryHandle('books', { create: false });
      for await (const [name, entry] of bDir.entries()) {
        if (entry.kind === 'file' && name.endsWith('.json')) {
          const f = await entry.getFile();
          const parsed = JSON.parse(await f.text());
          if (parsed && parsed.id && Array.isArray(parsed.turns)) {
            const existing = await idb.get('books', parsed.id);
            if (!existing || new Date(parsed.updatedAt || 0) >= new Date(existing.updatedAt || 0)) {
              await idb.put('books', parsed);
              importedBooks++;
            }
          }
        }
      }
    } catch (_) {}

    try {
      const dDir = await handle.getDirectoryHandle('diary', { create: false });
      const df = await (await dDir.getFileHandle('diary.json')).getFile();
      const list = JSON.parse(await df.text());
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && item.date) { await idb.put('diary', item); importedDiary++; }
        }
      }
    } catch (_) {}

    try {
      const sDir = await handle.getDirectoryHandle('stickers', { create: false });
      const sf = await (await sDir.getFileHandle('custom_stickers.json')).getFile();
      const list = JSON.parse(await sf.text());
      if (Array.isArray(list)) {
        for (const st of list) if (st && st.id) await idb.put('stickers', st);
      }
    } catch (_) {}

    return { importedBooks, importedDiary };
  }

  async function connectLocalFolder() {
    if (!('showDirectoryPicker' in window)) {
      throw new Error('이 브라우저는 내 컴퓨터 폴더 직접 연결을 지원하지 않아요. (PC 크롬 · 엣지 · 웨일에서 지원돼요. 모바일에서는 전체 서재 백업 ZIP을 써 주세요!)');
    }
    const handle = await window.showDirectoryPicker({ id: 'crack-library-home', mode: 'readwrite' });
    const ok = await verifyFolderPermission(handle, true);
    if (!ok) throw new Error('폴더 읽기/쓰기 권한이 허용되지 않았어요.');
    activeDirHandle = handle;
    await idb.setKv('localFolderHandle', handle);

    // 1) 폴더에 이미 있던 책·다이어리 불러오기
    const loaded = await loadAllFromConnectedFolder(handle);
    // 2) 브라우저 서재에 있던 책·다이어리도 폴더로 모두 내보내 동기화
    const allBooks = await idb.getAll('books');
    for (const b of allBooks) await syncBookToFolder(b);
    await syncDiaryAndStickersToFolder();

    return { name: handle.name, ...loaded, totalBooks: (await idb.getAll('books')).length };
  }

  async function reconnectSavedFolder({ prompt = false } = {}) {
    const saved = await getSavedFolderHandle();
    if (!saved) return { state: 'none' };
    try {
      const perm = await saved.queryPermission({ mode: 'readwrite' });
      if (perm === 'granted') {
        activeDirHandle = saved;
        await loadAllFromConnectedFolder(saved);
        return { state: 'connected', name: saved.name };
      }
      if (prompt) {
        const ok = await verifyFolderPermission(saved, true);
        if (ok) {
          activeDirHandle = saved;
          await loadAllFromConnectedFolder(saved);
          const allBooks = await idb.getAll('books');
          for (const b of allBooks) await syncBookToFolder(b);
          await syncDiaryAndStickersToFolder();
          return { state: 'connected', name: saved.name };
        }
      }
      return { state: 'needs-permission', name: saved.name };
    } catch (_) {
      return { state: 'none' };
    }
  }

  async function disconnectLocalFolder() {
    activeDirHandle = null;
    await idb.delKv('localFolderHandle');
  }

  // ---------- 도서 · 다이어리 · 스티커 CRUD ----------
  async function saveBook(book) {
    book.updatedAt = new Date().toISOString();
    await idb.put('books', book);
    await syncBookToFolder(book);
    return book;
  }

  async function saveBookProgress(book) {
    await idb.put('books', book);
    await syncBookToFolder(book);
    return book;
  }

  async function deleteBook(bookId) {
    const book = await idb.get('books', bookId);
    await idb.del('books', bookId);
    if (activeDirHandle && book) {
      await enqueueFs(`book:${bookId}`, () =>
        deleteFromDir(activeDirHandle, ['books'], `${fileSafeName(book.title)}__${bookId}.book.json`)
      );
    }
  }

  async function saveDiaryEntry(entry) {
    entry.updatedAt = new Date().toISOString();
    await idb.put('diary', entry);
    await syncDiaryAndStickersToFolder();
    return entry;
  }

  async function deleteDiaryEntry(date) {
    await idb.del('diary', date);
    await syncDiaryAndStickersToFolder();
  }

  async function compressImageFile(file, { maxDim = 960, quality = 0.88 } = {}) {
    const mime = String(file?.type || '').toLowerCase();
    const readRaw = () => new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result || ''));
      fr.onerror = () => rej(fr.error);
      fr.readAsDataURL(file);
    });
    if (mime === 'image/svg+xml' || mime === 'image/gif') {
      return readRaw();
    }
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
      bmp.close?.();
      const webp = cv.toDataURL('image/webp', quality);
      if (webp && webp.startsWith('data:image/webp')) return webp;
      return cv.toDataURL('image/png');
    } catch (_) {
      return readRaw();
    }
  }

  async function addCustomSticker(file) {
    const dataUrl = await compressImageFile(file, { maxDim: 512, quality: 0.9 });
    const item = {
      id: 'cst_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: file.name.replace(/\.[^.]+$/, ''),
      dataUrl,
      createdAt: new Date().toISOString(),
    };
    await idb.put('stickers', item);
    await syncDiaryAndStickersToFolder();
    return item;
  }

  async function deleteCustomSticker(id) {
    await idb.del('stickers', id);
    await syncDiaryAndStickersToFolder();
  }

  // ---------- 삽화 이미지 오프라인 영구 박제 (WebP 압축 DataURL) ----------
  async function fetchImageAsDataUrl(url, maxDim = 1280, quality = 0.86) {
    const resp = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const blob = await resp.blob();
    try {
      const bmp = await createImageBitmap(blob);
      const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
      bmp.close?.();
      return cv.toDataURL('image/webp', quality);
    } catch (_) {
      return await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.onerror = () => rej(fr.error);
        fr.readAsDataURL(blob);
      });
    }
  }

  async function archiveBookImages(book, onProgress) {
    const urls = global.CrackParser.collectBookImages(book.turns, book.insertedImages);
    if (book.cover?.imageUrl && /^https?:\/\//i.test(book.cover.imageUrl) && !urls.includes(book.cover.imageUrl)) {
      urls.unshift(book.cover.imageUrl);
    }
    if (!book.offlineImages) book.offlineImages = {};
    let ok = 0, fail = 0;
    for (let i = 0; i < urls.length; i++) {
      const u = urls[i];
      if (book.offlineImages[u]) { ok++; onProgress?.(i + 1, urls.length, ok, fail); continue; }
      try {
        book.offlineImages[u] = await fetchImageAsDataUrl(u);
        ok++;
      } catch (_) {
        fail++;
      }
      onProgress?.(i + 1, urls.length, ok, fail);
    }
    await saveBook(book);
    return { total: urls.length, ok, fail };
  }

  // ---------- 순수 JS UTF-8 ZIP 생성기 (전체 서재 백업용) ----------
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crcStep(c, bytes) {
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return c;
  }

  function crc32(bytes) {
    return (crcStep(0xFFFFFFFF, bytes) ^ 0xFFFFFFFF) >>> 0;
  }

  async function crc32Any(data) {
    if (!(data instanceof Blob)) return crc32(data);
    let c = 0xFFFFFFFF;
    const step = 4 * 1024 * 1024;
    for (let off = 0; off < data.size; off += step) {
      const buf = await data.slice(off, off + step).arrayBuffer();
      c = crcStep(c, new Uint8Array(buf));
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  async function makeZipBlobAsync(entries) {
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

  function makeZipBlob(entries) {
    const enc = new TextEncoder();
    const parts = [], central = [];
    let offset = 0, centralSize = 0;
    const d = new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();

    for (const e of entries) {
      const name = enc.encode(e.name);
      const data = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
      const crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(6, 0x0800, true);
      h.setUint16(8, 0, true);
      h.setUint16(10, time, true);
      h.setUint16(12, date, true);
      h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true);
      h.setUint32(22, data.length, true);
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
      c.setUint32(20, data.length, true);
      c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true);
      c.setUint32(42, offset, true);
      central.push(c.buffer, name);

      centralSize += 46 + name.length;
      offset += 30 + name.length + data.length;
    }

    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
  }

  async function exportFullBackupZip() {
    const books = await idb.getAll('books');
    const diary = await idb.getAll('diary');
    const stickers = await idb.getAll('stickers');
    const prefs = await idb.getKv('readerPrefs') || {};
    const payload = {
      crackLibraryBackup: 1,
      exportedAt: new Date().toISOString(),
      books,
      diary,
      stickers,
      prefs,
    };
    const entries = [
      { name: 'crack-library-backup.json', data: JSON.stringify(payload, null, 2) },
    ];
    for (const b of books) {
      entries.push({ name: `books/${fileSafeName(b.title)}__${b.id}.book.json`, data: JSON.stringify(b, null, 2) });
    }
    return makeZipBlob(entries);
  }

  async function importFullBackupPayload(payload) {
    let bCount = 0, dCount = 0, sCount = 0;
    if (Array.isArray(payload.books)) {
      for (const b of payload.books) {
        if (b && b.id) { await saveBook(b); bCount++; }
      }
    }
    if (Array.isArray(payload.diary)) {
      for (const d of payload.diary) {
        if (d && d.date) { await idb.put('diary', d); dCount++; }
      }
    }
    if (Array.isArray(payload.stickers)) {
      for (const s of payload.stickers) {
        if (s && s.id) { await idb.put('stickers', s); sCount++; }
      }
    }
    await syncDiaryAndStickersToFolder();
    return { bCount, dCount, sCount };
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  global.CrackStorage = {
    idb,
    fileSafeName,
    getFolderName: () => activeDirHandle ? activeDirHandle.name : null,
    connectLocalFolder,
    reconnectSavedFolder,
    disconnectLocalFolder,
    saveBook,
    saveBookProgress,
    deleteBook,
    saveDiaryEntry,
    deleteDiaryEntry,
    compressImageFile,
    addCustomSticker,
    deleteCustomSticker,
    archiveBookImages,
    makeZipBlob,
    makeZipBlobAsync,
    exportFullBackupZip,
    importFullBackupPayload,
    downloadBlob,
  };
})(window);
