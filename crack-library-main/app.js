/* 크랙 라이브러리 — 메인 애플리케이션 (서재 · 웹소설 리더 · 표지/발췌 다꾸 스튜디오 · 플레이 다이어리 · 로컬 폴더 소장) */
(function () {
  'use strict';

  const P = window.CrackParser;
  const S = window.CrackStorage;
  const K = window.CrackStickers;
  const X = window.CrackStandalone;
  const Q = window.CrackQrSync;
  const $ = id => document.getElementById(id);
  const esc = P.escHtml;
  const CAN_PICK_DIR = typeof window.showDirectoryPicker === 'function';

  let deferredInstallPrompt = null;
  let pagedResizeObserver = null;
  let currentPageStep = 0;
  let activeQrSession = null;
  let qrCountdownTimer = 0;
  let progressSaveTimer = 0;
  let pendingProgressBook = null;
  let libSearchTimer = 0;
  let quoteDraftSaveTimer = 0;
  let pendingInlineTarget = null;
  let lastActiveInlineTarget = null;

  function closeActiveQrSession() {
    clearInterval(qrCountdownTimer);
    qrCountdownTimer = 0;
    if (activeQrSession) {
      try { activeQrSession.close(); } catch (_) {}
      activeQrSession = null;
    }
  }

  function flushPendingProgress() {
    clearTimeout(progressSaveTimer);
    progressSaveTimer = 0;
    if (pendingProgressBook) {
      const b = pendingProgressBook;
      pendingProgressBook = null;
      S.saveBookProgress(b).catch(() => {});
    }
  }

  function scheduleProgressSave(book, ms = 550) {
    pendingProgressBook = book;
    clearTimeout(progressSaveTimer);
    progressSaveTimer = setTimeout(() => {
      progressSaveTimer = 0;
      if (pendingProgressBook) {
        const b = pendingProgressBook;
        pendingProgressBook = null;
        S.saveBookProgress(b).catch(() => {});
      }
    }, ms);
  }

  function isBookDone(b) {
    return Boolean(b?.progress?.completed || (b?.progress?.ratio || 0) >= 0.98);
  }

  function isBookReading(b) {
    return !isBookDone(b) && ((b?.progress?.ratio || 0) > 0 || Boolean(b?.progress?.lastReadAt));
  }

  function isDiaryEntryEmpty(ent) {
    if (!ent) return true;
    return !String(ent.title || '').trim() &&
      !String(ent.content || '').trim() &&
      !(ent.stamps && ent.stamps.length) &&
      !(ent.bookIds && ent.bookIds.length) &&
      !(ent.quotes && ent.quotes.length) &&
      !(ent.stickers && ent.stickers.length);
  }

  function isRunningStandalone() {
    return Boolean(
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.matchMedia?.('(display-mode: window-controls-overlay)').matches ||
      window.navigator?.standalone
    );
  }

  function canShareFiles() {
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
  }

  async function shareFileBlob(blob, filename, title = '크랙 라이브러리') {
    if (!canShareFiles()) return false;
    const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
    if (!navigator.canShare({ files: [file] })) return false;
    await navigator.share({ files: [file], title });
    return true;
  }

  const DEFAULT_PREFS = {
    prefsSchema: 2,
    appTheme: 'auto', // auto | light | dark
    libView: 'grid',  // grid | list
    libSort: 'recent', // recent | added | title | length
    paper: 'cream',   // white | cream | sepia | dark | oled
    layout: 'scroll', // scroll | paged2 | paged1
    font: 'serif',    // serif | noto | sans | system
    size: 17.5,
    lineHeight: 1.92,
    indent: false,
    dialogueHl: true,
    userMode: 'card', // card | subtle | blend | hide
    showTurnNo: true,
    showHud: true,
    showImages: true,
    imageSize: 'medium', // small | medium | full
    turnsPerChapter: 20,
  };

  const state = {
    nav: 'all', // all | reading | fav | scraps | diary | quoteStudio | settings | tag:<name>
    books: [],
    diaryMap: new Map(), // YYYY-MM-DD -> entry
    customStickers: [],
    prefs: { ...DEFAULT_PREFS },
    folderStatus: { state: 'none', name: '' },
    searchQuery: '',

    // 리더 상태
    readingBookId: null,
    chapterIdx: 0,
    pagedIndex: 0,
    pagedTotal: 1,
    pendingRestore: null,
    sideWasCollapsedBeforeRead: null,
    autoCollapsedSideForDrawer: false,
    drawerOpen: false,
    drawerTab: 'toc', // toc | hl | mem
    readerSearch: '',
    rdSearchOpen: false,
    rdSearchMatches: [],
    rdSearchIdx: 0,
    aaOpen: false,
    rdMoreOpen: false,
    stickerTrayOpen: false,
    stickerTrayTarget: 'reader', // reader | diary | quote
    stickerCat: 'all',
    selectedStickerId: null,

    // 발췌 모아보기 필터 상태
    scrapsFilter: {
      query: '',
      bookId: '',
      color: 'all',
    },

    // 다이어리 상태
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(),
    selDate: fmtYmd(new Date()),

    // 발췌 카드 스튜디오 상태
    quoteDraft: {
      quote: '책 본문에서 문단을 눌러 [카드]를 고르거나, 여기에 간직하고 싶은 문장을 직접 적어 보세요.',
      speaker: '',
      bookTitle: '',
      dateLabel: fmtDotDate(new Date()),
      themeId: 'cream',
      align: 'left',
      fontScale: 'medium',
      showQuoteMark: true,
      stickers: [
        { id: 'qs_1', stickerId: 'tape_pink', x: 50, y: 5, size: 110, rot: -2 },
        { id: 'qs_2', stickerId: 'wax_rose', x: 89, y: 14, size: 54, rot: 8 },
      ],
    },
  };

  function scheduleQuoteDraftSave() {
    clearTimeout(quoteDraftSaveTimer);
    quoteDraftSaveTimer = setTimeout(() => {
      S.idb.setKv('quoteDraft', state.quoteDraft).catch(() => {});
    }, 320);
  }

  function fmtYmd(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function fmtDotDate(d) {
    const dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt)) return '';
    return `${dt.getFullYear()}. ${dt.getMonth() + 1}. ${dt.getDate()}.`;
  }

  let toastTimer = 0;
  function hideToast() {
    clearTimeout(toastTimer);
    toastTimer = 0;
    const el = $('toast');
    if (el) el.hidden = true;
  }
  function showToast(msg, ms = 2400) {
    const el = $('toast');
    if (!el) return;
    const safeMs = Math.min(3400, Math.max(1500, Number(ms) || 2400));
    el.innerHTML = `<span class="dot ok"></span><span class="toast-msg">${esc(msg)}</span><button type="button" class="toast-close" title="닫기" aria-label="알림 닫기">✕</button>`;
    el.onclick = hideToast;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, safeMs);
  }

  function applyAppTheme() {
    const t = state.prefs.appTheme;
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
    else document.documentElement.removeAttribute('data-theme');
  }

  async function savePrefs() {
    applyAppTheme();
    await S.idb.setKv('readerPrefs', state.prefs);
  }

  async function reloadDataFromIdb() {
    state.books = await S.idb.getAll('books');
    const diaryList = await S.idb.getAll('diary');
    state.diaryMap = new Map(diaryList.map(d => [d.date, d]));
    state.customStickers = await S.idb.getAll('stickers');
    updateSidebarCounts();
  }

  // 기존 책과 같은 chatId(또는 분할/추가 저장본)면 꾸미기·형광펜·표지를 보존한 채 모든 턴을 번호순으로 무손실 병합!
  async function upsertImportedBook(incoming) {
    let match = null;
    if (incoming.chatId) {
      match = state.books.find(b => b.chatId && b.chatId === incoming.chatId);
    }
    if (!match) {
      match = state.books.find(b => b.id === incoming.id);
    }
    if (!match && incoming.title) {
      // 분할 파일이나 앞/뒷부분 추가 파일을 넣은 경우(시작 턴 번호가 이어지는 같은 제목 도서) 자동 합본
      match = state.books.find(b =>
        b.title === incoming.title &&
        ((incoming.stats?.firstTurnNo || 1) > 1 || (b.stats?.firstTurnNo || 1) > 1)
      );
    }
    if (match) {
      const merged = P.mergeTwoBooksTurns(match, incoming);
      await S.saveBook(merged);
      await reloadDataFromIdb();
      return { book: merged, updated: true };
    }
    await S.saveBook(incoming);
    await reloadDataFromIdb();
    return { book: incoming, updated: false };
  }

  // ---------- 사이드바 & 폴더 상태 갱신 ----------
  function updateSidebarCounts() {
    $('cntAll').textContent = state.books.length;
    $('cntReading').textContent = state.books.filter(isBookReading).length;
    if ($('cntDone')) $('cntDone').textContent = state.books.filter(isBookDone).length;
    $('cntFav').textContent = state.books.filter(b => b.favorite).length;
    let scrapCnt = 0;
    for (const b of state.books) scrapCnt += Object.keys(b.highlights || {}).length;
    $('cntScraps').textContent = scrapCnt;
    $('cntDiary').textContent = [...state.diaryMap.values()].filter(d => !isDiaryEntryEmpty(d)).length;

    // 태그 목록
    const tagCounts = new Map();
    for (const b of state.books) {
      for (const tg of (b.tags || [])) {
        if (tg) tagCounts.set(tg, (tagCounts.get(tg) || 0) + 1);
      }
    }
    const tagSec = $('tagNavSec');
    const tagList = $('tagNavList');
    if (tagCounts.size) {
      tagSec.hidden = false;
      tagList.innerHTML = [...tagCounts.entries()].map(([tg, cnt]) => `
        <button class="nav ${state.nav === 'tag:' + tg ? 'on' : ''}" data-nav="tag:${esc(tg)}">
          <svg viewBox="0 0 20 20"><path d="M3.5 10.2V4.5h5.7l7.3 7.3-5.7 5.7z"/><circle cx="6.8" cy="6.8" r="1.1"/></svg>
          <span>${esc(tg)}</span>
          <span class="nav-n">${cnt}</span>
        </button>
      `).join('');
    } else {
      tagSec.hidden = true;
    }

    // 폴더 연결 알약
    const dot = $('folderDot');
    const fTitle = $('folderTitle');
    const fSub = $('folderSub');
    const liveName = S.getFolderName();
    if (liveName) {
      dot.className = 'dot ok';
      fTitle.textContent = `폴더 연결됨: ${liveName}`;
      fSub.textContent = '내 하드디스크에 자동 영구 저장 중';
    } else if (state.folderStatus.state === 'needs-permission') {
      dot.className = 'dot warn';
      fTitle.textContent = `폴더 재연결: ${state.folderStatus.name}`;
      fSub.textContent = '클릭해서 자동 저장을 다시 켜 주세요';
    } else {
      dot.className = 'dot idle';
      fTitle.textContent = '내 PC 폴더 연결하기';
      fSub.textContent = '연결하면 캐시 삭제에도 영구 소장돼요';
    }
  }

  function syncIosTabbar() {
    $('app').classList.toggle('is-reading', Boolean(state.readingBookId));
    const bar = $('iosTabbar');
    if (!bar) return;
    const isLibGroup = state.nav === 'all' || state.nav === 'reading' || state.nav === 'done' || state.nav === 'fav' || state.nav.startsWith('tag:');
    bar.querySelectorAll('.ios-tab[data-ios-nav]').forEach(btn => {
      const target = btn.dataset.iosNav;
      const active = target === 'all' ? isLibGroup : state.nav === target;
      btn.classList.toggle('on', active);
    });
  }

  function setNav(nav) {
    flushPendingProgress();
    closePopovers();
    if (pagedResizeObserver) { try { pagedResizeObserver.disconnect(); } catch (_) {} pagedResizeObserver = null; }
    if (state.sideWasCollapsedBeforeRead !== null) {
      setSideCollapsed(state.sideWasCollapsedBeforeRead);
      state.sideWasCollapsedBeforeRead = null;
    } else if (state.autoCollapsedSideForDrawer) {
      setSideCollapsed(false);
    }
    state.autoCollapsedSideForDrawer = false;
    state.readingBookId = null;
    state.drawerOpen = false;
    state.rdSearchOpen = false;
    state.readerSearch = '';
    state.rdSearchMatches = [];
    state.nav = nav;
    $('readerStage').hidden = true;
    $('mainView').hidden = false;
    $('btnBackToLib').hidden = true;
    document.querySelectorAll('.sidebar .nav').forEach(b => b.classList.toggle('on', b.dataset.nav === nav));
    syncIosTabbar();
    renderMain();
  }

  function renderMain() {
    updateSidebarCounts();
    if (state.readingBookId) {
      renderReader();
      return;
    }
    if (state.nav === 'diary') return renderDiaryView();
    if (state.nav === 'scraps') return renderScrapsView();
    if (state.nav === 'quoteStudio') return renderQuoteStudioView();
    if (state.nav === 'settings') return renderSettingsView();
    renderLibraryView();
  }

  // ---------- 표지 아트워크 HTML 빌더 ----------
  function renderBookCoverArt(book) {
    const cov = book.cover || {};
    const pal = P.COVER_PALETTES.find(p => p.id === cov.palette) || P.COVER_PALETTES[0];
    const rawImg = cov.imageUrl || '';
    const resolvedImg = (rawImg && book.offlineImages?.[rawImg]) ? book.offlineImages[rawImg] : rawImg;
    const hasImg = Boolean(resolvedImg);
    const hasObi = Boolean(cov.obiText && cov.obiText.trim());
    const fontVar = cov.font === 'sans' ? 'var(--font)' : 'var(--font-serif)';
    const layout = cov.layout || 'classic';

    const style = [
      `--cov-ink:${hasImg ? '#ffffff' : pal.ink}`,
      `--cov-font:${fontVar}`,
      hasImg ? `background-image:url('${P.safeCssUrl(resolvedImg)}')` : `background:${pal.bg}`,
    ].filter(Boolean).join(';');

    const cls = [
      'book-cover-art',
      hasImg ? 'has-img' : '',
      hasObi ? 'has-obi' : '',
      layout === 'illust' ? 'is-illust' : '',
    ].filter(Boolean).join(' ');

    const innerBox = layout === 'frame'
      ? `<div class="cov-center"><div class="cov-frame-box"><h4 class="cov-title">${esc(book.title)}</h4>${book.subtitle ? `<div class="cov-sub">${esc(book.subtitle)}</div>` : ''}</div></div>`
      : `<div class="cov-center"><h4 class="cov-title">${esc(book.title)}</h4>${book.subtitle ? `<div class="cov-sub">${esc(book.subtitle)}</div>` : ''}</div>`;

    return `
      <div class="${cls}" style="${style}">
        <div class="cov-badge">${esc(cov.badge || 'CRACK LIBRARY')}</div>
        ${innerBox}
        <div class="cov-bottom">
          ${book.author ? `<div class="cov-author">${esc(book.author)}</div>` : ''}
          ${hasObi ? `<div class="cov-obi"><span class="cov-obi-txt">${esc(cov.obiText)}</span></div>` : ''}
        </div>
      </div>
    `;
  }

  // ---------- 1. 서재 화면 (Apple Books 그리드 / 목록) ----------
  function renderLibraryView() {
    const titles = {
      all: ['전체 도서', '크랙 채팅 로그를 웹소설 책으로 조판하고 표지·형광펜·다이어리로 소장해요'],
      reading: ['읽는 중', '읽던 위치가 저장된 책들이에요'],
      done: ['완독', '마지막 장면까지 다 읽은 소장 도서예요'],
      fav: ['즐겨찾기', '별표로 아껴 둔 소장 도서예요'],
    };
    const isTag = state.nav.startsWith('tag:');
    const [h, sub] = isTag ? [`#${state.nav.slice(4)}`, '태그로 묶인 컬렉션 도서예요'] : (titles[state.nav] || titles.all);
    $('tbHeading').textContent = h;
    $('tbSub').textContent = sub;

    $('tbTools').innerHTML = `
      <label class="search mac-only">
        <svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>
        <input id="libSearchInp" type="search" placeholder="제목 · 작가 · 본문 검색" value="${esc(state.searchQuery)}">
      </label>
      <select class="inp mac-only" id="libSortSel" aria-label="정렬">
        <option value="recent" ${state.prefs.libSort === 'recent' ? 'selected' : ''}>최근 읽은 순</option>
        <option value="added" ${state.prefs.libSort === 'added' ? 'selected' : ''}>최근 추가순</option>
        <option value="title" ${state.prefs.libSort === 'title' ? 'selected' : ''}>제목순</option>
        <option value="length" ${state.prefs.libSort === 'length' ? 'selected' : ''}>분량순</option>
      </select>
      <div class="seg mac-only" id="libViewSeg">
        <button type="button" data-v="grid" class="${state.prefs.libView === 'grid' ? 'on' : ''}">책장</button>
        <button type="button" data-v="list" class="${state.prefs.libView === 'list' ? 'on' : ''}">목록</button>
      </div>
      <button class="btn ios-only" id="btnTbQrIos" title="기기 간 QR 전송">기기 전송</button>
      <button class="btn primary ios-only" id="btnTbImportIos">+ 책 추가</button>
      <button class="btn mac-only" id="btnTbExportAll" title="모든 채팅방의 전체 로그를 TXT · MD · HTML · JSON으로 내보내기">
        <svg viewBox="0 0 16 16"><path d="M8 2.5v7.5M5.2 7.4L8 10.2l2.8-2.8"/><path d="M2.8 11v1.7c0 .5.4.8.9.8h8.6c.5 0 .9-.3.9-.8V11"/></svg>
        전체 로그 내보내기
      </button>
      <button class="btn mac-only" id="btnTbQr" title="폰 · 태블릿과 1회성 암호화 QR로 주고받기">
        <svg viewBox="0 0 16 16"><rect x="2" y="2" width="4.5" height="4.5" rx=".8"/><rect x="9.5" y="2" width="4.5" height="4.5" rx=".8"/><rect x="2" y="9.5" width="4.5" height="4.5" rx=".8"/><path d="M9.5 9.5h2v2h-2zM12 12h2v2h-2zM9.5 13h1.5M13 9.5v1.5"/></svg>
        기기 전송
      </button>
      <button class="btn primary mac-only" id="btnTbImport">+ 책 추가</button>
    `;

    $('libSearchInp').oninput = e => {
      state.searchQuery = e.target.value;
      if ($('iosLibSearchInp') && $('iosLibSearchInp').value !== state.searchQuery) {
        $('iosLibSearchInp').value = state.searchQuery;
      }
      clearTimeout(libSearchTimer);
      libSearchTimer = setTimeout(paintBooksList, 90);
    };
    $('libSortSel').onchange = e => {
      state.prefs.libSort = e.target.value;
      if ($('iosLibSortSel')) $('iosLibSortSel').value = e.target.value;
      savePrefs();
      if ($('btnIosExportAll')) {
      $('btnIosExportAll').onclick = () => openBulkLogExportSheet();
    }

    paintBooksList();
    };
    $('libViewSeg').onclick = e => {
      const v = e.target.closest('button')?.dataset?.v;
      if (!v) return;
      state.prefs.libView = v;
      savePrefs();
      renderLibraryView();
    };
    $('btnTbExportAll').onclick = () => openBulkLogExportSheet();
    $('btnTbQr').onclick = () => openQrSyncSheet({ mode: state.books.length ? 'send' : 'receive' });
    $('btnTbQrIos').onclick = () => openQrSyncSheet({ mode: state.books.length ? 'send' : 'receive' });
    $('btnTbImport').onclick = () => $('fileInput').click();
    $('btnTbImportIos').onclick = () => $('fileInput').click();

    const view = $('mainView');
    const allTags = [...new Set(state.books.flatMap(b => b.tags || []).filter(Boolean))];
    const readingCnt = state.books.filter(isBookReading).length;
    const doneCnt = state.books.filter(isBookDone).length;
    const favCnt = state.books.filter(b => b.favorite).length;

    const iosSubbar = `
      <div class="ios-lib-subbar">
        <label class="ios-search-box">
          <svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>
          <input id="iosLibSearchInp" type="search" placeholder="제목 · 작가 · 본문 검색" value="${esc(state.searchQuery)}">
        </label>
        <div class="ios-pills-row" id="iosFilterPills">
          <button type="button" class="ios-pill ${state.nav === 'all' ? 'on' : ''}" data-inav="all">전체 (${state.books.length})</button>
          <button type="button" class="ios-pill ${state.nav === 'reading' ? 'on' : ''}" data-inav="reading">읽는 중 (${readingCnt})</button>
          <button type="button" class="ios-pill ${state.nav === 'done' ? 'on' : ''}" data-inav="done">완독 (${doneCnt})</button>
          <button type="button" class="ios-pill ${state.nav === 'fav' ? 'on' : ''}" data-inav="fav">★ 즐겨찾기 (${favCnt})</button>
          ${allTags.map(tg => `<button type="button" class="ios-pill ${state.nav === 'tag:' + tg ? 'on' : ''}" data-inav="tag:${esc(tg)}">#${esc(tg)}</button>`).join('')}
        </div>
        <div class="ios-sort-row">
          <select class="inp" id="iosLibSortSel" aria-label="정렬">
            <option value="recent" ${state.prefs.libSort === 'recent' ? 'selected' : ''}>최근 읽은 순</option>
            <option value="added" ${state.prefs.libSort === 'added' ? 'selected' : ''}>최근 추가순</option>
            <option value="title" ${state.prefs.libSort === 'title' ? 'selected' : ''}>제목순</option>
            <option value="length" ${state.prefs.libSort === 'length' ? 'selected' : ''}>분량순</option>
          </select>
          <div class="seg" id="iosLibViewSeg">
            <button type="button" data-v="grid" class="${state.prefs.libView === 'grid' ? 'on' : ''}">책장</button>
            <button type="button" data-v="list" class="${state.prefs.libView === 'list' ? 'on' : ''}">목록</button>
          </div>
          <button type="button" class="btn" id="btnIosExportAll" style="margin-left:auto">전체 로그 내보내기</button>
        </div>
      </div>
    `;

    const reconnectBanner = (!S.getFolderName() && state.folderStatus.state === 'needs-permission') ? `
      <div class="lib-hero" style="border-left:3px solid var(--accent)">
        <div class="lib-hero-txt">
          <h2>내 컴퓨터 폴더 「${esc(state.folderStatus.name)}」 다시 연결하기</h2>
          <p>브라우저를 새로 열었을 때는 한 번만 권한 확인을 눌러 주시면 내 폴더 자동 저장이 바로 이어져요.</p>
        </div>
        <div class="lib-hero-actions">
          <button class="btn primary" id="btnReconnectNow">폴더 권한 허용하고 동기화</button>
        </div>
      </div>
    ` : '';

    view.innerHTML = `<div id="libHeaderHost">${iosSubbar}${reconnectBanner}</div><div id="libBooksHost"></div>`;

    if ($('btnReconnectNow')) $('btnReconnectNow').onclick = handleReconnectFolder;
    if ($('iosLibSearchInp')) {
      $('iosLibSearchInp').oninput = e => {
        state.searchQuery = e.target.value;
        if ($('libSearchInp') && $('libSearchInp').value !== state.searchQuery) {
          $('libSearchInp').value = state.searchQuery;
        }
        clearTimeout(libSearchTimer);
        libSearchTimer = setTimeout(paintBooksList, 90);
      };
    }
    if ($('iosFilterPills')) {
      $('iosFilterPills').onclick = e => {
        const pill = e.target.closest('[data-inav]');
        if (pill) setNav(pill.dataset.inav);
      };
    }
    if ($('iosLibSortSel')) {
      $('iosLibSortSel').onchange = e => {
        state.prefs.libSort = e.target.value;
        if ($('libSortSel')) $('libSortSel').value = e.target.value;
        savePrefs();
        if ($('btnIosExportAll')) {
      $('btnIosExportAll').onclick = () => openBulkLogExportSheet();
    }

    paintBooksList();
      };
    }
    if ($('iosLibViewSeg')) {
      $('iosLibViewSeg').onclick = e => {
        const v = e.target.closest('button')?.dataset?.v;
        if (!v) return;
        state.prefs.libView = v;
        savePrefs();
        renderLibraryView();
      };
    }

    if ($('btnIosExportAll')) {
      $('btnIosExportAll').onclick = () => openBulkLogExportSheet();
    }

    paintBooksList();
  }

  function paintBooksList() {
    const host = $('libBooksHost') || $('mainView');
    if (!host) return;
    let list = [...state.books];

    if (state.nav === 'reading') list = list.filter(isBookReading);
    else if (state.nav === 'done') list = list.filter(isBookDone);
    else if (state.nav === 'fav') list = list.filter(b => b.favorite);
    else if (state.nav.startsWith('tag:')) {
      const tg = state.nav.slice(4);
      list = list.filter(b => (b.tags || []).includes(tg));
    }

    const q = state.searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(b =>
        b.title.toLowerCase().includes(q) ||
        (b.subtitle || '').toLowerCase().includes(q) ||
        (b.author || '').toLowerCase().includes(q) ||
        (b.tags || []).some(t => t.toLowerCase().includes(q)) ||
        b.turns.some(t => (t.user?.content || '').toLowerCase().includes(q) || (t.replies || []).some(r => r.content.toLowerCase().includes(q)))
      );
    }

    const sort = state.prefs.libSort;
    list.sort((a, b) => {
      if (sort === 'title') return a.title.localeCompare(b.title, 'ko');
      if (sort === 'length') return (b.stats?.charCount || 0) - (a.stats?.charCount || 0);
      if (sort === 'added') return new Date(b.importedAt || 0) - new Date(a.importedAt || 0);
      const ta = new Date(a.progress?.lastReadAt || a.updatedAt || 0).getTime();
      const tb = new Date(b.progress?.lastReadAt || b.updatedAt || 0).getTime();
      return tb - ta;
    });

    if (!list.length) {
      const emptyLabels = {
        reading: ['아직 읽는 중인 책이 없어요', '서재에서 책을 펼쳐 읽기 시작하면 읽던 위치와 함께 여기에 모여서 보여요.'],
        done: ['아직 완독한 책이 없어요', '마지막 회차 끝까지 읽거나 도서 메뉴(⋯)에서 완독으로 표시하면 여기에 보관돼요.'],
        fav: ['아직 즐겨찾기한 책이 없어요', '책 표지 오른쪽 위의 ★ 별표를 누르면 아끼는 도서만 모아 볼 수 있어요.'],
      };
      const [emptyTitle, emptyDesc] = q
        ? [`‘${state.searchQuery.trim()}’ 검색 결과가 없어요`, '다른 단어·대사·캐릭터 이름으로 찾아보거나 검색어를 지워 보세요.']
        : (emptyLabels[state.nav] || ['아직 서재에 꽂힌 책이 없어요', '다운로드한 크랙 채팅 파일(TXT · JSON · MD · HTML · EPUB · 분할 ZIP)을 선택하거나 화면에 끌어다 놓으면 바로 웹소설 책으로 조판해 드려요! (외부 서버 전송 0바이트 · 100% 내 기기 보관)']);

      host.innerHTML = `
        <div class="empty-state">
          <div class="em-ico">
            <svg width="26" height="26" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.8 5.2C5.4 4.3 8 4.8 10 6.2c2-1.4 4.6-1.9 7.2-1v10.2c-2.6-.9-5.2-.4-7.2 1-2-1.4-4.6-1.9-7.2-1z"/><path d="M10 6.2v10.2"/></svg>
          </div>
          <h3>${esc(emptyTitle)}</h3>
          <p>${esc(emptyDesc)}</p>
          ${q ? `<button class="btn" id="btnClearLibSearch">검색어 지우기</button>` : (state.books.length ? `<button class="btn" id="btnGoAllBooks">전체 도서 보기</button>` : `
            <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
              <button class="btn primary big" id="btnEmptyImport">채팅 파일 불러오기</button>
              <button class="btn big" id="btnEmptyQr">QR · 코드로 다른 기기에서 받기</button>
              <button class="btn big mac-only pc-fs-only" id="btnEmptyFolder">내 PC 폴더 연결</button>
            </div>
          `)}
        </div>
      `;
      if ($('btnClearLibSearch')) {
        $('btnClearLibSearch').onclick = () => {
          state.searchQuery = '';
          if ($('libSearchInp')) $('libSearchInp').value = '';
          if ($('iosLibSearchInp')) $('iosLibSearchInp').value = '';
          if ($('btnIosExportAll')) {
      $('btnIosExportAll').onclick = () => openBulkLogExportSheet();
    }

    paintBooksList();
        };
      }
      if ($('btnGoAllBooks')) $('btnGoAllBooks').onclick = () => setNav('all');
      if ($('btnEmptyImport')) $('btnEmptyImport').onclick = () => $('fileInput').click();
      if ($('btnEmptyQr')) $('btnEmptyQr').onclick = () => openQrSyncSheet({ mode: 'receive' });
      if ($('btnEmptyFolder') && CAN_PICK_DIR) $('btnEmptyFolder').onclick = handleConnectFolder;
      return;
    }

    const searchCountBanner = q ? `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;font-size:12.5px" class="sub">
        <span>‘<b>${esc(state.searchQuery.trim())}</b>’ 검색 결과 <b>${list.length}</b>권</span>
        <button type="button" class="link small" id="btnResetSearchInline">검색 초기화</button>
      </div>
    ` : '';

    if (state.prefs.libView === 'list') {
      host.innerHTML = searchCountBanner + `
        <div style="overflow-x:auto;border-radius:10px;box-shadow:var(--shadow-card)">
        <table class="books-table" style="box-shadow:none;min-width:580px">
          <thead>
            <tr><th>제목</th><th>작가 / 구분</th><th>분량</th><th>진도</th><th>최근 읽은 날</th><th style="text-align:right">작업</th></tr>
          </thead>
          <tbody>
            ${list.map(b => {
              const done = isBookDone(b);
              const pct = done ? 100 : Math.round((b.progress?.ratio || 0) * 100);
              return `
                <tr data-bid="${esc(b.id)}">
                  <td>
                    <div style="display:flex;align-items:center;gap:7px">
                      <button class="tbtn icon act-fav" title="즐겨찾기" style="color:${b.favorite ? '#f5a623' : 'var(--label-3)'}">${b.favorite ? '★' : '☆'}</button>
                      <div>
                        <div style="font-weight:620;cursor:pointer" class="act-read">${esc(b.title)}</div>
                        ${b.subtitle ? `<div class="small sub">${esc(b.subtitle)}</div>` : ''}
                      </div>
                    </div>
                  </td>
                  <td class="sub">${esc(b.author || '—')}</td>
                  <td class="num sub">${b.stats?.turnCount || 0}턴 · ${((b.stats?.charCount || 0) / 1000).toFixed(1)}천 자</td>
                  <td class="num ${done ? 'book-done-txt' : 'sub'}">${done ? '완독' : `${pct}%`}</td>
                  <td class="num sub">${fmtDotDate(b.progress?.lastReadAt || b.updatedAt)}</td>
                  <td style="text-align:right;white-space:nowrap">
                    <button class="btn act-read">읽기</button>
                    <button class="btn act-cover">표지</button>
                    <button class="btn act-more" title="소장본 · QR 전송 · 진도 · 삭제">⋯</button>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
        </div>
      `;
    } else {
      host.innerHTML = searchCountBanner + `
        <div class="books-grid">
          ${list.map(b => {
            const done = isBookDone(b);
            const pct = done ? 100 : Math.round((b.progress?.ratio || 0) * 100);
            const hlCnt = Object.keys(b.highlights || {}).length;
            return `
              <article class="book-card" data-bid="${esc(b.id)}">
                <div class="book-cover-wrap act-read">
                  <button type="button" class="book-fav-btn act-fav ${b.favorite ? 'is-fav' : ''}" title="${b.favorite ? '즐겨찾기 해제' : '즐겨찾기에 추가'}" aria-label="즐겨찾기">${b.favorite ? '★' : '☆'}</button>
                  ${renderBookCoverArt(b)}
                  <div class="book-hover-bar">
                    <button type="button" class="act-read">읽기</button>
                    <button type="button" class="act-cover">표지 꾸미기</button>
                  </div>
                </div>
                <div class="book-meta">
                  <div class="book-title-row">
                    <h3 class="book-title act-read" title="${esc(b.title)}">${esc(b.title)}</h3>
                    <button type="button" class="book-more-mini act-more" title="표지 · 소장본 · 도서 관리" aria-label="도서 메뉴">⋯</button>
                  </div>
                  <div class="book-info">
                    <span>${b.stats?.turnCount || 0}턴 · ${((b.stats?.charCount || 0) / 1000).toFixed(1)}천 자${hlCnt ? ` · ✎${hlCnt}` : ''}</span>
                    <span class="num ${done ? 'book-done-txt' : ''}">${done ? '완독' : (pct ? `${pct}%` : '')}</span>
                  </div>
                  ${pct > 0 ? `<div class="book-prog ${done ? 'is-done' : ''}"><i style="width:${pct}%"></i></div>` : ''}
                </div>
              </article>
            `;
          }).join('')}
        </div>
      `;
    }

    if ($('btnResetSearchInline')) {
      $('btnResetSearchInline').onclick = () => {
        state.searchQuery = '';
        if ($('libSearchInp')) $('libSearchInp').value = '';
        if ($('iosLibSearchInp')) $('iosLibSearchInp').value = '';
        if ($('btnIosExportAll')) {
      $('btnIosExportAll').onclick = () => openBulkLogExportSheet();
    }

    paintBooksList();
      };
    }

    host.querySelectorAll('[data-bid]').forEach(card => {
      const bid = card.dataset.bid;
      const book = state.books.find(x => x.id === bid);
      if (!book) return;
      card.querySelectorAll('.act-read').forEach(el => el.addEventListener('click', e => {
        if (e.target.closest('.act-fav, .act-cover, .act-more')) return;
        e.stopPropagation();
        openBookReader(bid);
      }));
      card.querySelectorAll('.act-cover').forEach(el => el.addEventListener('click', e => { e.stopPropagation(); openCoverStudio(book); }));
      card.querySelectorAll('.act-qr').forEach(el => el.addEventListener('click', e => { e.stopPropagation(); openQrSyncSheet({ mode: 'send', singleBook: book }); }));
      card.querySelectorAll('.act-html').forEach(el => el.addEventListener('click', e => { e.stopPropagation(); openStandaloneExportSheet(book); }));
      card.querySelectorAll('.act-fav').forEach(el => el.addEventListener('click', async e => {
        e.stopPropagation();
        book.favorite = !book.favorite;
        await S.saveBook(book);
        updateSidebarCounts();
        renderLibraryView();
      }));
      card.querySelectorAll('.act-del').forEach(el => el.addEventListener('click', e => { e.stopPropagation(); confirmDeleteBook(book); }));
      card.querySelectorAll('.act-more').forEach(el => el.addEventListener('click', e => { e.stopPropagation(); openBookDetailSheet(book); }));
    });
  }

  // ---------- 2. 웹소설 리더 화면 ----------
  function ensureReaderStageShell() {
    const stage = $('readerStage');
    if ($('readerBodyHost')) return;
    stage.innerHTML = `
      <div class="reader-top-prog"><i id="rdTopProgFill"></i></div>
      <div class="rd-search-bar" id="rdSearchBar" hidden>
        <input id="rdMobileSearchInp" class="ios-only" type="search" placeholder="책 전체 검색…">
        <span class="num small sub" id="rdSearchMeta" style="white-space:nowrap">0건</span>
        <button type="button" class="btn small" id="rdSearchPrev" title="이전 검색 결과 (Shift+Enter)" aria-label="이전 결과">▲</button>
        <button type="button" class="btn small" id="rdSearchNext" title="다음 검색 결과 (Enter)" aria-label="다음 결과">▼</button>
        <button type="button" class="tbtn icon small" id="rdSearchClose" title="검색 닫기" aria-label="검색 닫기">✕</button>
      </div>
      <div class="reader-body-host" id="readerBodyHost"></div>
      <button type="button" class="rd-float-top" id="rdFloatTopBtn" hidden title="맨 위로 이동">↑ 맨 위</button>
    `;

    $('rdFloatTopBtn').onclick = () => {
      $('readerScrollWrap')?.scrollTo({ top: 0, behavior: 'smooth' });
    };
    $('rdSearchPrev').onclick = () => {
      const book = state.books.find(b => b.id === state.readingBookId);
      if (book) stepReaderSearch(book, P.splitBookChapters(book, state.prefs.turnsPerChapter), -1);
    };
    $('rdSearchNext').onclick = () => {
      const book = state.books.find(b => b.id === state.readingBookId);
      if (book) stepReaderSearch(book, P.splitBookChapters(book, state.prefs.turnsPerChapter), 1);
    };
    $('rdSearchClose').onclick = () => {
      clearReaderSearch();
    };
    $('rdMobileSearchInp').oninput = e => {
      const book = state.books.find(b => b.id === state.readingBookId);
      if (!book) return;
      handleReaderSearchQueryChange(book, e.target.value);
    };
    $('rdMobileSearchInp').onkeydown = e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const book = state.books.find(b => b.id === state.readingBookId);
        if (book) stepReaderSearch(book, P.splitBookChapters(book, state.prefs.turnsPerChapter), e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape') {
        clearReaderSearch();
      }
    };
  }

  function clearReaderSearch() {
    state.readerSearch = '';
    state.rdSearchOpen = false;
    state.rdSearchMatches = [];
    state.rdSearchIdx = 0;
    if ($('rdSearchInp')) $('rdSearchInp').value = '';
    if ($('rdMobileSearchInp')) $('rdMobileSearchInp').value = '';
    if ($('rdSearchBar')) $('rdSearchBar').hidden = true;
    const book = state.books.find(b => b.id === state.readingBookId);
    if (book) paintReaderStage(book, P.splitBookChapters(book, state.prefs.turnsPerChapter));
  }

  function collectBookSearchMatches(book, chapters, rawQuery) {
    const q = String(rawQuery || '').trim().toLowerCase();
    if (!q) return [];
    const out = [];
    const isPara = b => b.type === 'p' || b.type === 'pipe_dlg';

    for (let ci = 0; ci < chapters.length; ci++) {
      const ch = chapters[ci];
      for (const turn of ch.turns) {
        const rawText = ((turn.user?.content || '') + '\n' + (turn.replies || []).map(r => r.content).join('\n')).toLowerCase();
        if (!rawText.includes(q)) continue;

        const rawU = turn.user ? P.parseMessageBlocks(turn.user.content, turn.user.images, 'user') : [];
        let pCounter = state.prefs.userMode === 'hide' ? rawU.filter(isPara).length : 0;
        const visU = state.prefs.userMode !== 'hide' ? rawU : [];
        const repBlocks = [];
        for (const r of (turn.replies || [])) {
          repBlocks.push(...P.parseMessageBlocks(r.content, r.images, 'assistant'));
        }

        for (const b of [...visU, ...repBlocks]) {
          if (b.type === 'illust' || b.type === 'hr') continue;
          if (b.type === 'hud' && !state.prefs.showHud) continue;
          const pKey = isPara(b) ? `${turn.id}:${pCounter++}` : null;
          const txt = (b.type === 'pipe_dlg' ? `${b.speaker} ${b.text}` : (b.text || '')).toLowerCase();
          if (txt.includes(q)) {
            out.push({
              chapterIdx: ci,
              chapterTitle: ch.title,
              turnNo: turn.no,
              turnId: turn.id,
              pKey,
            });
            if (out.length >= 500) return out;
          }
        }
      }
    }
    return out;
  }

  function syncReaderSearchBar() {
    const bar = $('rdSearchBar');
    const meta = $('rdSearchMeta');
    if (!bar || !meta) return;
    const q = state.readerSearch.trim();
    const show = Boolean(state.rdSearchOpen || q);
    bar.hidden = !show;
    if (!show) return;
    if ($('rdSearchInp') && $('rdSearchInp').value !== state.readerSearch) {
      $('rdSearchInp').value = state.readerSearch;
    }
    if ($('rdMobileSearchInp') && $('rdMobileSearchInp').value !== state.readerSearch) {
      $('rdMobileSearchInp').value = state.readerSearch;
    }
    if (!q) {
      meta.textContent = '검색어 입력';
      return;
    }
    const total = state.rdSearchMatches.length;
    if (!total) {
      meta.textContent = '일치 없음';
      return;
    }
    const cur = state.rdSearchMatches[state.rdSearchIdx] || state.rdSearchMatches[0];
    const loc = cur?.turnNo ? ` · ${cur.turnNo}턴` : (cur?.chapterTitle ? ` · ${cur.chapterTitle}` : '');
    meta.textContent = `${state.rdSearchIdx + 1} / ${total}건${loc}`;
  }

  let rdSearchDebounce = 0;
  function handleReaderSearchQueryChange(book, nextVal) {
    state.readerSearch = nextVal;
    const chapters = P.splitBookChapters(book, state.prefs.turnsPerChapter);
    clearTimeout(rdSearchDebounce);
    rdSearchDebounce = setTimeout(() => {
      state.rdSearchMatches = collectBookSearchMatches(book, chapters, state.readerSearch);
      if (state.rdSearchMatches.length) {
        const near = state.rdSearchMatches.findIndex(m => m.chapterIdx >= state.chapterIdx);
        state.rdSearchIdx = near >= 0 ? near : 0;
        const target = state.rdSearchMatches[state.rdSearchIdx];
        if (target.chapterIdx !== state.chapterIdx) {
          state.chapterIdx = target.chapterIdx;
          state.pagedIndex = 0;
          updateReaderToolbarSub(book, chapters);
        }
        paintReaderStage(book, chapters, { skipRestore: true });
        syncReaderSearchBar();
        requestAnimationFrame(() => focusSearchMatchTarget(chapters, target));
      } else {
        state.rdSearchIdx = 0;
        paintReaderStage(book, chapters, { skipRestore: true });
        syncReaderSearchBar();
      }
    }, 110);
  }

  function focusSearchMatchTarget(chapters, match) {
    if (!match) return;
    const stage = $('readerBodyHost');
    if (!stage) return;
    stage.querySelectorAll('.search-focus').forEach(n => n.classList.remove('search-focus'));
    const el = (match.pKey && stage.querySelector(`[data-pkey="${CSS.escape ? CSS.escape(match.pKey) : match.pKey}"]`))
      || (match.turnNo != null && stage.querySelector(`.novel-turn[data-turn-no="${match.turnNo}"]`));
    if (!el) return;
    focusReaderElement(el, chapters, { flashClass: 'search-focus', smooth: true });
  }

  function stepReaderSearch(book, chapters, delta) {
    const q = state.readerSearch.trim();
    if (!q) return;
    if (!state.rdSearchMatches.length) {
      state.rdSearchMatches = collectBookSearchMatches(book, chapters, q);
    }
    const total = state.rdSearchMatches.length;
    if (!total) {
      syncReaderSearchBar();
      showToast('이 책에서 일치하는 검색어를 찾지 못했어요.');
      return;
    }
    state.rdSearchIdx = (state.rdSearchIdx + delta + total) % total;
    const target = state.rdSearchMatches[state.rdSearchIdx];
    if (target.chapterIdx !== state.chapterIdx) {
      state.chapterIdx = target.chapterIdx;
      state.pagedIndex = 0;
      updateReaderToolbarSub(book, chapters);
      paintReaderStage(book, chapters, { skipRestore: true });
    }
    syncReaderSearchBar();
    requestAnimationFrame(() => focusSearchMatchTarget(chapters, target));
  }

  function focusReaderElement(el, chapters, { flashClass = 'jump-flash', smooth = true } = {}) {
    if (!el) return;
    if (state.prefs.layout === 'paged2' || state.prefs.layout === 'paged1') {
      updatePagedMetrics(chapters);
      const cols = $('pagedCols');
      if (cols && currentPageStep > 0) {
        const relX = el.getBoundingClientRect().left - cols.getBoundingClientRect().left;
        state.pagedIndex = Math.max(0, Math.min(state.pagedTotal - 1, Math.floor((relX + 8) / currentPageStep)));
        updatePagedMetrics(chapters);
        refreshPagedStickers();
      }
    } else {
      el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
    }
    if (flashClass) {
      el.classList.remove(flashClass);
      void el.offsetWidth;
      el.classList.add(flashClass);
      setTimeout(() => el.classList.remove(flashClass), 1600);
    }
  }

  function recordCurrentReaderProgress(book, chapters, { immediate = false } = {}) {
    if (!book || !chapters?.length) return;
    const isPaged = state.prefs.layout === 'paged2' || state.prefs.layout === 'paged1';
    let within = 0;
    let activeTurnNo = chapters[state.chapterIdx]?.turns?.[0]?.no ?? 1;

    if (isPaged) {
      within = state.pagedTotal <= 1 ? 1 : (state.pagedIndex + 1) / Math.max(1, state.pagedTotal);
      const turnIdx = Math.min(
        chapters[state.chapterIdx].turns.length - 1,
        Math.floor(((state.pagedIndex) / Math.max(1, state.pagedTotal)) * chapters[state.chapterIdx].turns.length)
      );
      activeTurnNo = chapters[state.chapterIdx]?.turns?.[Math.max(0, turnIdx)]?.no ?? activeTurnNo;
    } else {
      const wrap = $('readerScrollWrap');
      if (wrap) {
        const maxScroll = Math.max(0, wrap.scrollHeight - wrap.clientHeight);
        if (maxScroll <= 36) within = 1;
        else if (wrap.scrollTop >= maxScroll - 36) within = 1;
        else within = Math.max(0.02, Math.min(0.97, wrap.scrollTop / maxScroll));

        if ($('rdFloatTopBtn')) {
          $('rdFloatTopBtn').hidden = wrap.scrollTop < 460 || state.stickerTrayOpen;
        }

        const probeY = wrap.getBoundingClientRect().top + Math.min(180, wrap.clientHeight * 0.35);
        const turnNodes = wrap.querySelectorAll('.novel-turn[data-turn-no]');
        for (const node of turnNodes) {
          const r = node.getBoundingClientRect();
          if (r.bottom >= probeY) {
            const no = Number(node.dataset.turnNo);
            if (Number.isFinite(no) && no > 0) activeTurnNo = no;
            break;
          }
        }
      } else {
        within = 0.05;
      }
    }

    if ($('rdTopProgFill')) {
      $('rdTopProgFill').style.width = `${Math.max(2, Math.round(within * 100))}%`;
    }

    const totalTurns = Math.max(1, chapters.reduce((acc, c) => acc + c.turns.length, 0));
    const beforeTurns = chapters.slice(0, state.chapterIdx).reduce((acc, c) => acc + c.turns.length, 0);
    const curTurns = chapters[state.chapterIdx]?.turns?.length || 1;
    const isLastChapter = state.chapterIdx >= chapters.length - 1;
    const completed = Boolean(isLastChapter && within >= 0.98);
    const overallRatio = completed
      ? 1
      : Math.min(0.97, Math.max(0.01, Number(((beforeTurns + curTurns * within) / totalTurns).toFixed(3))));

    book.progress = {
      chapter: state.chapterIdx,
      turnNo: activeTurnNo,
      scrollRatio: Number(within.toFixed(4)),
      pagedIndex: state.pagedIndex,
      turnsPerChapter: state.prefs.turnsPerChapter,
      ratio: overallRatio,
      completed,
      lastReadAt: new Date().toISOString(),
    };

    if (immediate) {
      pendingProgressBook = book;
      flushPendingProgress();
    } else {
      scheduleProgressSave(book);
    }
  }

  function updateReaderToolbarSub(book, chapters) {
    const curCh = chapters[state.chapterIdx];
    if (!curCh) return;
    $('tbHeading').textContent = book.title;
    $('tbSub').textContent = `${curCh.title}${curCh.subtitle ? ` · ${curCh.subtitle}` : ''} (${state.chapterIdx + 1} / ${chapters.length}화)`;
  }

  function openBookReader(bookId, jumpChapter = null, jumpTarget = null) {
    const book = state.books.find(b => b.id === bookId);
    if (!book) return;
    flushPendingProgress();
    closePopovers();
    if (!state.readingBookId && !isMobileViewport()) {
      state.sideWasCollapsedBeforeRead = $('app').classList.contains('side-collapsed');
      setSideCollapsed(true);
    }
    state.readingBookId = bookId;
    const chapters = P.splitBookChapters(book, state.prefs.turnsPerChapter);
    state.readerSearch = '';
    state.rdSearchOpen = false;
    state.rdSearchMatches = [];
    state.rdSearchIdx = 0;

    if (jumpTarget?.pKey) {
      const turnId = String(jumpTarget.pKey).split(':')[0];
      const ci = chapters.findIndex(c => c.turns.some(t => t.id === turnId));
      state.chapterIdx = Math.max(0, ci);
      state.pagedIndex = 0;
      state.pendingRestore = { pKey: jumpTarget.pKey, flash: true };
    } else if (jumpTarget?.turnNo != null) {
      const ci = chapters.findIndex(c => c.turns.some(t => t.no === jumpTarget.turnNo));
      state.chapterIdx = Math.max(0, ci);
      state.pagedIndex = 0;
      state.pendingRestore = { turnNo: jumpTarget.turnNo, flash: true };
    } else if (jumpChapter != null) {
      state.chapterIdx = Math.max(0, Math.min(jumpChapter, Math.max(0, chapters.length - 1)));
      state.pagedIndex = 0;
      state.pendingRestore = null;
    } else {
      const prog = book.progress;
      if (prog && prog.turnsPerChapter && prog.turnsPerChapter !== state.prefs.turnsPerChapter && prog.turnNo != null) {
        const ci = chapters.findIndex(c => c.turns.some(t => t.no === prog.turnNo));
        state.chapterIdx = ci >= 0 ? ci : Math.min(prog.chapter || 0, Math.max(0, chapters.length - 1));
        state.pagedIndex = 0;
        state.pendingRestore = { turnNo: prog.turnNo, flash: false };
      } else {
        state.chapterIdx = Math.min(prog?.chapter || 0, Math.max(0, chapters.length - 1));
        state.pagedIndex = Math.max(0, prog?.pagedIndex || 0);
        state.pendingRestore = (prog?.scrollRatio > 0.03 && prog?.scrollRatio < 0.99)
          ? { scrollRatio: prog.scrollRatio }
          : null;
      }
    }

    $('mainView').hidden = true;
    $('readerStage').hidden = false;
    $('btnBackToLib').hidden = false;
    ensureReaderStageShell();
    syncIosTabbar();
    renderReader();
  }

  function resolveBookImg(book, url) {
    if (!url) return '';
    return (book.offlineImages && book.offlineImages[url]) || url;
  }

  function renderReader() {
    const book = state.books.find(b => b.id === state.readingBookId);
    if (!book) { setNav('all'); return; }

    const chapters = P.splitBookChapters(book, state.prefs.turnsPerChapter);
    if (!chapters.length) return;
    if (state.chapterIdx >= chapters.length) state.chapterIdx = chapters.length - 1;
    ensureReaderStageShell();
    updateReaderToolbarSub(book, chapters);

    $('tbTools').innerHTML = `
      <button class="tbtn ${state.drawerOpen ? 'on' : ''}" id="btnRdDrawer" title="목차 · 형광펜 · 장기기억">
        <svg viewBox="0 0 16 16"><path d="M2.5 4h11M2.5 8h11M2.5 12h7"/></svg>
        <span class="mac-only">목차</span>
      </button>
      <label class="search mac-only" style="width:168px;min-width:130px">
        <svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>
        <input id="rdSearchInp" type="search" placeholder="책 전체 검색" value="${esc(state.readerSearch)}">
      </label>
      <button class="tbtn ios-only ${state.rdSearchOpen || state.readerSearch ? 'on' : ''}" id="btnRdSearchIos" title="책 안 검색" aria-label="책 안 검색">
        <svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>
      </button>
      <button class="tbtn ${state.stickerTrayOpen && state.stickerTrayTarget === 'reader' ? 'on' : ''}" id="btnRdSticker" title="페이지 여백에 다꾸 스티커·마스킹테이프 붙이기">
        <svg viewBox="0 0 16 16"><path d="M3 3.5h10v6.5L9.5 13H3z"/><path d="M9.5 13V9.5H13"/></svg>
        <span class="mac-only">스티커</span>
      </button>
      <button class="tbtn ${state.aaOpen ? 'on' : ''}" id="btnRdAa" title="글꼴 · 종이 색 · 책장 넘기기 · 내 채팅 표시 조판 설정">
        <span style="font-family:var(--font-serif);font-weight:700;font-size:14px">Aa</span>
        <span class="mac-only">조판</span>
      </button>
      <button class="tbtn mac-only ${book.favorite ? 'on' : ''}" id="btnRdFav" title="${book.favorite ? '즐겨찾기 해제' : '즐겨찾기'}">${book.favorite ? '★' : '☆'}</button>
      <button class="tbtn ${state.rdMoreOpen ? 'on' : ''}" id="btnRdMore" title="표지 · 소장본 저장 · 기기 전송 · 도서 관리" aria-label="도서 더보기 메뉴" style="font-weight:700;font-size:15px;padding:4px 8px">⋯</button>
    `;

    $('btnRdDrawer').onclick = e => {
      e.stopPropagation();
      closePopovers();
      state.drawerOpen = !state.drawerOpen;
      if (state.drawerOpen && window.innerWidth > 860 && window.innerWidth <= 1180 && !$('app').classList.contains('side-collapsed')) {
        state.autoCollapsedSideForDrawer = true;
        setSideCollapsed(true);
      } else if (!state.drawerOpen && state.autoCollapsedSideForDrawer) {
        state.autoCollapsedSideForDrawer = false;
        setSideCollapsed(false);
      }
      renderReader();
    };
    $('rdSearchInp').oninput = e => handleReaderSearchQueryChange(book, e.target.value);
    $('rdSearchInp').onkeydown = e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        stepReaderSearch(book, P.splitBookChapters(book, state.prefs.turnsPerChapter), e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape' && state.readerSearch) {
        e.stopPropagation();
        clearReaderSearch();
      }
    };
    $('btnRdSearchIos').onclick = e => {
      e.stopPropagation();
      if (state.rdSearchOpen || state.readerSearch) {
        clearReaderSearch();
      } else {
        state.rdSearchOpen = true;
        syncReaderSearchBar();
        $('btnRdSearchIos')?.classList.add('on');
        $('rdMobileSearchInp')?.focus();
      }
    };
    $('btnRdFav').onclick = async () => { book.favorite = !book.favorite; await S.saveBook(book); updateSidebarCounts(); renderReader(); };
    $('btnRdSticker').onclick = e => { e.stopPropagation(); state.drawerOpen = false; toggleStickerTray('reader'); renderReader(); };
    $('btnRdAa').onclick = e => { e.stopPropagation(); state.drawerOpen = false; toggleAaPopover(); renderReader(); };
    $('btnRdMore').onclick = e => {
      e.stopPropagation();
      if (isMobileViewport()) {
        closePopovers();
        openIosReaderMenuSheet(book, chapters);
      } else {
        toggleReaderMorePopover(book);
      }
    };

    syncReaderSearchBar();
    paintReaderStage(book, chapters);
  }

  function fontStackFor(code) {
    if (code === 'sans') return '"Pretendard Variable", "Pretendard", "Apple SD Gothic Neo", sans-serif';
    if (code === 'noto') return '"Noto Serif KR", "AppleMyungjo", Georgia, serif';
    if (code === 'system') return 'var(--font)';
    return '"Gowun Batang", "RIDIBatang", "Noto Serif KR", Georgia, serif';
  }

  function buildPartialFileNoticeHtml(book) {
    if (book.dismissedPartialNotice) return '';
    const truncStart = book.stats?.truncatedStartTurn || 0;
    const isRel = book.stats?.isRelativeRecent;
    if (truncStart <= 1 && !isRel) return '';

    if (truncStart > 1) {
      return `
        <div class="nv-partial-banner" id="partialNoticeBox">
          <div style="font-weight:650;margin-bottom:4px">⚠️ 불러온 파일이 ${truncStart.toLocaleString('ko-KR')}턴부터 시작해요 (앞부분 1 ~ ${(truncStart - 1).toLocaleString('ko-KR')}턴이 파일에 없음)</div>
          <div class="small" style="opacity:.88;margin-bottom:8px">
            크랙 채팅 다운로더(CCD)는 기본 최근 1,000턴(메시지 2,000개)까지만 저장해서 2,000턴 장편 방은 앞부분이 잘린 채 받아져요. 본문 상태줄의 실제 턴 번호(<code>#${truncStart}</code>)에 맞춰 번호를 복원해 두었어요!<br>
            • 1턴부터 전체를 빠짐없이 가져오려면 <b>크랙 라이브러리 연동 스크립트</b> 또는 <b>크랙 채팅 편의 기능(로그 저장 → 전체)</b>을 써 주세요. (앞부분 파일을 추가로 넣으면 한 권으로 자동 합쳐져요)
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn small" id="btnRenumberFromOne">이 파일을 1턴부터 다시 번호 매기기</button>
            <button type="button" class="btn small" id="btnDismissPartial">알림 닫기</button>
          </div>
        </div>
      `;
    }
    return `
      <div class="nv-partial-banner" id="partialNoticeBox">
        <div style="font-weight:650;margin-bottom:3px">⚠️ 대화 처음까지 다 받지 못한 부분 로그 파일이에요</div>
        <div class="small" style="opacity:.88;margin-bottom:7px">원본 파일에 최근 구간만 담겨 있어 파일 안의 순서대로 턴 번호가 표시되었어요.</div>
        <button type="button" class="btn small" id="btnDismissPartial">알림 닫기</button>
      </div>
    `;
  }

  // ---------- 노션식 본문 중간 삽화 삽입 · 이동 · 갤러리 · 캡션 편집 ----------
  function parsePKeyAnchor(book, pKey, pos = 'after') {
    const raw = String(pKey || '');
    const sep = raw.lastIndexOf(':');
    const turnId = sep >= 0 ? raw.slice(0, sep) : raw;
    const pIdx = sep >= 0 ? (Number(raw.slice(sep + 1)) || 0) : 0;
    const turn = (book?.turns || []).find(t => t.id === turnId);
    return { turnId, turnNo: turn?.no ?? null, pIdx, pos };
  }

  function triggerInlineImagePicker(anchor) {
    if (!anchor || !anchor.turnId) return;
    pendingInlineTarget = anchor;
    lastActiveInlineTarget = anchor;
    $('inlineImgInput')?.click();
  }

  function findFallbackVisibleAnchor(book, chapter) {
    if (lastActiveInlineTarget && chapter?.turns?.some(t => t.id === lastActiveInlineTarget.turnId)) {
      return lastActiveInlineTarget;
    }
    const bodyHost = $('readerBodyHost');
    if (bodyHost) {
      const paras = [...bodyHost.querySelectorAll('.nv-p[data-pkey]')];
      const midY = window.innerHeight * 0.45;
      let best = paras[0] || null;
      let bestDist = Infinity;
      for (const p of paras) {
        const r = p.getBoundingClientRect();
        const dist = Math.abs((r.top + r.bottom) / 2 - midY);
        if (dist < bestDist) { bestDist = dist; best = p; }
      }
      if (best?.dataset?.pkey) return parsePKeyAnchor(book, best.dataset.pkey, 'after');
    }
    const firstTurn = chapter?.turns?.[0];
    return firstTurn ? { turnId: firstTurn.id, turnNo: firstTurn.no ?? null, pIdx: 0, pos: 'after' } : null;
  }

  function preserveReaderPositionAndRender(afterRenderCb) {
    const prevScroll = $('readerScrollWrap') ? $('readerScrollWrap').scrollTop : null;
    const prevPage = state.pagedIndex;
    renderReader();
    requestAnimationFrame(() => {
      if (prevScroll != null && $('readerScrollWrap')) {
        const wrap = $('readerScrollWrap');
        const prevBeh = wrap.style.scrollBehavior;
        wrap.style.scrollBehavior = 'auto';
        wrap.scrollTop = prevScroll;
        wrap.style.scrollBehavior = prevBeh;
      } else {
        state.pagedIndex = prevPage;
        const book = state.books.find(b => b.id === state.readingBookId);
        if (book) updatePagedMetrics(P.splitBookChapters(book, state.prefs.turnsPerChapter));
      }
      afterRenderCb?.();
    });
  }

  async function insertImagesAtAnchor(book, fileList, anchor) {
    const files = [...(fileList || [])].filter(f =>
      f && (/^image\//i.test(f.type || '') || /\.(?:png|jpe?g|webp|gif|avif|svg)$/i.test(f.name || ''))
    );
    if (!files.length || !book || !anchor?.turnId) return;

    if (!Array.isArray(book.insertedImages)) book.insertedImages = [];
    if (!book.offlineImages) book.offlineImages = {};

    const addedIds = [];
    for (const f of files) {
      try {
        const dataUrl = await S.compressImageFile(f, { maxDim: 1440, quality: 0.88 });
        if (!dataUrl) continue;
        const insId = 'ins_' + P.uid();
        const syntheticUrl = `https://crack-library.local/illust/${insId}.webp`;
        book.offlineImages[syntheticUrl] = dataUrl;
        book.insertedImages.push({
          id: insId,
          turnId: anchor.turnId,
          turnNo: anchor.turnNo ?? null,
          pIdx: Number.isFinite(Number(anchor.pIdx)) ? Number(anchor.pIdx) : 0,
          pos: anchor.pos === 'before' ? 'before' : 'after',
          url: syntheticUrl,
          caption: '',
          layout: 'grid',
          size: '',
          createdAt: new Date().toISOString(),
        });
        addedIds.push(insId);
      } catch (err) {
        console.warn('[크랙 라이브러리] 삽화 삽입 실패:', err);
      }
    }

    if (!addedIds.length) {
      showToast('이미지를 읽지 못했어요.');
      return;
    }

    book.stats = {
      ...(book.stats || {}),
      imageCount: P.collectBookImages(book.turns, book.insertedImages).length,
    };
    await S.saveBook(book);
    showToast(addedIds.length > 1 ? `본문에 삽화 ${addedIds.length}장을 나란히 넣었어요!` : '본문에 삽화를 끼워 넣었어요!');

    preserveReaderPositionAndRender(() => {
      const fig = $('readerBodyHost')?.querySelector(`.nv-illust[data-ins-id="${addedIds[0]}"]`);
      if (fig) {
        fig.classList.add('jump-flash');
        setTimeout(() => fig.classList.remove('jump-flash'), 1500);
      }
    });
  }

  function getOrderedChapterSlots(chapter) {
    const slots = [];
    const isParaBlock = b => b.type === 'p' || b.type === 'pipe_dlg';
    for (const turn of (chapter?.turns || [])) {
      const rawU = turn.user ? P.parseMessageBlocks(turn.user.content, turn.user.images, 'user') : [];
      const hiddenOffset = state.prefs.userMode === 'hide' ? rawU.filter(isParaBlock).length : 0;
      const visU = state.prefs.userMode !== 'hide' ? rawU : [];
      const rep = [];
      for (const r of (turn.replies || [])) rep.push(...P.parseMessageBlocks(r.content, r.images, 'assistant'));
      const visParas = [...visU, ...rep].filter(isParaBlock);
      if (!visParas.length) {
        slots.push({ turnId: turn.id, turnNo: turn.no ?? null, pIdx: hiddenOffset, pos: 'after' });
        continue;
      }
      slots.push({ turnId: turn.id, turnNo: turn.no ?? null, pIdx: hiddenOffset, pos: 'before' });
      for (let k = 0; k < visParas.length; k++) {
        slots.push({ turnId: turn.id, turnNo: turn.no ?? null, pIdx: hiddenOffset + k, pos: 'after' });
      }
    }
    return slots;
  }

  async function moveInsertedImage(book, chapter, insId, delta) {
    const ins = (book.insertedImages || []).find(x => x.id === insId);
    if (!ins || !chapter) return;
    const slots = getOrderedChapterSlots(chapter);
    if (!slots.length) return;
    const allTurnIds = new Set((book.turns || []).map(t => t.id));
    let curIdx = slots.findIndex(s =>
      (s.turnId === ins.turnId || (!allTurnIds.has(ins.turnId) && ins.turnNo != null && s.turnNo === ins.turnNo)) &&
      s.pIdx === (ins.pIdx ?? 0) &&
      s.pos === (ins.pos || 'after')
    );
    if (curIdx < 0) {
      curIdx = slots.findIndex(s => s.turnId === ins.turnId || s.turnNo === ins.turnNo);
    }
    const nextIdx = curIdx + delta;
    if (nextIdx < 0 || nextIdx >= slots.length) {
      showToast(delta < 0 ? '이 회차의 맨 위 위치예요.' : '이 회차의 맨 아래 위치예요.');
      return;
    }
    const nextSlot = slots[nextIdx];
    ins.turnId = nextSlot.turnId;
    ins.turnNo = nextSlot.turnNo;
    ins.pIdx = nextSlot.pIdx;
    ins.pos = nextSlot.pos;
    lastActiveInlineTarget = { ...nextSlot };
    await S.saveBook(book);

    preserveReaderPositionAndRender(() => {
      const fig = $('readerBodyHost')?.querySelector(`.nv-illust[data-ins-id="${insId}"]`);
      if (fig) {
        const chapters = P.splitBookChapters(book, state.prefs.turnsPerChapter);
        const r = fig.getBoundingClientRect();
        if (r.top < 70 || r.bottom > window.innerHeight - 40) {
          focusReaderElement(fig, chapters, { flashClass: 'jump-flash', smooth: true });
        } else {
          fig.classList.add('jump-flash');
          setTimeout(() => fig.classList.remove('jump-flash'), 1200);
        }
      }
    });
  }

  async function deleteInsertedImage(book, insId) {
    if (!Array.isArray(book.insertedImages)) return;
    const idx = book.insertedImages.findIndex(x => x.id === insId);
    if (idx < 0) return;
    const [removed] = book.insertedImages.splice(idx, 1);
    if (removed?.url && book.offlineImages?.[removed.url]) {
      const stillUsed = book.cover?.imageUrl === removed.url || book.insertedImages.some(x => x.url === removed.url);
      if (!stillUsed) delete book.offlineImages[removed.url];
    }
    book.stats = {
      ...(book.stats || {}),
      imageCount: P.collectBookImages(book.turns, book.insertedImages).length,
    };
    await S.saveBook(book);
    showToast('끼워 넣은 삽화를 삭제했어요.');
    preserveReaderPositionAndRender();
  }

  function renderInsertedImageGroupHtml(book, list) {
    if (!list || !list.length || state.prefs.showImages === false) return '';
    const isGrid = list.length >= 2 && list[0].layout !== 'stack';
    const figHtml = ins => {
      const rawUrl = ins.url || ins.dataUrl || '';
      const src = resolveBookImg(book, rawUrl);
      if (!src) return '';
      const effSize = ins.size || state.prefs.imageSize || 'medium';
      const sizeLabel = effSize === 'small' ? '작게' : effSize === 'full' ? '크게' : '보통';
      const maxH = isGrid ? '360px' : (effSize === 'small' ? '260px' : effSize === 'full' ? '680px' : '440px');
      const maxW = isGrid ? '100%' : (effSize === 'full' ? '100%' : effSize === 'small' ? '72%' : '92%');
      return `
        <figure class="nv-illust is-user-illust" data-ins-id="${esc(ins.id)}">
          <div class="nv-illust-img-box">
            <div class="nv-illust-tools">
              <button type="button" data-ins-act="up" title="위 문단으로 옮기기">↑</button>
              <button type="button" data-ins-act="down" title="아래 문단으로 옮기기">↓</button>
              <button type="button" data-ins-act="add" title="같은 자리에 이미지 추가 (나란히 배치)">+ 추가</button>
              ${list.length >= 2 ? `<button type="button" data-ins-act="layout" class="${isGrid ? 'on' : ''}" title="나란히 2열 / 세로 1열 전환">${isGrid ? '2열' : '1열'}</button>` : ''}
              ${!isGrid ? `<button type="button" data-ins-act="cycleSize" title="클릭하여 삽화 크기 전환 (작게 → 보통 → 크게)">${sizeLabel}</button>` : ''}
              <button type="button" data-ins-act="caption" title="캡션(설명) 달기">✎ 캡션</button>
              <button type="button" class="del" data-ins-act="del" title="삽화 지우기">✕</button>
            </div>
            <img src="${esc(src)}" data-orig="${esc(rawUrl)}" data-ins-id="${esc(ins.id)}" loading="lazy" alt="${esc(ins.caption || '')}" style="max-height:${maxH};max-width:${maxW}">
          </div>
          <div id="insCapBox_${esc(ins.id)}">
            ${ins.caption ? `<figcaption class="is-editable" data-ins-cap="${esc(ins.id)}" title="클릭하여 캡션 수정">${esc(ins.caption)}</figcaption>` : ''}
          </div>
        </figure>
      `;
    };
    if (isGrid) return `<div class="nv-illust-grid">${list.map(figHtml).join('')}</div>`;
    return list.map(figHtml).join('');
  }

  function renderInsertSeamHtml(turn, pIdx, pos) {
    return `
      <div class="nv-insert-seam" data-seam-tid="${esc(turn.id)}" data-seam-tno="${turn.no ?? ''}" data-seam-pidx="${pIdx}" data-seam-pos="${pos}">
        <div class="nv-insert-seam-hit">
          <button type="button" class="nv-seam-btn" tabindex="-1">+ 여기에 삽화 넣기</button>
        </div>
      </div>
    `;
  }

  function buildChapterBodyHtml(book, chapter) {
    const q = state.readerSearch.trim();
    const parts = [];
    const isParaBlock = b => b.type === 'p' || b.type === 'pipe_dlg';
    const allTurnIds = new Set((book.turns || []).map(t => t.id));

    if (state.chapterIdx === 0) {
      const notice = buildPartialFileNoticeHtml(book);
      if (notice) parts.push(notice);
    }

    for (const turn of chapter.turns) {
      const turnIns = (book.insertedImages || []).filter(it =>
        it && (it.turnId === turn.id || (!allTurnIds.has(it.turnId) && it.turnNo != null && it.turnNo === turn.no))
      );
      const usedIns = new Set();
      const takeInsertedHtml = (pi, pos) => {
        const matched = turnIns.filter(it => !usedIns.has(it.id) && (it.pIdx ?? 0) === pi && (it.pos || 'after') === pos);
        matched.forEach(it => usedIns.add(it.id));
        return renderInsertedImageGroupHtml(book, matched);
      };

      const rawUserBlocks = turn.user
        ? P.parseMessageBlocks(turn.user.content, turn.user.images, 'user')
        : [];
      const hiddenUserParaOffset = state.prefs.userMode === 'hide'
        ? rawUserBlocks.filter(isParaBlock).length
        : 0;
      const userBlocks = state.prefs.userMode !== 'hide' ? rawUserBlocks : [];
      const replyBlocks = [];
      for (const r of (turn.replies || [])) {
        replyBlocks.push(...P.parseMessageBlocks(r.content, r.images, 'assistant'));
      }

      let hiddenCarryIllustHtml = '';
      if (state.prefs.userMode === 'hide' && hiddenUserParaOffset > 0) {
        const hiddenIns = turnIns.filter(it => !usedIns.has(it.id) && (it.pIdx ?? 0) < hiddenUserParaOffset);
        hiddenIns.forEach(it => usedIns.add(it.id));
        hiddenCarryIllustHtml = renderInsertedImageGroupHtml(book, hiddenIns);
      }

      let pCounter = hiddenUserParaOffset;
      let emittedFirstVisPara = false;
      const renderBlock = b => {
        if (b.type === 'hud') {
          if (!state.prefs.showHud) return '';
          const hudHtml = q ? P.highlightHtmlText(esc(b.text), q) : esc(b.text);
          return `<div class="nv-hud">${hudHtml}</div>`;
        }
        if (b.type === 'speaker') {
          const spHtml = q ? P.highlightHtmlText(esc(b.text), q) : esc(b.text);
          return `<div class="nv-speaker"><span class="nv-sp-name">${spHtml}</span></div>`;
        }
        if (b.type === 'hr') {
          return `<hr class="nv-hr">`;
        }
        if (b.type === 'illust') {
          if (state.prefs.showImages === false) return '';
          const src = resolveBookImg(book, b.url);
          const maxH = state.prefs.imageSize === 'small' ? '260px' : state.prefs.imageSize === 'full' ? '680px' : '420px';
          const maxW = state.prefs.imageSize === 'full' ? '100%' : state.prefs.imageSize === 'small' ? '72%' : '92%';
          return `<figure class="nv-illust"><img src="${esc(src)}" data-orig="${esc(b.url)}" loading="lazy" alt="${esc(b.alt || '')}" style="max-height:${maxH};max-width:${maxW}">${b.alt ? `<figcaption>${esc(b.alt)}</figcaption>` : ''}</figure>`;
        }
        const curPi = pCounter++;
        const pKey = `${turn.id}:${curPi}`;
        const hl = book.highlights?.[pKey];
        const topSeam = !emittedFirstVisPara ? renderInsertSeamHtml(turn, curPi, 'before') : '';
        emittedFirstVisPara = true;
        const beforeInsHtml = takeInsertedHtml(curPi, 'before');
        const afterInsHtml = takeInsertedHtml(curPi, 'after');
        const bottomSeam = renderInsertSeamHtml(turn, curPi, 'after');

        if (b.type === 'pipe_dlg') {
          const spkNameHtml = q ? P.highlightHtmlText(esc(b.speaker), q) : esc(b.speaker);
          const innerSpoken = P.formatNovelInline(b.text, { highlightDialogue: false, searchQuery: q });
          const spokenHtml = state.prefs.dialogueHl
            ? `<span class="nv-dlg">${innerSpoken}</span>`
            : innerSpoken;
          return topSeam + beforeInsHtml
            + `<p class="nv-p nv-pipe-dlg" data-pkey="${esc(pKey)}" data-speaker="${esc(b.speaker || '')}" ${hl?.color ? `data-hl="${esc(hl.color)}"` : ''}><span class="nv-sp-name">${spkNameHtml}</span><span class="nv-sp-bar">|</span><span class="nv-sp-line">${spokenHtml}</span></p>`
            + (hl?.memo ? `<span class="nv-memo-note" data-pkey="${esc(pKey)}" title="클릭하여 메모 수정">✎ ${esc(hl.memo)}</span>` : '')
            + afterInsHtml + bottomSeam;
        }
        const cls = [
          'nv-p',
          b.isDialogue ? 'is-dialogue' : '',
          b.role === 'user' && state.prefs.userMode === 'subtle' ? 'is-user-subtle' : '',
        ].filter(Boolean).join(' ');
        const formatted = P.formatNovelInline(b.text, { highlightDialogue: state.prefs.dialogueHl, searchQuery: q });
        return topSeam + beforeInsHtml
          + `<p class="${cls}" data-pkey="${esc(pKey)}" data-speaker="${esc(b.speaker || '')}" ${hl?.color ? `data-hl="${esc(hl.color)}"` : ''}>${formatted}</p>`
          + (hl?.memo ? `<span class="nv-memo-note" data-pkey="${esc(pKey)}" title="클릭하여 메모 수정">✎ ${esc(hl.memo)}</span>` : '')
          + afterInsHtml + bottomSeam;
      };

      const turnLabel = turn.prologue ? '프롤로그' : (turn.no ? `${turn.no}턴` : '');
      const showNo = state.prefs.showTurnNo !== false;
      let userSectionHtml = '';

      if (userBlocks.length) {
        const innerUser = userBlocks.map(renderBlock).filter(Boolean).join('');
        if (innerUser) {
          if (state.prefs.userMode === 'card') {
            userSectionHtml = `
              <div class="nv-user-card">
                <div class="nv-user-head">
                  <span class="nv-user-pill">나</span>
                  ${showNo && turnLabel ? `<span>${esc(turnLabel)}</span>` : ''}
                </div>
                ${innerUser}
              </div>
            `;
          } else if (state.prefs.userMode === 'subtle') {
            userSectionHtml = (showNo && turnLabel ? `<div class="turn-divider"><span>${esc(turnLabel)} · 나</span></div>` : '') + innerUser;
          } else {
            userSectionHtml = (showNo && turnLabel && !turn.prologue ? `<div class="turn-divider"><span>${esc(turnLabel)}</span></div>` : '') + innerUser;
          }
        }
      } else if (showNo && turnLabel && !turn.prologue) {
        userSectionHtml = `<div class="turn-divider"><span>${esc(turnLabel)}</span></div>`;
      }

      const replySectionHtml = replyBlocks.map(renderBlock).filter(Boolean).join('');
      const leftoverInsHtml = renderInsertedImageGroupHtml(book, turnIns.filter(it => !usedIns.has(it.id)));
      const turnHtml = userSectionHtml + hiddenCarryIllustHtml + replySectionHtml + leftoverInsHtml;

      if (turnHtml) {
        parts.push(`<section class="novel-turn" data-turn-no="${turn.no ?? ''}">${turnHtml}</section>`);
      }
    }

    if (!parts.length) {
      return `<p style="text-align:center;color:var(--paper-sub);padding:48px 0">표시할 본문이 없어요.</p>`;
    }
    return parts.join('');
  }

  function stickerBelongsToChapter(st, curCh, chapterIdx) {
    if (st.anchorTurnNo != null && curCh?.turns?.length) {
      return curCh.turns.some(t => t.no === st.anchorTurnNo);
    }
    return (st.chapter ?? 0) === chapterIdx;
  }

  function paintReaderStage(book, chapters, { skipRestore = false } = {}) {
    const stage = $('readerStage');
    ensureReaderStageShell();
    const bodyHost = $('readerBodyHost');
    stage.setAttribute('data-paper', state.prefs.paper);
    const curCh = chapters[state.chapterIdx];
    if ($('rdFloatTopBtn')) $('rdFloatTopBtn').hidden = true;

    const drawerHtml = state.drawerOpen
      ? `<div class="ios-sheet-dim" id="drawerDim"></div>` + buildReaderDrawerHtml(book, chapters)
      : '';
    const typoVars = [
      `--novel-font:${fontStackFor(state.prefs.font)}`,
      `--novel-size:${state.prefs.size}px`,
      `--novel-lh:${state.prefs.lineHeight}`,
      `--novel-indent:${state.prefs.indent ? '1em' : '0em'}`,
      `--dlg-bg:${state.prefs.dialogueHl ? 'var(--paper-quote)' : 'transparent'}`,
    ].join(';');

    const chHeader = `
      <header class="novel-chapter-hd">
        <div class="ch-kicker">${esc(book.title)}</div>
        <h2>${esc(curCh.title)}</h2>
        ${curCh.subtitle ? `<div class="ch-sub">${esc(curCh.subtitle)}</div>` : ''}
      </header>
    `;
    const bodyHtml = buildChapterBodyHtml(book, curCh);
    const isPaged = state.prefs.layout === 'paged2' || state.prefs.layout === 'paged1';
    const chStickers = (book.stickers || []).filter(s =>
      stickerBelongsToChapter(s, curCh, state.chapterIdx) &&
      (!isPaged || s.page == null || s.page === state.pagedIndex)
    );

    if (isPaged) {
      const colClass = state.prefs.layout === 'paged2' ? 'two-col' : 'one-col';
      bodyHost.innerHTML = `
        ${drawerHtml}
        <div class="reader-paged-wrap">
          <div class="book-spread ${colClass}" id="stickerCanvasHost">
            <div class="page-nav-zone prev" id="pgPrevZone" title="이전 페이지 (←)"></div>
            <div class="page-nav-zone next" id="pgNextZone" title="다음 페이지 (→)"></div>
            <div class="paged-viewport" id="pagedViewport">
              <div class="paged-columns novel-body" id="pagedCols" style="${typoVars}">
                ${chHeader}
                ${bodyHtml}
              </div>
            </div>
            <div class="sticker-layer" id="readerStickerLayer">${renderPlacedStickersHtml(chStickers)}</div>
            <footer class="paged-footer">
              <div style="display:flex;align-items:center;gap:4px;min-width:0">
                <button class="tbtn" id="btnPrevCh" ${state.chapterIdx <= 0 ? 'disabled' : ''}>‹ 이전 화</button>
                <span style="margin:0 4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(curCh.title)}</span>
                <button class="tbtn" id="btnNextCh" ${state.chapterIdx >= chapters.length - 1 ? 'disabled' : ''}>다음 화 ›</button>
              </div>
              <div style="display:flex;align-items:center;gap:6px;flex:none">
                <button class="tbtn" id="btnPrevPg" aria-label="이전 쪽">◀</button>
                <span class="num" id="pgCounter">1 / 1쪽</span>
                <button class="tbtn" id="btnNextPg" aria-label="다음 쪽">▶</button>
              </div>
            </footer>
          </div>
        </div>
      `;
      if (pagedResizeObserver) { try { pagedResizeObserver.disconnect(); } catch (_) {} pagedResizeObserver = null; }
      requestAnimationFrame(() => {
        updatePagedMetrics(chapters);
        applyPendingReaderRestore(book, chapters, skipRestore);
        recordCurrentReaderProgress(book, chapters);
        const vp = $('pagedViewport');
        if (vp && typeof ResizeObserver === 'function') {
          pagedResizeObserver = new ResizeObserver(() => updatePagedMetrics(chapters));
          pagedResizeObserver.observe(vp);
        }
        document.fonts?.ready?.then(() => updatePagedMetrics(chapters)).catch(() => {});
      });
    } else {
      bodyHost.innerHTML = `
        ${drawerHtml}
        <div class="reader-scroll-wrap" id="readerScrollWrap">
          <article class="novel-paper" id="stickerCanvasHost">
            <div class="sticker-layer" id="readerStickerLayer">${renderPlacedStickersHtml(chStickers)}</div>
            <div class="novel-body" id="novelBody" style="${typoVars}">
              ${chHeader}
              ${bodyHtml}
            </div>
            <footer style="display:flex;justify-content:space-between;align-items:center;margin-top:48px;padding-top:20px;border-top:1px solid var(--paper-line)">
              <button class="btn big" id="btnPrevCh" ${state.chapterIdx <= 0 ? 'disabled' : ''}>‹ 이전 화</button>
              <span class="sub small">${state.chapterIdx + 1} / ${chapters.length}화</span>
              <button class="btn primary big" id="btnNextCh" ${state.chapterIdx >= chapters.length - 1 ? 'disabled' : ''}>다음 화 ›</button>
            </footer>
          </article>
        </div>
      `;
      requestAnimationFrame(() => {
        applyPendingReaderRestore(book, chapters, skipRestore);
        recordCurrentReaderProgress(book, chapters);
      });
    }

    bindReaderInteractions(book, chapters);
  }

  function applyPendingReaderRestore(book, chapters, skipRestore = false) {
    if (skipRestore || !state.pendingRestore) return;
    const restore = state.pendingRestore;
    state.pendingRestore = null;
    const bodyHost = $('readerBodyHost');
    if (!bodyHost) return;

    if (restore.pKey) {
      const sel = CSS.escape ? `[data-pkey="${CSS.escape(restore.pKey)}"]` : `[data-pkey="${restore.pKey}"]`;
      const el = bodyHost.querySelector(sel);
      if (el) focusReaderElement(el, chapters, { flashClass: restore.flash ? 'jump-flash' : '', smooth: false });
      return;
    }
    if (restore.turnNo != null) {
      const el = bodyHost.querySelector(`.novel-turn[data-turn-no="${restore.turnNo}"]`);
      if (el) focusReaderElement(el, chapters, { flashClass: restore.flash ? 'jump-flash' : '', smooth: false });
      return;
    }
    if (restore.scrollRatio > 0 && $('readerScrollWrap')) {
      const wrap = $('readerScrollWrap');
      const maxScroll = Math.max(0, wrap.scrollHeight - wrap.clientHeight);
      if (maxScroll > 0) {
        const prevBehavior = wrap.style.scrollBehavior;
        wrap.style.scrollBehavior = 'auto';
        wrap.scrollTop = Math.round(maxScroll * restore.scrollRatio);
        wrap.style.scrollBehavior = prevBehavior;
      }
    }
  }

  function updatePagedMetrics(chapters, { animate = false } = {}) {
    const vp = $('pagedViewport');
    const cols = $('pagedCols');
    const spread = $('stickerCanvasHost');
    if (!vp || !cols || !spread) return;

    const rawVw = Math.floor(vp.clientWidth);
    const rawVh = Math.floor(vp.clientHeight);
    if (rawVw < 40 || rawVh < 40) return;

    // 좁은 모바일 세로 화면(뷰포트 560px 미만)에서는 양면 책장도 자동으로 한 페이지 단면 책장으로 깔끔하게 표시
    const wantTwo = state.prefs.layout === 'paged2' && rawVw >= 560;
    spread.classList.toggle('two-col', wantTwo);
    spread.classList.toggle('one-col', !wantTwo);

    const vw = Math.floor(vp.clientWidth);
    const vh = Math.floor(vp.clientHeight);
    const gap = wantTwo ? 72 : 64;
    const evenVw = wantTwo ? (vw - (vw % 2)) : vw;
    const colW = wantTwo ? Math.max(140, (evenVw - gap) / 2) : Math.max(140, evenVw);

    cols.style.transition = animate ? 'transform .22s cubic-bezier(.22, .85, .28, 1)' : 'none';
    cols.style.width = `${evenVw}px`;
    cols.style.height = `${vh}px`;
    cols.style.maxWidth = 'none';
    cols.style.margin = '0';
    cols.style.columnCount = wantTwo ? '2' : '1';
    cols.style.columnWidth = `${colW}px`;
    cols.style.columnGap = `${gap}px`;

    const colPitch = colW + gap;
    const totalCols = Math.max(1, Math.round((cols.scrollWidth + gap) / colPitch));
    const total = wantTwo ? Math.max(1, Math.ceil(totalCols / 2)) : totalCols;
    const step = wantTwo ? (colPitch * 2) : colPitch;

    currentPageStep = step;
    state.pagedTotal = total;
    if (state.pagedIndex >= total) state.pagedIndex = total - 1;
    if (state.pagedIndex < 0) state.pagedIndex = 0;
    cols.style.transform = `translate3d(${-state.pagedIndex * step}px, 0, 0)`;
    if ($('pgCounter')) $('pgCounter').textContent = `${state.pagedIndex + 1} / ${total}쪽`;
  }

  function refreshPagedStickers() {
    const book = state.books.find(b => b.id === state.readingBookId);
    const layer = $('readerStickerLayer');
    const host = $('stickerCanvasHost');
    if (!book || !layer || !host) return;
    const chapters = P.splitBookChapters(book, state.prefs.turnsPerChapter);
    const curCh = chapters[state.chapterIdx];
    const chStickers = (book.stickers || []).filter(s =>
      stickerBelongsToChapter(s, curCh, state.chapterIdx) &&
      (s.page == null || s.page === state.pagedIndex)
    );
    layer.innerHTML = renderPlacedStickersHtml(chStickers);
    bindStickerLayer(layer, host, book.stickers, async () => { await S.saveBook(book); });
  }

  function turnPage(delta, chapters) {
    const book = state.books.find(b => b.id === state.readingBookId);
    const next = state.pagedIndex + delta;
    if (next < 0) {
      if (state.chapterIdx > 0) {
        state.chapterIdx--;
        state.pagedIndex = 9999;
        renderReader();
      }
      return;
    }
    if (next >= state.pagedTotal) {
      if (state.chapterIdx < chapters.length - 1) {
        state.chapterIdx++;
        state.pagedIndex = 0;
        renderReader();
      }
      return;
    }
    state.pagedIndex = next;
    updatePagedMetrics(chapters, { animate: true });
    refreshPagedStickers();
    if (book) recordCurrentReaderProgress(book, chapters);
  }

  function jumpToTurnInBook(book, chapters, targetTurnNo) {
    const num = Math.floor(Number(targetTurnNo));
    if (!Number.isFinite(num) || num < 0) {
      showToast('이동할 턴 번호(숫자)를 입력해 주세요!');
      return;
    }
    let chIdx = chapters.findIndex(c => c.turns.some(t => t.no === num));
    if (chIdx < 0) {
      chIdx = chapters.findIndex(c => (c.firstTurnNo ?? 0) <= num && num <= (c.lastTurnNo ?? 0));
    }
    if (chIdx < 0) {
      const minNo = book.stats?.firstTurnNo || 1;
      const maxNo = book.stats?.lastTurnNo || book.turns.length;
      showToast(`이 책에는 ${minNo} ~ ${maxNo}턴이 들어 있어요.`);
      return;
    }
    state.chapterIdx = chIdx;
    state.pagedIndex = 0;
    if (isMobileViewport()) state.drawerOpen = false;
    state.pendingRestore = { turnNo: num, flash: true };
    renderReader();
  }

  function jumpToPKeyInBook(book, chapters, pKey) {
    if (!pKey) return;
    const turnId = String(pKey).split(':')[0];
    const chIdx = chapters.findIndex(c => c.turns.some(t => t.id === turnId));
    if (chIdx < 0) return;
    state.chapterIdx = chIdx;
    state.pagedIndex = 0;
    if (isMobileViewport()) state.drawerOpen = false;
    state.pendingRestore = { pKey, flash: true };
    renderReader();
  }

  function buildReaderDrawerHtml(book, chapters) {
    const hls = Object.entries(book.highlights || {});
    const mems = book.memories || [];
    const curUnit = Number(state.prefs.turnsPerChapter) || 20;
    const minNo = book.stats?.firstTurnNo || 1;
    const maxNo = book.stats?.lastTurnNo || book.stats?.turnCount || 1;
    const colMap = { yellow: '#ffe066', pink: '#ff9ebb', mint: '#7ce0b8', purple: '#c8a2ff', blue: '#85c1ff' };
    let toolsHtml = '';
    let listHtml = '';

    if (state.drawerTab === 'toc') {
      toolsHtml = `
        <div class="toc-tools">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
            <span class="small sub" style="font-weight:600">1화당 턴 수 (턴 기준 분기)</span>
            <span class="small sub num">총 ${book.stats?.turnCount || 0}턴</span>
          </div>
          <div class="seg" id="tocUnitSeg" style="display:flex;width:100%">
            <button type="button" style="flex:1" data-u="10" class="${curUnit === 10 ? 'on' : ''}">10턴</button>
            <button type="button" style="flex:1" data-u="20" class="${curUnit === 20 ? 'on' : ''}">20턴</button>
            <button type="button" style="flex:1" data-u="50" class="${curUnit === 50 ? 'on' : ''}">50턴</button>
            <button type="button" style="flex:1" data-u="100" class="${curUnit === 100 ? 'on' : ''}">100턴</button>
            <button type="button" style="flex:1" data-u="9999" class="${curUnit >= 9999 ? 'on' : ''}">통째로</button>
          </div>
          <form class="toc-jump-form" id="tocTurnJumpForm">
            <input class="inp" id="tocTurnJumpInp" type="number" min="0" placeholder="턴 이동 (${minNo}~${maxNo}턴)">
            <button type="submit" class="btn primary small">이동</button>
          </form>
        </div>
      `;
      listHtml = chapters.map((c, i) => `
        <button class="toc-item ${i === state.chapterIdx ? 'on' : ''}" data-go-ch="${i}">
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.title)} <span class="sub small">${esc(c.subtitle)}</span></span>
        </button>
      `).join('');
    } else if (state.drawerTab === 'hl') {
      listHtml = hls.length ? hls.map(([k, v]) => `
        <div class="group" style="margin-bottom:8px;padding:9px 11px;cursor:pointer;position:relative;border-left:3px solid ${colMap[v.color] || colMap.yellow}" data-hl-jump="${esc(k)}">
          <div class="small" style="display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;line-height:1.45;padding-right:18px">${esc(v.text || '')}</div>
          ${v.memo ? `<div class="small sub" style="margin-top:4px">✎ ${esc(v.memo)}</div>` : ''}
          <button type="button" class="tbtn icon small" data-hl-del="${esc(k)}" title="형광펜 지우기" style="position:absolute;top:4px;right:4px;min-width:22px;min-height:22px;padding:2px">✕</button>
        </div>
      `).join('') : `<p class="sub small" style="padding:18px;text-align:center">본문 문단을 클릭하면 형광펜과 메모를 남길 수 있어요.</p>`;
    } else {
      listHtml = `
        ${book.userNote ? `<div class="group" style="padding:10px 12px;margin-bottom:10px"><div style="font-weight:600;margin-bottom:4px" class="small">유저노트</div><div class="small sub" style="white-space:pre-wrap">${esc(book.userNote)}</div></div>` : ''}
        ${mems.length ? mems.map(m => `<div class="group" style="padding:9px 11px;margin-bottom:7px">${m.title ? `<div class="small" style="font-weight:600">${esc(m.title)}</div>` : ''}<div class="small sub">${esc(m.summary || '')}</div></div>`).join('') : `<p class="sub small" style="padding:18px;text-align:center">저장된 장기기억이 없어요.</p>`}
      `;
    }

    return `
      <aside class="reader-drawer" id="readerDrawer">
        <div class="drawer-tabs">
          <div class="seg" style="width:100%">
            <button type="button" style="flex:1" data-dtab="toc" class="${state.drawerTab === 'toc' ? 'on' : ''}">목차(${chapters.length}화)</button>
            <button type="button" style="flex:1" data-dtab="hl" class="${state.drawerTab === 'hl' ? 'on' : ''}">형광펜(${hls.length})</button>
            <button type="button" style="flex:1" data-dtab="mem" class="${state.drawerTab === 'mem' ? 'on' : ''}">기억</button>
          </div>
        </div>
        ${toolsHtml}
        <div class="drawer-list">${listHtml}</div>
      </aside>
    `;
  }

  function bindReaderInteractions(book, chapters) {
    const prevCh = $('btnPrevCh'), nextCh = $('btnNextCh');
    if (prevCh) prevCh.onclick = () => { if (state.chapterIdx > 0) { state.chapterIdx--; state.pagedIndex = 0; state.pendingRestore = null; renderReader(); } };
    if (nextCh) nextCh.onclick = () => { if (state.chapterIdx < chapters.length - 1) { state.chapterIdx++; state.pagedIndex = 0; state.pendingRestore = null; renderReader(); } };

    if ($('btnPrevPg')) $('btnPrevPg').onclick = () => turnPage(-1, chapters);
    if ($('btnNextPg')) $('btnNextPg').onclick = () => turnPage(1, chapters);
    if ($('pgPrevZone')) $('pgPrevZone').onclick = () => turnPage(-1, chapters);
    if ($('pgNextZone')) $('pgNextZone').onclick = () => turnPage(1, chapters);

    // 스크롤 리더 실시간 진도 기록 & 맨 위로 버튼 표시
    const scrollWrap = $('readerScrollWrap');
    if (scrollWrap) {
      let scrollRaf = 0;
      scrollWrap.addEventListener('scroll', () => {
        if (scrollRaf) return;
        scrollRaf = requestAnimationFrame(() => {
          scrollRaf = 0;
          recordCurrentReaderProgress(book, chapters);
        });
      }, { passive: true });
    }

    // 모바일/태블릿 책장 모드 손가락 좌우 스와이프 넘기기 + 삽화 로드 시 쪽수 재계산
    const vp = $('pagedViewport');
    if (vp) {
      let sx = 0, sy = 0, swiping = false;
      vp.addEventListener('touchstart', e => {
        if (state.selectedStickerId || e.touches.length !== 1) return;
        sx = e.touches[0].clientX;
        sy = e.touches[0].clientY;
        swiping = true;
      }, { passive: true });
      vp.addEventListener('touchend', e => {
        if (!swiping || state.selectedStickerId) return;
        swiping = false;
        const t = e.changedTouches?.[0];
        if (!t) return;
        const dx = t.clientX - sx, dy = t.clientY - sy;
        if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          turnPage(dx < 0 ? 1 : -1, chapters);
        }
      }, { passive: true });
      vp.querySelectorAll('img').forEach(im => {
        if (!im.complete) im.addEventListener('load', () => updatePagedMetrics(chapters), { once: true });
      });
    }

    if ($('btnDismissPartial')) {
      $('btnDismissPartial').onclick = async () => {
        book.dismissedPartialNotice = true;
        await S.saveBook(book);
        renderReader();
      };
    }
    if ($('btnRenumberFromOne')) {
      $('btnRenumberFromOne').onclick = async () => {
        const renum = P.finalizeBook({ ...book, preserveTurnNumbers: false, forceRenumberFromOne: true, truncatedStartTurn: 0, isRelativeRecent: false });
        renum.dismissedPartialNotice = true;
        Object.assign(book, renum);
        await S.saveBook(book);
        showToast('이 책의 턴 번호를 1턴부터 순서대로 다시 매겼어요!');
        renderReader();
      };
    }

    if ($('drawerDim')) $('drawerDim').onclick = () => { state.drawerOpen = false; renderReader(); };
    const drawer = $('readerDrawer');
    if (drawer) {
      drawer.querySelectorAll('[data-dtab]').forEach(b => b.onclick = () => { state.drawerTab = b.dataset.dtab; renderReader(); });
      if ($('tocUnitSeg')) {
        $('tocUnitSeg').onclick = async e => {
          const u = Number(e.target.closest('button')?.dataset?.u);
          if (!u) return;
          const curFirstTurn = book.progress?.turnNo || chapters[state.chapterIdx]?.turns?.[0]?.no || 1;
          state.prefs.turnsPerChapter = u;
          await savePrefs();
          const nextChs = P.splitBookChapters(book, u);
          const nextIdx = nextChs.findIndex(c => c.turns.some(t => t.no === curFirstTurn));
          state.chapterIdx = Math.max(0, nextIdx);
          state.pagedIndex = 0;
          state.pendingRestore = { turnNo: curFirstTurn, flash: false };
          renderReader();
        };
      }
      if ($('tocTurnJumpForm')) {
        $('tocTurnJumpForm').onsubmit = e => {
          e.preventDefault();
          jumpToTurnInBook(book, chapters, $('tocTurnJumpInp')?.value);
        };
      }
      drawer.querySelectorAll('[data-go-ch]').forEach(b => b.onclick = () => {
        state.chapterIdx = Number(b.dataset.goCh);
        state.pagedIndex = 0;
        state.pendingRestore = null;
        if (isMobileViewport()) state.drawerOpen = false;
        renderReader();
      });
      drawer.querySelectorAll('[data-hl-jump]').forEach(el => el.onclick = e => {
        if (e.target.closest('[data-hl-del]')) return;
        jumpToPKeyInBook(book, chapters, el.dataset.hlJump);
      });
      drawer.querySelectorAll('[data-hl-del]').forEach(btn => btn.onclick = async e => {
        e.stopPropagation();
        const k = btn.dataset.hlDel;
        if (book.highlights && k in book.highlights) {
          delete book.highlights[k];
          await S.saveBook(book);
          updateSidebarCounts();
          renderReader();
        }
      });
    }

    // 문단 클릭 -> 스티커 편집 중이었으면 내려놓기만 하고 형광펜 창은 띄우지 않음
    const bodyHost = $('readerBodyHost');
    bodyHost.querySelectorAll('.nv-p[data-pkey]').forEach(pEl => {
      pEl.addEventListener('click', e => {
        if (state.selectedStickerId || Date.now() - lastStickerDeselectAt < 420) {
          deselectAllStickers();
          e.stopPropagation();
          return;
        }
        e.stopPropagation();
        openHighlightPopover(book, pEl, e.clientX, e.clientY);
      });
    });

    // 메모 줄(✎ ...) 직접 클릭 시 바로 메모 수정 창 열기
    bodyHost.querySelectorAll('.nv-memo-note[data-pkey]').forEach(memoEl => {
      memoEl.addEventListener('click', e => {
        if (state.selectedStickerId || Date.now() - lastStickerDeselectAt < 420) {
          deselectAllStickers();
          e.stopPropagation();
          return;
        }
        e.stopPropagation();
        const pKey = memoEl.dataset.pkey;
        const pEl = bodyHost.querySelector(CSS.escape ? `.nv-p[data-pkey="${CSS.escape(pKey)}"]` : `.nv-p[data-pkey="${pKey}"]`);
        if (pEl) openHighlightPopover(book, pEl, e.clientX, e.clientY, { openMemoImmediately: true });
      });
    });

    // 문단 사이 노션식 [+ 여기에 삽화 넣기] 슬롯 바인딩
    bodyHost.querySelectorAll('.nv-insert-seam').forEach(seamEl => {
      const getAnchor = () => ({
        turnId: seamEl.dataset.seamTid,
        turnNo: seamEl.dataset.seamTno !== '' ? Number(seamEl.dataset.seamTno) : null,
        pIdx: Number(seamEl.dataset.seamPidx) || 0,
        pos: seamEl.dataset.seamPos || 'after',
      });
      seamEl.addEventListener('mouseenter', () => {
        lastActiveInlineTarget = getAnchor();
      });
      const btn = seamEl.querySelector('.nv-seam-btn');
      if (btn) {
        btn.addEventListener('click', e => {
          e.stopPropagation();
          triggerInlineImagePicker(getAnchor());
        });
      }
    });

    // 끼워 넣은 본문 삽화 컨트롤(위/아래 이동 · 옆에 추가 · 2열/1열 · 크기 · 캡션 · 삭제)
    const openInlineCaptionEditor = insId => {
      const ins = (book.insertedImages || []).find(x => x.id === insId);
      const capBox = $(`insCapBox_${insId}`);
      if (!ins || !capBox) return;
      capBox.innerHTML = `
        <div style="display:inline-flex;align-items:center;gap:5px;margin-top:6px;max-width:100%">
          <input class="inp small" id="insCapInp_${esc(insId)}" value="${esc(ins.caption || '')}" placeholder="삽화 설명(캡션) 입력… (비우면 숨김)" style="width:min(280px,68vw);font-family:var(--font)">
          <button type="button" class="btn primary small" id="insCapSave_${esc(insId)}">저장</button>
          <button type="button" class="btn small" id="insCapCancel_${esc(insId)}">취소</button>
        </div>
      `;
      const inp = $(`insCapInp_${insId}`);
      inp?.focus();
      const saveCap = async () => {
        ins.caption = inp.value.trim();
        await S.saveBook(book);
        preserveReaderPositionAndRender();
      };
      $(`insCapSave_${insId}`).onclick = e => { e.stopPropagation(); saveCap(); };
      $(`insCapCancel_${insId}`).onclick = e => { e.stopPropagation(); preserveReaderPositionAndRender(); };
      inp.onclick = e => e.stopPropagation();
      inp.onkeydown = e => {
        e.stopPropagation();
        if (e.key === 'Enter') saveCap();
        if (e.key === 'Escape') preserveReaderPositionAndRender();
      };
    };

    bodyHost.querySelectorAll('.nv-illust.is-user-illust').forEach(figEl => {
      const insId = figEl.dataset.insId;
      const ins = (book.insertedImages || []).find(x => x.id === insId);
      if (!ins) return;
      figEl.querySelectorAll('[data-ins-act]').forEach(btn => {
        btn.addEventListener('click', async e => {
          e.stopPropagation();
          const act = btn.dataset.insAct;
          const curCh = chapters[state.chapterIdx];
          if (act === 'up') return moveInsertedImage(book, curCh, insId, -1);
          if (act === 'down') return moveInsertedImage(book, curCh, insId, 1);
          if (act === 'add') return triggerInlineImagePicker({ turnId: ins.turnId, turnNo: ins.turnNo, pIdx: ins.pIdx ?? 0, pos: ins.pos || 'after' });
          if (act === 'layout') {
            const sibs = (book.insertedImages || []).filter(x => x.turnId === ins.turnId && (x.pIdx ?? 0) === (ins.pIdx ?? 0) && (x.pos || 'after') === (ins.pos || 'after'));
            const nextLayout = sibs[0]?.layout === 'stack' ? 'grid' : 'stack';
            sibs.forEach(s => { s.layout = nextLayout; });
            await S.saveBook(book);
            return preserveReaderPositionAndRender();
          }
          if (act === 'cycleSize') {
            const cur = ins.size || state.prefs.imageSize || 'medium';
            ins.size = cur === 'small' ? 'medium' : cur === 'full' ? 'small' : 'full';
            await S.saveBook(book);
            return preserveReaderPositionAndRender();
          }
          if (act === 'caption') return openInlineCaptionEditor(insId);
          if (act === 'del') return deleteInsertedImage(book, insId);
        });
      });
    });

    bodyHost.querySelectorAll('[data-ins-cap]').forEach(capEl => {
      capEl.addEventListener('click', e => {
        e.stopPropagation();
        openInlineCaptionEditor(capEl.dataset.insCap);
      });
    });

    // 삽화 클릭 -> 스티커 편집 중이었으면 내려놓기만 하고 확대 창은 띄우지 않음
    bodyHost.querySelectorAll('.nv-illust img').forEach(img => {
      img.addEventListener('click', e => {
        if (state.selectedStickerId || Date.now() - lastStickerDeselectAt < 420) {
          deselectAllStickers();
          e.stopPropagation();
          return;
        }
        e.stopPropagation();
        openImageLightbox(book, img.src, img.dataset.orig || img.src, img.dataset.insId || null);
      });
    });

    // 페이지 스티커 드래그/회전/크기
    bindStickerLayer($('readerStickerLayer'), $('stickerCanvasHost'), book.stickers, async () => {
      await S.saveBook(book);
    });
  }

  // ---------- 형광펜 · 메모 · 발췌 팝오버 ----------
  function openHighlightPopover(book, pEl, cx, cy, { openMemoImmediately = false } = {}) {
    // 열려 있던 Aa 조판 또는 다꾸 스티커 상태 정리 (바깥 클릭 닫힘 먹통 방지)
    state.aaOpen = false;
    state.stickerTrayOpen = false;
    $('btnRdAa')?.classList.remove('on');
    $('btnRdSticker')?.classList.remove('on');

    const pKey = pEl.dataset.pkey;
    lastActiveInlineTarget = parsePKeyAnchor(book, pKey, 'after');
    const speaker = pEl.dataset.speaker || '';
    const plain = pEl.innerText.trim();
    let selectedQuote = '';
    try {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && pEl.contains(sel.anchorNode)) {
        const s = sel.toString().trim();
        if (s) selectedQuote = s;
      }
    } catch (_) {}
    const excerptText = selectedQuote || plain;
    const cur = book.highlights?.[pKey] || null;
    const host = $('popoverHost');

    let anchorY = cy;
    try {
      const sel = window.getSelection();
      if (selectedQuote && sel && sel.rangeCount) {
        const r = sel.getRangeAt(0).getBoundingClientRect();
        if (r.top > 0) anchorY = r.top;
      }
    } catch (_) {}

    const initTop = Math.max(56, Math.min(window.innerHeight - 90, anchorY - 50));
    const initLeft = Math.max(12, Math.min(window.innerWidth - 360, cx - 160));

    host.innerHTML = `
      <div class="hl-popover" id="hlPop" style="top:${initTop}px;left:${initLeft}px">
        <button type="button" class="hl-dot" data-col="yellow" style="background:#ffe066" title="노랑 형광펜"></button>
        <button type="button" class="hl-dot" data-col="pink" style="background:#ff9ebb" title="분홍 형광펜"></button>
        <button type="button" class="hl-dot" data-col="mint" style="background:#7ce0b8" title="민트 형광펜"></button>
        <button type="button" class="hl-dot" data-col="purple" style="background:#c8a2ff" title="라벤더 형광펜"></button>
        <button type="button" class="hl-dot" data-col="blue" style="background:#85c1ff" title="하늘 형광펜"></button>
        ${cur ? `<button type="button" class="tbtn small" id="hlClear" title="형광펜 지우기">✕</button>` : ''}
        <span style="width:1px;height:16px;background:var(--sep-strong)"></span>
        <button type="button" class="tbtn small" id="hlCopyBtn" title="${selectedQuote ? '드래그한 문장 복사' : '문단 복사'}">복사</button>
        <button type="button" class="tbtn small" id="hlMemoBtn">✎ 메모</button>
        <button type="button" class="tbtn small" id="hlIllustBtn" title="이 문단 아래에 내 이미지(삽화) 끼워 넣기 · Ctrl+V 붙여넣기도 가능">🖼️ 삽화</button>
        <button type="button" class="tbtn small" id="hlQuoteBtn" title="${selectedQuote ? '드래그한 문장으로 발췌 카드 만들기' : '발췌 카드 만들기'}">🎴 카드</button>
        <button type="button" class="tbtn small" id="hlDiaryBtn" title="오늘 다이어리에 이 문장 담기">📅 일기</button>
      </div>
    `;

    const pop = $('hlPop');
    pop.onclick = e => e.stopPropagation();
    pop.querySelectorAll('button').forEach(b => {
      b.addEventListener('mousedown', e => {
        if (b.tagName === 'BUTTON') e.preventDefault();
      });
    });

    // 실제 팝오버 크기를 재서 오른쪽/아래쪽 화면 밖으로 잘리지 않게 보정
    requestAnimationFrame(() => {
      if (!pop.isConnected) return;
      const pr = pop.getBoundingClientRect();
      const clampedLeft = Math.max(10, Math.min(window.innerWidth - pr.width - 10, initLeft));
      const clampedTop = Math.max(54, Math.min(window.innerHeight - pr.height - 12, initTop));
      pop.style.left = `${clampedLeft}px`;
      pop.style.top = `${clampedTop}px`;
    });

    pop.querySelectorAll('[data-col]').forEach(btn => {
      btn.onclick = async () => {
        if (!book.highlights) book.highlights = {};
        book.highlights[pKey] = {
          ...(book.highlights[pKey] || {}),
          color: btn.dataset.col,
          text: plain,
          speaker,
          createdAt: new Date().toISOString(),
        };
        pEl.setAttribute('data-hl', btn.dataset.col);
        await S.saveBook(book);
        updateSidebarCounts();
        host.innerHTML = '';
      };
    });

    if ($('hlClear')) {
      $('hlClear').onclick = async () => {
        delete book.highlights[pKey];
        pEl.removeAttribute('data-hl');
        await S.saveBook(book);
        updateSidebarCounts();
        host.innerHTML = '';
        renderReader();
      };
    }

    $('hlCopyBtn').onclick = async () => {
      try {
        await navigator.clipboard.writeText(excerptText);
        showToast(selectedQuote ? '선택한 문장을 복사했어요!' : '문단을 클립보드에 복사했어요!');
      } catch (_) {}
      host.innerHTML = '';
    };

    const showMemoEditor = () => {
      const prevMemo = cur?.memo || '';
      pop.innerHTML = `
        <input class="inp" id="hlMemoInp" placeholder="여백 감상 메모 적기…" value="${esc(prevMemo)}" style="width:206px">
        <button type="button" class="btn primary small" id="hlMemoSave">저장</button>
        <button type="button" class="btn small" id="hlMemoCancel">취소</button>
      `;
      const inp = $('hlMemoInp');
      inp.focus();
      const saveFn = async () => {
        if (!book.highlights) book.highlights = {};
        const nextMemo = inp.value.trim();
        if (!nextMemo && !cur?.color) {
          delete book.highlights[pKey];
        } else {
          book.highlights[pKey] = {
            color: cur?.color || 'yellow',
            memo: nextMemo,
            text: plain,
            speaker,
            createdAt: cur?.createdAt || new Date().toISOString(),
          };
        }
        await S.saveBook(book);
        updateSidebarCounts();
        host.innerHTML = '';
        renderReader();
      };
      $('hlMemoSave').onclick = saveFn;
      $('hlMemoCancel').onclick = () => { host.innerHTML = ''; };
      inp.onkeydown = e => {
        if (e.key === 'Enter') saveFn();
        if (e.key === 'Escape') { e.stopPropagation(); host.innerHTML = ''; }
      };
    };

    $('hlMemoBtn').onclick = showMemoEditor;
    if ($('hlIllustBtn')) {
      $('hlIllustBtn').onclick = () => {
        const anchor = parsePKeyAnchor(book, pKey, 'after');
        host.innerHTML = '';
        triggerInlineImagePicker(anchor);
      };
    }
    if (openMemoImmediately) {
      showMemoEditor();
      return;
    }

    $('hlQuoteBtn').onclick = () => {
      state.quoteDraft = {
        ...state.quoteDraft,
        quote: excerptText,
        speaker: speaker || '',
        bookTitle: book.title,
        dateLabel: fmtDotDate(new Date()),
      };
      scheduleQuoteDraftSave();
      host.innerHTML = '';
      setNav('quoteStudio');
    };

    $('hlDiaryBtn').onclick = async () => {
      const today = fmtYmd(new Date());
      const entry = state.diaryMap.get(today) || createEmptyDiary(today);
      if (!entry.bookIds.includes(book.id)) entry.bookIds.push(book.id);
      entry.quotes.push({ bookId: book.id, bookTitle: book.title, speaker, text: excerptText.slice(0, 320) });
      state.diaryMap.set(today, entry);
      await S.saveDiaryEntry(entry);
      updateSidebarCounts();
      host.innerHTML = '';
      showToast('오늘의 플레이 다이어리에 문장을 스크랩했어요!');
    };
  }

  // ---------- 조판 설정 팝오버 (Aa) & 리더 더보기 메뉴 (⋯) ----------
  function toggleReaderMorePopover(book) {
    const willOpen = !state.rdMoreOpen;
    closePopovers();
    if (!willOpen) return;
    state.rdMoreOpen = true;
    $('btnRdMore')?.classList.add('on');
    $('popoverHost').innerHTML = `
      <div class="rd-more-popover" id="rdMorePop">
        <button type="button" class="rd-menu-item" id="rdMenuCover">
          <span>표지 · 도서 정보 꾸미기</span>
        </button>
        <button type="button" class="rd-menu-item" id="rdMenuHtml">
          <span>단독 소장본 (.html) 저장</span>
        </button>
        <button type="button" class="rd-menu-item" id="rdMenuTxt">
          <span>대화 로그 (.txt) 저장</span>
        </button>
        <button type="button" class="rd-menu-item" id="rdMenuMd">
          <span>마크다운 로그 (.md) 저장</span>
        </button>
        <button type="button" class="rd-menu-item" id="rdMenuQr">
          <span>기기 전송 (암호화 QR)</span>
        </button>
        <div class="rd-menu-sep"></div>
        <button type="button" class="rd-menu-item" id="rdMenuDetail">
          <span>삽화 박제 · 진도 · 도서 관리…</span>
        </button>
      </div>
    `;
    $('rdMorePop').onclick = e => e.stopPropagation();
    $('rdMenuCover').onclick = () => { closePopovers(); openCoverStudio(book); };
    $('rdMenuHtml').onclick = () => { closePopovers(); openStandaloneExportSheet(book); };
    $('rdMenuTxt').onclick = () => {
      closePopovers();
      const blob = X.buildBookTxtLog(book, { includeMeta: true, includeUser: state.prefs.userMode !== 'hide' });
      S.downloadBlob(blob, `${S.fileSafeName(book.title)}_전체${book.stats?.turnCount || 0}턴.txt`);
      showToast('TXT 대화 로그 파일을 저장했어요!');
    };
    $('rdMenuMd').onclick = () => {
      closePopovers();
      const blob = X.buildBookMdLog(book, { includeMeta: true, includeUser: state.prefs.userMode !== 'hide' });
      S.downloadBlob(blob, `${S.fileSafeName(book.title)}_전체${book.stats?.turnCount || 0}턴.md`);
      showToast('Markdown(.md) 대화 로그 파일을 저장했어요!');
    };
    $('rdMenuQr').onclick = () => { closePopovers(); openQrSyncSheet({ mode: 'send', singleBook: book }); };
    $('rdMenuDetail').onclick = () => { closePopovers(); openBookDetailSheet(book); };
  }

  function toggleAaPopover() {
    const willOpen = !state.aaOpen;
    closePopovers();
    if (!willOpen) { renderReader(); return; }
    state.aaOpen = true;
    paintAaPopover();
  }

  function paintAaPopover() {
    const p = state.prefs;
    $('popoverHost').innerHTML = `
      <div class="aa-popover" id="aaPop">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:2px 0 8px;border-bottom:.5px solid var(--sep);margin-bottom:2px">
          <strong style="font-size:13px">글자 · 책장 조판 설정</strong>
          <button type="button" class="btn small" id="aaCloseBtn">완료</button>
        </div>
        <div class="aa-row">
          <span class="small sub">보기 방식</span>
          <div class="seg" id="aaLayout">
            <button type="button" data-v="scroll" class="${p.layout === 'scroll' ? 'on' : ''}">스크롤</button>
            <button type="button" data-v="paged2" class="${p.layout === 'paged2' ? 'on' : ''}">양면 책장</button>
            <button type="button" data-v="paged1" class="${p.layout === 'paged1' ? 'on' : ''}">단면 책장</button>
          </div>
        </div>
        <div class="aa-row">
          <span class="small sub">종이 색</span>
          <div class="paper-chips" id="aaPaper">
            <button type="button" class="paper-chip ${p.paper === 'white' ? 'on' : ''}" data-p="white" style="background:#ffffff" title="맥 화이트"></button>
            <button type="button" class="paper-chip ${p.paper === 'cream' ? 'on' : ''}" data-p="cream" style="background:#fbf8f1" title="따뜻한 미색 종이"></button>
            <button type="button" class="paper-chip ${p.paper === 'sepia' ? 'on' : ''}" data-p="sepia" style="background:#f3ead8" title="세피아"></button>
            <button type="button" class="paper-chip ${p.paper === 'dark' ? 'on' : ''}" data-p="dark" style="background:#242427" title="맥 다크"></button>
            <button type="button" class="paper-chip ${p.paper === 'oled' ? 'on' : ''}" data-p="oled" style="background:#0f0f10" title="칠흑 밤독서"></button>
          </div>
        </div>
        <div class="aa-row">
          <span class="small sub">글꼴</span>
          <select class="inp" id="aaFont">
            <option value="serif" ${p.font === 'serif' ? 'selected' : ''}>고운바탕 (웹소설 명조)</option>
            <option value="noto" ${p.font === 'noto' ? 'selected' : ''}>본명조 (Noto Serif)</option>
            <option value="sans" ${p.font === 'sans' ? 'selected' : ''}>프리텐다드 (깔끔 고딕)</option>
            <option value="system" ${p.font === 'system' ? 'selected' : ''}>애플 · 시스템 기본</option>
          </select>
        </div>
        <div class="aa-row">
          <span class="small sub">글자 크기</span>
          <div style="display:flex;align-items:center;gap:8px">
            <button type="button" class="btn" id="aaSm">A−</button>
            <span class="num small" id="aaSizeVal" style="min-width:38px;text-align:center">${p.size}px</span>
            <button type="button" class="btn" id="aaLg">A+</button>
          </div>
        </div>
        <div class="aa-row">
          <span class="small sub">줄 간격</span>
          <input type="range" id="aaLh" min="1.55" max="2.25" step="0.05" value="${p.lineHeight}" style="width:130px">
        </div>
        <div class="aa-row">
          <span class="small sub">내 채팅(나)</span>
          <div class="seg" id="aaUser">
            <button type="button" data-u="card" class="${p.userMode === 'card' ? 'on' : ''}" title="내가 보낸 채팅을 박스로 또렷하게 구분해요">박스</button>
            <button type="button" data-u="subtle" class="${p.userMode === 'subtle' ? 'on' : ''}" title="왼쪽에 구분선으로 표시해요">선</button>
            <button type="button" data-u="blend" class="${p.userMode === 'blend' ? 'on' : ''}" title="내 대사·지문을 소설 문단으로 자연스럽게 이어 줘요">합본</button>
            <button type="button" data-u="hide" class="${p.userMode === 'hide' ? 'on' : ''}" title="AI 서술만 읽어요">숨김</button>
          </div>
        </div>
        <div class="aa-row">
          <span class="small sub">턴 번호 표시</span>
          <input type="checkbox" class="switch" id="aaTurnNo" ${p.showTurnNo !== false ? 'checked' : ''}>
        </div>
        <div class="aa-row">
          <span class="small sub">대사 강조 ("…")</span>
          <input type="checkbox" class="switch" id="aaDlg" ${p.dialogueHl ? 'checked' : ''}>
        </div>
        <div class="aa-row">
          <span class="small sub">문단 들여쓰기</span>
          <input type="checkbox" class="switch" id="aaIndent" ${p.indent ? 'checked' : ''}>
        </div>
        <div class="aa-row">
          <span class="small sub">채팅 삽화 이미지</span>
          <div style="display:flex;align-items:center;gap:6px">
            <div class="seg" id="aaImgSize">
              <button type="button" data-is="small" class="${p.imageSize === 'small' ? 'on' : ''}">작게</button>
              <button type="button" data-is="medium" class="${(p.imageSize || 'medium') === 'medium' ? 'on' : ''}">보통</button>
              <button type="button" data-is="full" class="${p.imageSize === 'full' ? 'on' : ''}">크게</button>
            </div>
            <input type="checkbox" class="switch" id="aaShowImg" ${p.showImages !== false ? 'checked' : ''}>
          </div>
        </div>
        <div class="aa-row">
          <span class="small sub">장면 상태줄</span>
          <input type="checkbox" class="switch" id="aaHud" ${p.showHud ? 'checked' : ''}>
        </div>
        <div class="aa-row">
          <span class="small sub">1화당 턴 수</span>
          <select class="inp" id="aaChSize">
            <option value="10" ${p.turnsPerChapter === 10 ? 'selected' : ''}>10턴씩</option>
            <option value="20" ${p.turnsPerChapter === 20 ? 'selected' : ''}>20턴씩 (권장)</option>
            <option value="50" ${p.turnsPerChapter === 50 ? 'selected' : ''}>50턴씩 (중편)</option>
            <option value="100" ${p.turnsPerChapter === 100 ? 'selected' : ''}>100턴씩 (장편)</option>
            <option value="9999" ${p.turnsPerChapter >= 9999 ? 'selected' : ''}>한 권 통째로</option>
          </select>
        </div>
      </div>
    `;

    const pop = $('aaPop');
    pop.onclick = e => e.stopPropagation();
    $('aaCloseBtn').onclick = () => closePopovers();
    const apply = async () => { await savePrefs(); renderReader(); paintAaPopover(); };

    const applyLiveCssVar = (varName, val) => {
      $('novelBody')?.style.setProperty(varName, val);
      $('pagedCols')?.style.setProperty(varName, val);
      if (p.layout === 'paged2' || p.layout === 'paged1') {
        const book = state.books.find(b => b.id === state.readingBookId);
        if (book) updatePagedMetrics(P.splitBookChapters(book, p.turnsPerChapter));
      }
    };

    $('aaLayout').onclick = e => { const v = e.target.closest('button')?.dataset?.v; if (v) { p.layout = v; state.pagedIndex = 0; apply(); } };
    $('aaPaper').onclick = e => { const v = e.target.closest('button')?.dataset?.p; if (v) { p.paper = v; apply(); } };
    $('aaFont').onchange = e => { p.font = e.target.value; apply(); };
    $('aaSm').onclick = () => {
      p.size = Math.max(13.5, Number((p.size - 0.5).toFixed(1)));
      if ($('aaSizeVal')) $('aaSizeVal').textContent = `${p.size}px`;
      applyLiveCssVar('--novel-size', `${p.size}px`);
      savePrefs();
    };
    $('aaLg').onclick = () => {
      p.size = Math.min(26, Number((p.size + 0.5).toFixed(1)));
      if ($('aaSizeVal')) $('aaSizeVal').textContent = `${p.size}px`;
      applyLiveCssVar('--novel-size', `${p.size}px`);
      savePrefs();
    };
    $('aaLh').oninput = e => {
      p.lineHeight = Number(e.target.value);
      applyLiveCssVar('--novel-lh', String(p.lineHeight));
      savePrefs();
    };
    $('aaUser').onclick = e => { const v = e.target.closest('button')?.dataset?.u; if (v) { p.userMode = v; apply(); } };
    $('aaTurnNo').onchange = e => { p.showTurnNo = e.target.checked; apply(); };
    $('aaDlg').onchange = e => { p.dialogueHl = e.target.checked; apply(); };
    $('aaIndent').onchange = e => { p.indent = e.target.checked; apply(); };
    $('aaShowImg').onchange = e => { p.showImages = e.target.checked; apply(); };
    $('aaImgSize').onclick = e => { const v = e.target.closest('button')?.dataset?.is; if (v) { p.imageSize = v; p.showImages = true; apply(); } };
    $('aaHud').onchange = e => { p.showHud = e.target.checked; apply(); };
    $('aaChSize').onchange = async e => {
      const book = state.books.find(b => b.id === state.readingBookId);
      const oldChs = book ? P.splitBookChapters(book, p.turnsPerChapter) : [];
      const curTurn = book?.progress?.turnNo || oldChs[state.chapterIdx]?.turns?.[0]?.no || 1;
      p.turnsPerChapter = Number(e.target.value);
      if (book) {
        const nextChs = P.splitBookChapters(book, p.turnsPerChapter);
        const nextIdx = nextChs.findIndex(c => c.turns.some(t => t.no === curTurn));
        state.chapterIdx = Math.max(0, nextIdx);
        state.pagedIndex = 0;
        state.pendingRestore = { turnNo: curTurn, flash: false };
      } else {
        state.chapterIdx = 0;
      }
      await apply();
    };
  }

  // ---------- 다꾸 스티커 트레이 & 드래그 앤 드롭 배치 ----------
  let lastStickerDeselectAt = 0;
  function deselectAllStickers() {
    if (!state.selectedStickerId && !document.querySelector('.placed-sticker.editing')) return false;
    state.selectedStickerId = null;
    lastStickerDeselectAt = Date.now();
    document.querySelectorAll('.placed-sticker.editing').forEach(el => el.classList.remove('editing'));
    return true;
  }

  function renderPlacedStickersHtml(list) {
    return (list || []).map(st => {
      const def = K.findSticker(st.stickerId, state.customStickers);
      const uri = st.customSrc || (def ? K.stickerDataUri(def) : '');
      if (!uri) return '';
      const rot = st.rot || 0;
      const nearTop = (st.y ?? 20) < 12 ? 'near-top' : '';
      return `
        <div class="placed-sticker ${nearTop} ${state.selectedStickerId === st.id ? 'editing' : ''}" data-stid="${esc(st.id)}"
             style="left:${st.x}%;top:${st.y}%;width:${st.size || 72}px;--unrot:${-rot}deg;transform:translate(-50%,-50%) rotate(${rot}deg)">
          <div class="st-ctrl">
            <button type="button" data-stact="rotL" title="왼쪽 회전">↺</button>
            <button type="button" data-stact="rotR" title="오른쪽 회전">↻</button>
            <button type="button" data-stact="sm" title="작게">−</button>
            <button type="button" data-stact="lg" title="크게">+</button>
            <button type="button" data-stact="del" title="떼기">✕</button>
            <button type="button" class="st-done" data-stact="done" title="이 자리에 내려놓기">✓</button>
          </div>
          <img src="${esc(uri)}" alt="" draggable="false" style="width:100%;height:auto;display:block;pointer-events:none">
        </div>
      `;
    }).join('');
  }

  function bindStickerLayer(layerEl, hostEl, stickerArray, onChanged) {
    if (!layerEl || !hostEl || !Array.isArray(stickerArray)) return;

    layerEl.querySelectorAll('.placed-sticker').forEach(el => {
      const id = el.dataset.stid;
      const item = stickerArray.find(x => x.id === id);
      if (!item) return;

      el.addEventListener('click', e => e.stopPropagation());

      el.querySelectorAll('[data-stact]').forEach(btn => {
        btn.addEventListener('pointerdown', e => e.stopPropagation());
        btn.addEventListener('click', async e => {
          e.stopPropagation();
          const act = btn.dataset.stact;
          if (act === 'done') {
            deselectAllStickers();
            return;
          }
          if (act === 'rotL') item.rot = (item.rot || 0) - 12;
          else if (act === 'rotR') item.rot = (item.rot || 0) + 12;
          else if (act === 'sm') item.size = Math.max(28, (item.size || 72) - 10);
          else if (act === 'lg') item.size = Math.min(260, (item.size || 72) + 10);
          else if (act === 'del') {
            const idx = stickerArray.findIndex(x => x.id === id);
            if (idx >= 0) stickerArray.splice(idx, 1);
            if (state.selectedStickerId === id) state.selectedStickerId = null;
            el.remove();
            await onChanged();
            return;
          }
          el.style.width = `${item.size}px`;
          el.style.setProperty('--unrot', `${-(item.rot || 0)}deg`);
          el.style.transform = `translate(-50%,-50%) rotate(${item.rot || 0}deg)`;
          await onChanged();
        });
      });

      el.addEventListener('pointerdown', e => {
        if (e.target.closest('.st-ctrl')) return;
        e.preventDefault();
        e.stopPropagation();

        const wasSelected = state.selectedStickerId === id && el.classList.contains('editing');
        state.selectedStickerId = id;
        document.querySelectorAll('.placed-sticker.editing').forEach(n => n.classList.toggle('editing', n === el));
        el.classList.add('editing');

        const pointerId = e.pointerId;
        try { el.setPointerCapture(pointerId); } catch (_) {}

        const rect = hostEl.getBoundingClientRect();
        const startX = e.clientX, startY = e.clientY;
        const origX = item.x, origY = item.y;
        let moved = false;
        let finished = false;

        const onMove = ev => {
          if (ev.pointerId !== pointerId) return;
          const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
          if (dist > 4) moved = true;
          if (!moved) return;
          const dx = ((ev.clientX - startX) / Math.max(1, rect.width)) * 100;
          const dy = ((ev.clientY - startY) / Math.max(1, rect.height)) * 100;
          item.x = Math.max(2, Math.min(98, Number((origX + dx).toFixed(2))));
          item.y = Math.max(1, Math.min(99, Number((origY + dy).toFixed(2))));
          el.style.left = `${item.x}%`;
          el.style.top = `${item.y}%`;
          el.classList.toggle('near-top', item.y < 12);
        };

        const finishDrag = async ev => {
          if (finished || (ev && ev.pointerId != null && ev.pointerId !== pointerId)) return;
          finished = true;
          try { el.releasePointerCapture(pointerId); } catch (_) {}
          el.removeEventListener('pointermove', onMove);
          el.removeEventListener('pointerup', finishDrag);
          el.removeEventListener('pointercancel', finishDrag);
          el.removeEventListener('lostpointercapture', finishDrag);

          // 이미 선택된 스티커를 드래그 없이 제자리에서 톡 누르면 바로 내려놓기(선택 해제)
          if (wasSelected && !moved) {
            deselectAllStickers();
            return;
          }
          if (moved) await onChanged();
        };

        el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerup', finishDrag);
        el.addEventListener('pointercancel', finishDrag);
        el.addEventListener('lostpointercapture', finishDrag);
      });
    });
  }

  function toggleStickerTray(target) {
    if (state.stickerTrayOpen && state.stickerTrayTarget === target) {
      state.stickerTrayOpen = false;
      $('popoverHost').innerHTML = '';
      return;
    }
    state.aaOpen = false;
    state.stickerTrayOpen = true;
    state.stickerTrayTarget = target;
    paintStickerTray();
  }

  function paintStickerTray() {
    const cat = state.stickerCat;
    const builtins = K.BUILTIN_STICKERS.filter(s => cat === 'all' || s.cat === cat);
    const customs = cat === 'all' || cat === 'custom' ? state.customStickers : [];

    $('popoverHost').innerHTML = `
      <div class="sticker-tray" id="stTray">
        <div class="sheet-hd" style="padding:9px 12px">
          <span style="font-weight:650;font-size:12.5px">다꾸 스티커 · 마스킹테이프</span>
          <div style="display:flex;gap:5px">
            <button class="btn small" id="btnAddCustomSticker" title="내 컴퓨터의 투명 PNG 스티커 추가">+ 내 PNG</button>
            <button class="tbtn icon" id="btnCloseTray">✕</button>
          </div>
        </div>
        <div style="padding:8px 12px 0">
          <div class="seg" style="width:100%" id="stCatSeg">
            <button style="flex:1" data-c="all" class="${cat === 'all' ? 'on' : ''}">전체</button>
            <button style="flex:1" data-c="tape" class="${cat === 'tape' ? 'on' : ''}">테이프</button>
            <button style="flex:1" data-c="cute" class="${cat === 'cute' ? 'on' : ''}">귀여움</button>
            <button style="flex:1" data-c="vintage" class="${cat === 'vintage' ? 'on' : ''}">빈티지</button>
            <button style="flex:1" data-c="custom" class="${cat === 'custom' ? 'on' : ''}">내것(${state.customStickers.length})</button>
          </div>
        </div>
        <div class="sticker-grid">
          ${customs.map(cs => `
            <button class="sticker-pick" data-pick-custom="${esc(cs.id)}" title="${esc(cs.name)} (우클릭: 삭제)">
              <img src="${esc(cs.dataUrl)}" alt="${esc(cs.name)}">
            </button>
          `).join('')}
          ${builtins.map(bs => `
            <button class="sticker-pick" data-pick="${esc(bs.id)}" title="${esc(bs.name)}">
              ${bs.svg}
            </button>
          `).join('')}
        </div>
        <div class="small sub" style="padding:6px 12px 10px;border-top:.5px solid var(--sep)">
          누르면 붙어요 · 옮긴 뒤 <b>✓</b> 또는 빈 화면을 터치하면 내려놓아져요
        </div>
      </div>
    `;

    const tray = $('stTray');
    tray.onclick = e => e.stopPropagation();
    $('btnCloseTray').onclick = () => closePopovers();
    $('btnAddCustomSticker').onclick = () => $('stickerUploadInput').click();
    $('stCatSeg').onclick = e => { const c = e.target.closest('button')?.dataset?.c; if (c) { state.stickerCat = c; paintStickerTray(); } };

    tray.querySelectorAll('[data-pick]').forEach(btn => {
      btn.onclick = () => placeStickerToActiveTarget(btn.dataset.pick, null);
    });
    tray.querySelectorAll('[data-pick-custom]').forEach(btn => {
      const cs = state.customStickers.find(x => x.id === btn.dataset.pickCustom);
      if (!cs) return;
      btn.onclick = () => placeStickerToActiveTarget(cs.id, cs.dataUrl);
      btn.oncontextmenu = async e => {
        e.preventDefault();
        await S.deleteCustomSticker(cs.id);
        await reloadDataFromIdb();
        paintStickerTray();
      };
    });
  }

  function computeVisibleSpawnY(hostEl) {
    if (!hostEl) return 28;
    const rect = hostEl.getBoundingClientRect();
    if (rect.height <= 0) return 28;
    // 현재 화면 가운데쯤에 해당하는 host 내부 Y 비율 계산
    const targetClientY = window.innerHeight * 0.42;
    const relY = ((targetClientY - rect.top) / rect.height) * 100;
    return Math.max(6, Math.min(94, Number(relY.toFixed(2))));
  }

  async function placeStickerToActiveTarget(stickerId, customSrc) {
    const def = K.findSticker(stickerId, state.customStickers);
    const hostMap = {
      reader: $('stickerCanvasHost'),
      diary: $('diaryPageHost'),
      quote: $('qsPreviewHost'),
    };
    const spawnY = computeVisibleSpawnY(hostMap[state.stickerTrayTarget]);
    const newSt = {
      id: 'st_' + P.uid(),
      stickerId,
      customSrc: customSrc || undefined,
      x: Math.round(54 + (Math.random() * 18 - 9)),
      y: spawnY,
      size: def?.defaultW || 72,
      rot: Math.round(Math.random() * 12 - 6),
    };
    state.selectedStickerId = newSt.id;
    const closeTrayOnMobile = () => {
      if (isMobileViewport()) {
        state.stickerTrayOpen = false;
        $('popoverHost').innerHTML = '';
      } else {
        paintStickerTray();
      }
    };

    if (state.stickerTrayTarget === 'reader' && state.readingBookId) {
      const book = state.books.find(b => b.id === state.readingBookId);
      if (!book) return;
      const chs = P.splitBookChapters(book, state.prefs.turnsPerChapter);
      newSt.chapter = state.chapterIdx;
      newSt.anchorTurnNo = chs[state.chapterIdx]?.turns?.[0]?.no ?? null;
      if (state.prefs.layout === 'paged2' || state.prefs.layout === 'paged1') {
        newSt.page = state.pagedIndex;
      }
      if (!book.stickers) book.stickers = [];
      book.stickers.push(newSt);
      await S.saveBook(book);
      renderReader();
      closeTrayOnMobile();
    } else if (state.stickerTrayTarget === 'diary') {
      const entry = state.diaryMap.get(state.selDate) || createEmptyDiary(state.selDate);
      entry.stickers.push(newSt);
      state.diaryMap.set(state.selDate, entry);
      await S.saveDiaryEntry(entry);
      renderDiaryView();
      closeTrayOnMobile();
    } else if (state.stickerTrayTarget === 'quote') {
      state.quoteDraft.stickers.push(newSt);
      scheduleQuoteDraftSave();
      renderQuoteStudioView();
      closeTrayOnMobile();
    }
  }

  // ---------- 3. 발췌 · 형광펜 모아보기 화면 ----------
  function renderScrapsView() {
    $('tbHeading').textContent = '발췌 · 형광펜';
    $('tbSub').textContent = '책에서 밑줄 그어 둔 문장과 여백 감상 메모를 색상·도서별로 모아 보고 바로 본문으로 이동해요';
    $('tbTools').innerHTML = `<button class="btn primary" id="btnGoQuoteMaker">새 발췌 카드 만들기</button>`;
    $('btnGoQuoteMaker').onclick = () => setNav('quoteStudio');

    const allItems = [];
    for (const b of state.books) {
      for (const [pKey, hl] of Object.entries(b.highlights || {})) {
        allItems.push({ book: b, pKey, hl });
      }
    }

    const view = $('mainView');
    if (!allItems.length) {
      view.innerHTML = `
        <div class="empty-state">
          <h3>아직 밑줄 그은 문장이 없어요</h3>
          <p>책을 읽다가 마음에 드는 문단을 클릭하면 5색 파스텔 형광펜과 감상 메모를 남길 수 있어요!</p>
        </div>
      `;
      return;
    }

    const booksWithHl = state.books.filter(b => Object.keys(b.highlights || {}).length > 0);
    if (state.scrapsFilter.bookId && !booksWithHl.some(b => b.id === state.scrapsFilter.bookId)) {
      state.scrapsFilter.bookId = '';
    }
    const f = state.scrapsFilter;

    view.innerHTML = `
      <div class="scraps-filter-bar">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:1;min-width:220px">
          <label class="search" style="min-width:190px;flex:1;max-width:300px">
            <svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>
            <input id="scrapsSearchInp" type="search" placeholder="발췌 문장 · 메모 · 화자 검색" value="${esc(f.query)}">
          </label>
          <select class="inp" id="scrapsBookSel" aria-label="도서 필터">
            <option value="">전체 도서 (${allItems.length})</option>
            ${booksWithHl.map(b => `<option value="${esc(b.id)}" ${f.bookId === b.id ? 'selected' : ''}>${esc(b.title)} (${Object.keys(b.highlights || {}).length})</option>`).join('')}
          </select>
        </div>
        <div class="scraps-color-chips" id="scrapsColChips">
          <button type="button" class="btn small ${f.color === 'all' ? 'primary' : ''}" data-scol="all">전체 색</button>
          <button type="button" class="scraps-col-btn ${f.color === 'yellow' ? 'on' : ''}" data-scol="yellow" style="background:#ffe066" title="노랑"></button>
          <button type="button" class="scraps-col-btn ${f.color === 'pink' ? 'on' : ''}" data-scol="pink" style="background:#ff9ebb" title="분홍"></button>
          <button type="button" class="scraps-col-btn ${f.color === 'mint' ? 'on' : ''}" data-scol="mint" style="background:#7ce0b8" title="민트"></button>
          <button type="button" class="scraps-col-btn ${f.color === 'purple' ? 'on' : ''}" data-scol="purple" style="background:#c8a2ff" title="라벤더"></button>
          <button type="button" class="scraps-col-btn ${f.color === 'blue' ? 'on' : ''}" data-scol="blue" style="background:#85c1ff" title="하늘"></button>
        </div>
      </div>
      <div id="scrapsCardsHost"></div>
    `;

    let scDebounce = 0;
    $('scrapsSearchInp').oninput = e => {
      f.query = e.target.value;
      clearTimeout(scDebounce);
      scDebounce = setTimeout(paintScrapsCards, 80);
    };
    $('scrapsBookSel').onchange = e => {
      f.bookId = e.target.value;
      paintScrapsCards();
    };
    $('scrapsColChips').onclick = e => {
      const btn = e.target.closest('[data-scol]');
      if (!btn) return;
      f.color = btn.dataset.scol;
      $('scrapsColChips').querySelectorAll('[data-scol]').forEach(el => {
        if (el.dataset.scol === 'all') el.classList.toggle('primary', f.color === 'all');
        else el.classList.toggle('on', el.dataset.scol === f.color);
      });
      paintScrapsCards();
    };

    paintScrapsCards();
  }

  function paintScrapsCards() {
    const host = $('scrapsCardsHost');
    if (!host) return;
    const f = state.scrapsFilter;
    const q = f.query.trim().toLowerCase();
    const items = [];
    for (const b of state.books) {
      if (f.bookId && b.id !== f.bookId) continue;
      for (const [pKey, hl] of Object.entries(b.highlights || {})) {
        if (f.color !== 'all' && (hl.color || 'yellow') !== f.color) continue;
        if (q) {
          const hay = `${hl.text || ''}\n${hl.memo || ''}\n${hl.speaker || ''}\n${b.title}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        items.push({ book: b, pKey, hl });
      }
    }
    items.sort((a, b) => new Date(b.hl.createdAt || 0) - new Date(a.hl.createdAt || 0));

    if (!items.length) {
      host.innerHTML = `
        <div class="empty-state" style="padding:36px 16px">
          <h3>조건에 맞는 밑줄 문장이 없어요</h3>
          <p class="sub">검색어나 색상·도서 필터를 초기화해 보세요.</p>
          <button type="button" class="btn" id="btnResetScrapsFilter">필터 초기화</button>
        </div>
      `;
      if ($('btnResetScrapsFilter')) {
        $('btnResetScrapsFilter').onclick = () => {
          state.scrapsFilter = { query: '', bookId: '', color: 'all' };
          renderScrapsView();
        };
      }
      return;
    }

    const colMap = { yellow: '#ffe066', pink: '#ff9ebb', mint: '#7ce0b8', purple: '#c8a2ff', blue: '#85c1ff' };
    host.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:16px;max-width:1180px;margin:0 auto">
        ${items.map((it, idx) => {
          const quoteHtml = q ? P.highlightHtmlText(esc(it.hl.text || ''), f.query.trim()) : esc(it.hl.text || '');
          const memoHtml = it.hl.memo ? (q ? P.highlightHtmlText(esc(it.hl.memo), f.query.trim()) : esc(it.hl.memo)) : '';
          return `
            <div class="group" style="padding:16px 18px;display:flex;flex-direction:column;justify-content:space-between;gap:12px;border-top:3.5px solid ${colMap[it.hl.color] || colMap.yellow};position:relative">
              <div>
                <div style="font-family:var(--font-serif);font-size:14.5px;line-height:1.75;word-break:keep-all;padding-right:18px">${quoteHtml}</div>
                <div id="scMemoBox_${idx}">
                  ${memoHtml ? `<div class="small sub" data-sc-memo="${idx}" title="클릭하여 메모 수정" style="margin-top:10px;padding:7px 10px;background:var(--row-alt);border-radius:7px;cursor:pointer">✎ ${memoHtml}</div>` : ''}
                </div>
              </div>
              <button type="button" class="tbtn icon small" data-sc-del="${idx}" title="이 형광펜 삭제" style="position:absolute;top:8px;right:8px">✕</button>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:8px;border-top:.5px solid var(--sep)">
                <span class="small sub" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">『${esc(it.book.title)}』${it.hl.speaker ? ` · ${esc(it.hl.speaker)}` : ''}</span>
                <div style="display:flex;gap:5px;flex:none">
                  ${!it.hl.memo ? `<button type="button" class="btn small" data-sc-memo="${idx}">+ 메모</button>` : ''}
                  <button type="button" class="btn small" data-sc-read="${idx}">본문 보기</button>
                  <button type="button" class="btn soft small" data-sc-card="${idx}">발췌 카드</button>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    host.querySelectorAll('[data-sc-read]').forEach(btn => {
      btn.onclick = () => {
        const it = items[Number(btn.dataset.scRead)];
        openBookReader(it.book.id, null, { pKey: it.pKey });
      };
    });
    host.querySelectorAll('[data-sc-card]').forEach(btn => {
      btn.onclick = () => {
        const it = items[Number(btn.dataset.scCard)];
        state.quoteDraft = {
          ...state.quoteDraft,
          quote: it.hl.text || '',
          speaker: it.hl.speaker || '',
          bookTitle: it.book.title,
          dateLabel: fmtDotDate(it.hl.createdAt || new Date()),
        };
        scheduleQuoteDraftSave();
        setNav('quoteStudio');
      };
    });
    host.querySelectorAll('[data-sc-del]').forEach(btn => {
      btn.onclick = async () => {
        const it = items[Number(btn.dataset.scDel)];
        if (it.book.highlights && it.pKey in it.book.highlights) {
          delete it.book.highlights[it.pKey];
          await S.saveBook(it.book);
          updateSidebarCounts();
          renderScrapsView();
          showToast('선택한 형광펜을 지웠어요.');
        }
      };
    });
    host.querySelectorAll('[data-sc-memo]').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.scMemo);
        const it = items[idx];
        const box = $(`scMemoBox_${idx}`);
        if (!box) return;
        box.innerHTML = `
          <div style="display:flex;gap:6px;margin-top:10px">
            <input class="inp small" id="scMemoInp_${idx}" value="${esc(it.hl.memo || '')}" placeholder="감상 메모 입력…" style="flex:1">
            <button type="button" class="btn primary small" id="scMemoSave_${idx}">저장</button>
            <button type="button" class="btn small" id="scMemoCancel_${idx}">취소</button>
          </div>
        `;
        const inp = $(`scMemoInp_${idx}`);
        inp?.focus();
        const saveMemo = async () => {
          it.hl.memo = inp.value.trim();
          await S.saveBook(it.book);
          paintScrapsCards();
        };
        $(`scMemoSave_${idx}`).onclick = saveMemo;
        $(`scMemoCancel_${idx}`).onclick = () => paintScrapsCards();
        inp.onkeydown = e => {
          if (e.key === 'Enter') saveMemo();
          if (e.key === 'Escape') paintScrapsCards();
        };
      };
    });
  }

  // ---------- 4. 다꾸 발췌 카드 스튜디오 ----------
  function computeQuotePreviewFontPx(quote, fontScale = 'medium') {
    const len = String(quote || '').length;
    const base = len > 220 ? 14 : len > 110 ? 15.5 : 17.5;
    const delta = fontScale === 'small' ? -1.5 : fontScale === 'large' ? 2 : 0;
    return Math.max(12.5, base + delta);
  }

  function renderQuoteStudioView() {
    $('tbHeading').textContent = '다꾸 발췌 카드';
    $('tbSub').textContent = '좋아하는 대사와 지문에 마스킹테이프·스티커를 붙여 고화질 이미지로 저장해요';
    $('tbTools').innerHTML = `
      <button class="btn ${state.stickerTrayOpen && state.stickerTrayTarget === 'quote' ? 'soft' : ''}" id="btnQsSticker"><span class="mac-only">스티커 붙이기</span><span class="ios-only">스티커</span></button>
      <button class="btn" id="btnQsCopy"><span class="mac-only">클립보드 복사</span><span class="ios-only">복사</span></button>
      <button class="btn primary" id="btnQsDownload"><span class="mac-only">PNG 이미지 저장</span><span class="ios-only">저장</span></button>
    `;

    const d = state.quoteDraft;
    if (!d.fontScale) d.fontScale = 'medium';
    if (d.showQuoteMark === undefined) d.showQuoteMark = true;
    const th = K.QUOTE_THEMES.find(t => t.id === d.themeId) || K.QUOTE_THEMES[0];
    const fontPx = computeQuotePreviewFontPx(d.quote, d.fontScale);

    const savedScraps = [];
    for (const b of state.books) {
      for (const hl of Object.values(b.highlights || {})) {
        if (hl?.text) savedScraps.push({ bookTitle: b.title, speaker: hl.speaker || '', text: hl.text, date: hl.createdAt });
      }
    }

    $('mainView').innerHTML = `
      <div class="quote-studio-grid" style="max-width:1040px;margin:0 auto">
        <div class="quote-canvas-wrap">
          <div class="quote-preview-card ${th.ruled ? 'is-ruled' : ''}" id="qsPreviewHost"
               style="background:${th.bg};color:${th.ink};border:1px solid ${th.border};text-align:${d.align}">
            <div>
              ${th.macLights ? `<div class="lights" style="margin-bottom:12px"><span class="light r"></span><span class="light y"></span><span class="light g"></span></div>` : ''}
              ${d.showQuoteMark ? `<div class="quote-deco-mark" id="qsLiveDecoMark" style="color:${th.sub};text-align:left">“</div>` : ''}
              <div id="qsLiveQuote" style="position:relative;z-index:2;font-family:${th.font === 'serif' ? 'var(--font-serif)' : 'var(--font)'};font-size:${fontPx}px;line-height:1.8;white-space:pre-wrap;word-break:keep-all;margin-bottom:26px">${esc(d.quote)}</div>
            </div>
            <div class="sticker-layer" id="qsStickerLayer">${renderPlacedStickersHtml(d.stickers)}</div>
            <div style="position:relative;z-index:2;border-top:1px solid ${th.border};padding-top:11px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 10px;font-size:12px;color:${th.sub};word-break:keep-all">
              <span id="qsLiveCite">${esc([d.speaker || '', d.bookTitle ? `『${d.bookTitle}』` : ''].filter(Boolean).join(' · ') || '크랙 라이브러리')}</span>
              <span id="qsLiveDate" style="flex:none">${esc(d.dateLabel)}</span>
            </div>
          </div>
        </div>

        <div class="group" style="padding:14px;display:flex;flex-direction:column;gap:11px">
          ${savedScraps.length ? `
            <div>
              <div class="small sub" style="margin-bottom:4px">내 형광펜에서 문장 불러오기</div>
              <select class="inp" id="qsLoadScrapSel" style="width:100%">
                <option value="">밑줄 그은 문장 선택 (${savedScraps.length}개)…</option>
                ${savedScraps.slice(0, 60).map((sc, i) => `<option value="${i}">『${esc(sc.bookTitle)}』 ${esc(sc.text.slice(0, 32))}${sc.text.length > 32 ? '…' : ''}</option>`).join('')}
              </select>
            </div>
          ` : ''}
          <div>
            <div class="small sub" style="margin-bottom:5px">카드 종이 테마</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px" id="qsThemeGrid">
              ${K.QUOTE_THEMES.map(t => `
                <button type="button" class="qs-theme-chip ${t.id === d.themeId ? 'on' : ''}" data-qt="${t.id}">
                  <span class="qs-theme-swatch" style="background:${t.bgSolid || t.bg}"></span>
                  <span>${esc(t.name)}</span>
                </button>
              `).join('')}
            </div>
          </div>
          <div>
            <div class="small sub" style="margin-bottom:4px">발췌 문장</div>
            <textarea class="inp" id="qsQuoteInp" rows="5" style="width:100%">${esc(d.quote)}</textarea>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <div>
              <div class="small sub" style="margin-bottom:4px">화자 이름</div>
              <input class="inp" id="qsSpeakerInp" value="${esc(d.speaker)}" style="width:100%" placeholder="선택">
            </div>
            <div>
              <div class="small sub" style="margin-bottom:4px">날짜 표기</div>
              <input class="inp" id="qsDateInp" value="${esc(d.dateLabel)}" style="width:100%">
            </div>
          </div>
          <div>
            <div class="small sub" style="margin-bottom:4px">작품 제목</div>
            <input class="inp" id="qsBookInp" value="${esc(d.bookTitle)}" style="width:100%">
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span class="small sub">정렬</span>
            <div class="seg" id="qsAlignSeg">
              <button type="button" data-a="left" class="${d.align === 'left' ? 'on' : ''}">왼쪽</button>
              <button type="button" data-a="center" class="${d.align === 'center' ? 'on' : ''}">가운데</button>
            </div>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span class="small sub">글자 크기</span>
            <div class="seg" id="qsScaleSeg">
              <button type="button" data-fs="small" class="${d.fontScale === 'small' ? 'on' : ''}">작게</button>
              <button type="button" data-fs="medium" class="${d.fontScale === 'medium' ? 'on' : ''}">보통</button>
              <button type="button" data-fs="large" class="${d.fontScale === 'large' ? 'on' : ''}">크게</button>
            </div>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span class="small sub">따옴표 장식 (“)</span>
            <input type="checkbox" class="switch" id="qsQuoteMarkSw" ${d.showQuoteMark !== false ? 'checked' : ''}>
          </div>
          <button type="button" class="btn soft" id="btnQsClearSt">붙인 스티커 모두 떼기</button>
        </div>
      </div>
    `;

    const syncLiveQuoteCard = () => {
      if ($('qsLiveQuote')) {
        $('qsLiveQuote').textContent = d.quote;
        $('qsLiveQuote').style.fontSize = `${computeQuotePreviewFontPx(d.quote, d.fontScale)}px`;
      }
      if ($('qsLiveCite')) {
        $('qsLiveCite').textContent = [d.speaker || '', d.bookTitle ? `『${d.bookTitle}』` : ''].filter(Boolean).join(' · ') || '크랙 라이브러리';
      }
      if ($('qsLiveDate')) {
        $('qsLiveDate').textContent = d.dateLabel;
      }
      scheduleQuoteDraftSave();
    };

    if ($('qsLoadScrapSel')) {
      $('qsLoadScrapSel').onchange = e => {
        const sc = savedScraps[Number(e.target.value)];
        if (!sc) return;
        d.quote = sc.text;
        d.speaker = sc.speaker;
        d.bookTitle = sc.bookTitle;
        d.dateLabel = fmtDotDate(sc.date || new Date());
        scheduleQuoteDraftSave();
        renderQuoteStudioView();
      };
    }
    $('btnQsSticker').onclick = e => { e.stopPropagation(); toggleStickerTray('quote'); };
    $('qsThemeGrid').onclick = e => { const qt = e.target.closest('button')?.dataset?.qt; if (qt) { d.themeId = qt; scheduleQuoteDraftSave(); renderQuoteStudioView(); } };
    $('qsAlignSeg').onclick = e => { const a = e.target.closest('button')?.dataset?.a; if (a) { d.align = a; scheduleQuoteDraftSave(); renderQuoteStudioView(); } };
    $('qsScaleSeg').onclick = e => { const fs = e.target.closest('button')?.dataset?.fs; if (fs) { d.fontScale = fs; scheduleQuoteDraftSave(); renderQuoteStudioView(); } };
    $('qsQuoteMarkSw').onchange = e => { d.showQuoteMark = e.target.checked; scheduleQuoteDraftSave(); renderQuoteStudioView(); };
    // 한글 조합(IME) 깨짐 및 모바일 키보드 깜빡임 방지를 위해 입력창 DOM을 재생성하지 않고 미리보기만 갱신!
    $('qsQuoteInp').oninput = e => { d.quote = e.target.value; syncLiveQuoteCard(); };
    $('qsSpeakerInp').oninput = e => { d.speaker = e.target.value; syncLiveQuoteCard(); };
    $('qsDateInp').oninput = e => { d.dateLabel = e.target.value; syncLiveQuoteCard(); };
    $('qsBookInp').oninput = e => { d.bookTitle = e.target.value; syncLiveQuoteCard(); };
    $('btnQsClearSt').onclick = () => { d.stickers = []; scheduleQuoteDraftSave(); renderQuoteStudioView(); };

    bindStickerLayer($('qsStickerLayer'), $('qsPreviewHost'), d.stickers, async () => { scheduleQuoteDraftSave(); });

    $('btnQsDownload').onclick = async () => {
      const blob = await X.renderQuoteCardPng({ ...d, customStickers: state.customStickers });
      S.downloadBlob(blob, `발췌카드_${S.fileSafeName(d.bookTitle || '크랙라이브러리')}_${Date.now().toString().slice(-5)}.png`);
      showToast('고해상도 발췌 카드 PNG 이미지를 저장했어요!');
    };
    $('btnQsCopy').onclick = async () => {
      try {
        const blob = await X.renderQuoteCardPng({ ...d, customStickers: state.customStickers });
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        showToast('발췌 카드 이미지를 클립보드에 복사했어요!');
      } catch (_) {
        showToast('이 브라우저에서는 클립보드 복사가 막혀 있어 PNG 저장을 써 주세요.');
      }
    };
  }

  // ---------- 5. 플레이 다이어리 (macOS 달력 + 다꾸 일기장) ----------
  function createEmptyDiary(date) {
    return {
      date,
      title: '',
      content: '',
      paper: 'grid', // plain | grid | lined | dots
      stamps: [],
      bookIds: [],
      quotes: [],
      stickers: [],
    };
  }

  function renderDiaryView() {
    $('tbHeading').textContent = '플레이 다이어리';
    $('tbSub').textContent = '날짜별로 읽은 회차와 감정 스탬프, 명대사 스크랩, 다꾸 일기를 기록해요';
    const existingEntry = state.diaryMap.get(state.selDate);
    const hasSavedForDate = Boolean(existingEntry && !isDiaryEntryEmpty(existingEntry));
    $('tbTools').innerHTML = `
      <button class="btn ${state.stickerTrayOpen && state.stickerTrayTarget === 'diary' ? 'soft' : ''}" id="btnDiarySticker"><span class="mac-only">다이어리 스티커 붙이기</span><span class="ios-only">+ 스티커</span></button>
      ${hasSavedForDate ? `<button class="btn danger" id="btnDiaryClearDay" title="선택한 날짜의 일기 비우기"><span class="mac-only">이 날 기록 비우기</span><span class="ios-only">비우기</span></button>` : ''}
    `;

    const y = state.calYear, m = state.calMonth;
    const firstDay = new Date(y, m, 1).getDay();
    const lastDate = new Date(y, m + 1, 0).getDate();
    const todayStr = fmtYmd(new Date());
    const entry = existingEntry || createEmptyDiary(state.selDate);

    const cells = [];
    for (let i = 0; i < firstDay; i++) cells.push(`<span></span>`);
    for (let d = 1; d <= lastDate; d++) {
      const ds = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const ent = state.diaryMap.get(ds);
      const nonEmpty = ent && !isDiaryEntryEmpty(ent);
      const firstStamp = nonEmpty && ent.stamps?.[0]
        ? K.DIARY_STAMPS.find(s => s.id === ent.stamps[0])?.icon
        : (nonEmpty ? '•' : '');
      const cls = ['cal-day', ds === todayStr ? 'today' : '', ds === state.selDate ? 'sel' : ''].filter(Boolean).join(' ');
      cells.push(`<button type="button" class="${cls}" data-ymd="${ds}"><span>${d}</span><span class="cal-stamp">${firstStamp || ''}</span></button>`);
    }

    const [sy, sm, sd] = state.selDate.split('-').map(Number);
    const weekNames = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
    const dow = weekNames[new Date(sy, sm - 1, sd).getDay()];

    $('mainView').innerHTML = `
      <div class="diary-layout">
        <div class="cal-card">
          <div class="cal-hd">
            <h3>${y}년 ${m + 1}월</h3>
            <div style="display:flex;gap:4px">
              <button type="button" class="btn small" id="calPrev">‹</button>
              <button type="button" class="btn small" id="calToday">오늘</button>
              <button type="button" class="btn small" id="calNext">›</button>
            </div>
          </div>
          <div class="cal-weekdays"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>
          <div class="cal-days" id="calDays">${cells.join('')}</div>

          <div style="margin-top:16px;padding-top:12px;border-top:.5px solid var(--sep)">
            <div class="small sub" style="margin-bottom:6px">최근 기록한 일기</div>
            <div style="display:flex;flex-direction:column;gap:4px;max-height:210px;overflow-y:auto">
              ${[...state.diaryMap.values()]
                .filter(x => !isDiaryEntryEmpty(x))
                .sort((a, b) => b.date.localeCompare(a.date))
                .slice(0, 12)
                .map(x => {
                  const icons = (x.stamps || []).map(id => K.DIARY_STAMPS.find(s => s.id === id)?.icon || '').join('');
                  return `<button type="button" class="toc-item ${x.date === state.selDate ? 'on' : ''}" data-ymd="${esc(x.date)}"><span>${esc(x.date)} ${icons}</span><span class="small sub" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:120px">${esc(x.title || x.content.slice(0, 18) || '스크랩')}</span></button>`;
                }).join('') || `<div class="small faint">달력에서 날짜를 골라 첫 일기를 적어 보세요.</div>`}
            </div>
          </div>
        </div>

        <section class="diary-page paper-${esc(entry.paper || 'grid')}" id="diaryPageHost">
          <div class="sticker-layer" id="diaryStickerLayer">${renderPlacedStickersHtml(entry.stickers || [])}</div>

          <div style="position:relative;z-index:2">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:10px">
              <div>
                <div style="display:flex;align-items:center;gap:8px">
                  <span class="small sub">${sy}년 ${sm}월 ${sd}일 ${dow}</span>
                  <span class="small faint" id="diarySaveStatus">${hasSavedForDate ? '자동 저장됨 ✓' : ''}</span>
                </div>
                <input class="inp" id="diaryTitleInp" value="${esc(entry.title || '')}" placeholder="오늘의 플레이 한 줄 제목…"
                       style="font-size:17px;font-weight:650;border:0;background:transparent;padding:2px 0;width:min(440px,80vw)">
              </div>
              <div class="seg" id="diaryPaperSeg">
                <button type="button" data-pp="grid" class="${entry.paper === 'grid' ? 'on' : ''}">모눈</button>
                <button type="button" data-pp="lined" class="${entry.paper === 'lined' ? 'on' : ''}">줄노트</button>
                <button type="button" data-pp="dots" class="${entry.paper === 'dots' ? 'on' : ''}">도트</button>
                <button type="button" data-pp="plain" class="${entry.paper === 'plain' ? 'on' : ''}">무지</button>
              </div>
            </div>

            <div class="stamp-bar" id="diaryStampBar">
              ${K.DIARY_STAMPS.map(s => `
                <button type="button" class="stamp-chip ${(entry.stamps || []).includes(s.id) ? 'on' : ''}" data-stamp="${s.id}">
                  ${s.icon} ${esc(s.label)}
                </button>
              `).join('')}
            </div>

            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:14px">
              ${state.books.some(b => !(entry.bookIds || []).includes(b.id)) ? `
                <select class="inp" id="diaryLinkBookSel">
                  <option value="">+ 오늘 함께한 책 연결하기…</option>
                  ${state.books.filter(b => !(entry.bookIds || []).includes(b.id)).map(b => `<option value="${esc(b.id)}">${esc(b.title)}</option>`).join('')}
                </select>
              ` : ''}
              ${(entry.bookIds || []).map(bid => {
                const bk = state.books.find(x => x.id === bid);
                return bk ? `<span class="tag blue" style="cursor:pointer" data-open-bk="${esc(bid)}">📖 ${esc(bk.title)} <b data-rm-bk="${esc(bid)}" style="margin-left:4px;cursor:pointer">×</b></span>` : '';
              }).join('')}
            </div>

            ${(entry.quotes || []).length ? `
              <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px">
                ${entry.quotes.map((q, qi) => `
                  <div style="background:var(--accent-soft);border-left:3px solid var(--accent);padding:9px 12px;border-radius:0 8px 8px 0;position:relative">
                    <div style="font-family:var(--font-serif);font-size:13.5px;line-height:1.65">${esc(q.text)}</div>
                    <div class="small sub" style="margin-top:3px">『${esc(q.bookTitle || '')}』${q.speaker ? ` · ${esc(q.speaker)}` : ''}</div>
                    <button type="button" class="tbtn icon small" data-rm-qt="${qi}" style="position:absolute;top:4px;right:4px">✕</button>
                  </div>
                `).join('')}
              </div>
            ` : ''}

            <textarea class="inp" id="diaryBodyInp" rows="12" placeholder="오늘 캐릭터와 어떤 장면이 가장 좋았나요? 자유롭게 플레이 일기를 남겨 보세요…"
                      style="width:100%;background:color-mix(in srgb, var(--panel) 78%, transparent);font-size:14px;line-height:1.85;padding:12px 14px">${esc(entry.content || '')}</textarea>
          </div>
        </section>
      </div>
    `;

    const persist = async () => {
      if (isDiaryEntryEmpty(entry)) {
        state.diaryMap.delete(state.selDate);
        await S.deleteDiaryEntry(state.selDate);
        if ($('diarySaveStatus')) $('diarySaveStatus').textContent = '';
      } else {
        state.diaryMap.set(state.selDate, entry);
        await S.saveDiaryEntry(entry);
        if ($('diarySaveStatus')) $('diarySaveStatus').textContent = '자동 저장됨 ✓';
      }
      updateSidebarCounts();
    };

    $('calToday').onclick = () => {
      const now = new Date();
      state.calYear = now.getFullYear(); state.calMonth = now.getMonth(); state.selDate = fmtYmd(now);
      renderDiaryView();
    };
    $('btnDiarySticker').onclick = e => { e.stopPropagation(); toggleStickerTray('diary'); };
    if ($('btnDiaryClearDay')) {
      $('btnDiaryClearDay').onclick = () => {
        const host = $('sheetHost');
        host.innerHTML = `
          <div class="sheet-backdrop" id="delDiaryBg">
            <div class="sheet" style="max-width:400px" onclick="event.stopPropagation()">
              <div class="sheet-hd"><h3>${sy}년 ${sm}월 ${sd}일 일기를 비울까요?</h3></div>
              <div class="sheet-bd"><p style="margin:0" class="sub">이 날짜에 남긴 일기 본문, 스탬프, 스크랩 문장, 스티커가 모두 지워져요.</p></div>
              <div class="sheet-ft">
                <button type="button" class="btn" id="delDiaryNo">취소</button>
                <button type="button" class="btn danger" id="delDiaryYes">기록 비우기</button>
              </div>
            </div>
          </div>
        `;
        $('delDiaryBg').onclick = $('delDiaryNo').onclick = () => { host.innerHTML = ''; };
        $('delDiaryYes').onclick = async () => {
          state.diaryMap.delete(state.selDate);
          await S.deleteDiaryEntry(state.selDate);
          host.innerHTML = '';
          updateSidebarCounts();
          renderDiaryView();
          showToast('선택한 날짜의 일기를 비웠어요.');
        };
      };
    }
    $('calPrev').onclick = () => { state.calMonth--; if (state.calMonth < 0) { state.calMonth = 11; state.calYear--; } renderDiaryView(); };
    $('calNext').onclick = () => { state.calMonth++; if (state.calMonth > 11) { state.calMonth = 0; state.calYear++; } renderDiaryView(); };

    $('mainView').querySelectorAll('[data-ymd]').forEach(b => {
      b.onclick = () => { state.selDate = b.dataset.ymd; renderDiaryView(); };
    });
    $('diaryPaperSeg').onclick = async e => {
      const pp = e.target.closest('button')?.dataset?.pp; if (!pp) return;
      entry.paper = pp; await persist(); renderDiaryView();
    };
    $('diaryStampBar').onclick = async e => {
      const btn = e.target.closest('[data-stamp]'); if (!btn) return;
      const sid = btn.dataset.stamp;
      const idx = entry.stamps.indexOf(sid);
      if (idx >= 0) entry.stamps.splice(idx, 1); else entry.stamps.push(sid);
      await persist(); renderDiaryView();
    };
    if ($('diaryLinkBookSel')) {
      $('diaryLinkBookSel').onchange = async e => {
        const bid = e.target.value; if (!bid) return;
        if (!entry.bookIds.includes(bid)) entry.bookIds.push(bid);
        await persist(); renderDiaryView();
      };
    }
    $('mainView').querySelectorAll('[data-open-bk]').forEach(el => {
      el.onclick = e => {
        if (e.target.dataset?.rmBk) return;
        openBookReader(el.dataset.openBk);
      };
    });
    $('mainView').querySelectorAll('[data-rm-bk]').forEach(el => {
      el.onclick = async e => {
        e.stopPropagation();
        entry.bookIds = entry.bookIds.filter(x => x !== el.dataset.rmBk);
        await persist(); renderDiaryView();
      };
    });
    $('mainView').querySelectorAll('[data-rm-qt]').forEach(el => {
      el.onclick = async () => {
        entry.quotes.splice(Number(el.dataset.rmQt), 1);
        await persist(); renderDiaryView();
      };
    });

    let saveDebounce = 0;
    const debouncedSave = () => {
      if ($('diarySaveStatus')) $('diarySaveStatus').textContent = '저장 중…';
      clearTimeout(saveDebounce);
      saveDebounce = setTimeout(persist, 350);
    };
    $('diaryTitleInp').oninput = e => { entry.title = e.target.value; debouncedSave(); };
    $('diaryBodyInp').oninput = e => { entry.content = e.target.value; debouncedSave(); };

    bindStickerLayer($('diaryStickerLayer'), $('diaryPageHost'), entry.stickers, persist);
  }

  // ---------- 6. 표지 꾸미기 스튜디오 (맥 시트) ----------
  function openCoverStudio(book) {
    const draft = JSON.parse(JSON.stringify(book.cover || {}));
    if (!draft.font) draft.font = 'serif';
    let draftTitle = book.title;
    let draftSub = book.subtitle || '';
    let draftAuthor = book.author || '';
    let draftTags = (book.tags || []).join(', ');
    let lastClearedImg = '';
    const bookImages = P.collectBookImages(book.turns, book.insertedImages);

    const host = $('sheetHost');
    const paint = () => {
      const previewBook = { ...book, title: draftTitle, subtitle: draftSub, author: draftAuthor, cover: draft };
      host.innerHTML = `
        <div class="sheet-backdrop" id="covBackdrop">
          <div class="sheet wide" onclick="event.stopPropagation()">
            <div class="sheet-hd">
              <div class="lights"><span class="light r" id="covCloseDot"></span><span class="light y"></span><span class="light g"></span></div>
              <h3>표지 · 도서 정보 꾸미기</h3>
              <span style="width:42px"></span>
            </div>
            <div class="sheet-bd cov-sheet-grid">
              <div style="display:flex;flex-direction:column;align-items:center;gap:10px">
                <div class="book-cover-wrap" id="covLivePreview" style="width:196px">${renderBookCoverArt(previewBook)}</div>
                <span class="small sub">실제 서재 표지 미리보기</span>
              </div>

              <div style="display:flex;flex-direction:column;gap:11px">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                  <div>
                    <div class="small sub" style="margin-bottom:3px">책 제목</div>
                    <input class="inp" id="cvTitle" value="${esc(draftTitle)}" style="width:100%">
                  </div>
                  <div>
                    <div class="small sub" style="margin-bottom:3px">부제 (회차 · 시작설정)</div>
                    <input class="inp" id="cvSub" value="${esc(draftSub)}" style="width:100%">
                  </div>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                  <div>
                    <div class="small sub" style="margin-bottom:3px">작가 · 페르소나 표기</div>
                    <input class="inp" id="cvAuthor" value="${esc(draftAuthor)}" style="width:100%">
                  </div>
                  <div>
                    <div class="small sub" style="margin-bottom:3px">컬렉션 태그 (쉼표 구분)</div>
                    <input class="inp" id="cvTags" value="${esc(draftTags)}" placeholder="예: 로맨스, 완결, 최애" style="width:100%">
                  </div>
                </div>

                <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:10px;flex-wrap:wrap">
                  <div>
                    <div class="small sub" style="margin-bottom:4px">표지 레이아웃</div>
                    <div class="seg" id="cvLayoutSeg">
                      <button type="button" data-ly="classic" class="${draft.layout === 'classic' ? 'on' : ''}">하드커버</button>
                      <button type="button" data-ly="frame" class="${draft.layout === 'frame' ? 'on' : ''}">금박 프레임</button>
                      <button type="button" data-ly="illust" class="${draft.layout === 'illust' ? 'on' : ''}">일러스트 화보</button>
                    </div>
                  </div>
                  <div>
                    <div class="small sub" style="margin-bottom:4px">제목 글꼴</div>
                    <div class="seg" id="cvFontSeg">
                      <button type="button" data-cf="serif" class="${draft.font !== 'sans' ? 'on' : ''}">명조</button>
                      <button type="button" data-cf="sans" class="${draft.font === 'sans' ? 'on' : ''}">고딕</button>
                    </div>
                  </div>
                </div>

                <div>
                  <div class="small sub" style="margin-bottom:4px">표지 색상 팔레트</div>
                  <div style="display:flex;gap:7px;flex-wrap:wrap" id="cvPalList">
                    ${P.COVER_PALETTES.map(pl => `
                      <button type="button" class="paper-chip ${!draft.imageUrl && draft.palette === pl.id ? 'on' : ''}" data-pal="${pl.id}" style="background:${pl.bg}"></button>
                    `).join('')}
                  </div>
                </div>

                <div style="display:grid;grid-template-columns:130px 1fr;gap:8px">
                  <div>
                    <div class="small sub" style="margin-bottom:3px">상단 배지</div>
                    <input class="inp" id="cvBadge" value="${esc(draft.badge || '')}" style="width:100%">
                  </div>
                  <div>
                    <div class="small sub" style="margin-bottom:3px">문고본 띠지 문구 (비우면 숨김)</div>
                    <input class="inp" id="cvObi" value="${esc(draft.obiText || '')}" placeholder="예: 빗소리와 홍차 향이 남는 밤의 기록" style="width:100%">
                  </div>
                </div>

                <div>
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px">
                    <span class="small sub">표지 일러스트</span>
                    <div style="display:flex;gap:5px;flex-wrap:wrap">
                      <button type="button" class="btn small" id="cvUploadImg">내 이미지 올리기</button>
                      ${!draft.imageUrl && lastClearedImg ? `<button type="button" class="btn small soft" id="cvRestoreImg">이전 그림 복원</button>` : ''}
                      ${draft.imageUrl ? `<button type="button" class="btn small danger" id="cvClearImg">그림 빼기</button>` : ''}
                    </div>
                  </div>
                  ${bookImages.length ? `
                    <div style="display:flex;gap:6px;overflow-x:auto;padding:4px 0">
                      ${bookImages.slice(0, 18).map(u => `
                        <img src="${esc(resolveBookImg(book, u))}" data-pick-img="${esc(u)}" alt=""
                             style="width:52px;height:68px;object-fit:cover;border-radius:6px;cursor:pointer;border:2px solid ${draft.imageUrl === u ? 'var(--accent)' : 'transparent'}">
                      `).join('')}
                    </div>
                  ` : `<div class="small faint">본문 속 삽화가 있으면 여기서 바로 표지로 고를 수 있어요.</div>`}
                </div>
              </div>
            </div>
            <div class="sheet-ft">
              <button class="btn" id="covCancel">취소</button>
              <button class="btn primary" id="covSave">표지 저장</button>
            </div>
          </div>
        </div>
      `;

      const refreshLiveCover = () => {
        const box = $('covLivePreview');
        if (box) box.innerHTML = renderBookCoverArt({ ...book, title: draftTitle, subtitle: draftSub, author: draftAuthor, cover: draft });
      };
      $('covBackdrop').onclick = $('covCancel').onclick = $('covCloseDot').onclick = () => { host.innerHTML = ''; };
      $('cvTitle').oninput = e => { draftTitle = e.target.value; refreshLiveCover(); };
      $('cvSub').oninput = e => { draftSub = e.target.value; refreshLiveCover(); };
      $('cvAuthor').oninput = e => { draftAuthor = e.target.value; refreshLiveCover(); };
      $('cvTags').oninput = e => { draftTags = e.target.value; };
      $('cvBadge').oninput = e => { draft.badge = e.target.value; refreshLiveCover(); };
      $('cvObi').oninput = e => { draft.obiText = e.target.value; refreshLiveCover(); };

      $('cvLayoutSeg').onclick = e => { const ly = e.target.closest('button')?.dataset?.ly; if (ly) { draft.layout = ly; paint(); } };
      $('cvFontSeg').onclick = e => { const cf = e.target.closest('button')?.dataset?.cf; if (cf) { draft.font = cf; paint(); } };
      $('cvPalList').onclick = e => {
        const pl = e.target.closest('button')?.dataset?.pal;
        if (pl) {
          if (draft.imageUrl) lastClearedImg = draft.imageUrl;
          draft.palette = pl;
          draft.imageUrl = '';
          paint();
        }
      };
      if ($('cvClearImg')) $('cvClearImg').onclick = () => { lastClearedImg = draft.imageUrl || lastClearedImg; draft.imageUrl = ''; paint(); };
      if ($('cvRestoreImg')) $('cvRestoreImg').onclick = () => { if (lastClearedImg) { draft.imageUrl = lastClearedImg; paint(); } };
      $('cvUploadImg').onclick = () => {
        const inp = $('coverImgInput');
        inp.onchange = async () => {
          const f = inp.files?.[0];
          inp.value = '';
          if (!f) return;
          try {
            draft.imageUrl = await S.compressImageFile(f, { maxDim: 960, quality: 0.88 });
            paint();
          } catch (_) {
            showToast('표지 이미지를 읽지 못했어요.');
          }
        };
        inp.click();
      };
      host.querySelectorAll('[data-pick-img]').forEach(img => {
        img.onclick = () => { draft.imageUrl = img.dataset.pickImg; paint(); };
      });

      $('covSave').onclick = async () => {
        book.title = draftTitle.trim() || book.title;
        book.subtitle = draftSub.trim();
        book.author = draftAuthor.trim();
        book.tags = draftTags.split(',').map(s => s.trim()).filter(Boolean);
        book.cover = draft;
        await S.saveBook(book);
        host.innerHTML = '';
        showToast('표지와 도서 정보를 저장했어요!');
        renderMain();
      };
    };
    paint();
  }

  // ---------- 단독 소장본 (.html) 내보내기 시트 ----------
  function openStandaloneExportSheet(book) {
    const imgCount = book.stats?.imageCount || 0;
    const host = $('sheetHost');
    host.innerHTML = `
      <div class="sheet-backdrop" id="expBackdrop">
        <div class="sheet" onclick="event.stopPropagation()">
          <div class="sheet-hd">
            <h3>단독 소장본 (.html) 파일로 박제하기</h3>
          </div>
          <div class="sheet-bd">
            <p style="margin:0 0 12px;line-height:1.6" class="sub">
              <b>『${esc(book.title)}』</b> 한 권을 맥 웹소설 리더 화면(종이 테마·글꼴·목차·검색·내가 꾸민 표지·형광펜·메모 포함)째로 <b>파일 딱 하나(.html)</b>에 구워 내보내요.<br>
              외장하드나 USB에 넣어 두면 10년 뒤 인터넷 없이 더블클릭만 해도 그대로 열리고, 이 파일을 다시 크랙 라이브러리에 끌어다 넣으면 서재로 복원도 돼요!
            </p>
            <div class="group">
              <div class="group-row">
                <div class="grow">
                  <div style="font-weight:550">본문 삽화 이미지까지 파일 안에 영구 박제 (${imgCount}장)</div>
                  <div class="small sub">크랙 페인터(AI 삽화)와 본문 상황 이미지까지 파일 하나에 통째로 구워 넣어, 나중에 링크가 만료되거나 다른 기기·오프라인에서 열어도 그림이 평생 깨지지 않아요!</div>
                </div>
                <input type="checkbox" class="switch" id="expEmbedSwitch" ${imgCount > 0 ? 'checked' : ''}>
              </div>
            </div>
            <div id="expProgBox" class="small sub" style="margin-top:10px" hidden></div>
          </div>
          <div class="sheet-ft">
            <button class="btn" id="expCancel">취소</button>
            ${canShareFiles() ? `<button class="btn" id="expShareBtn">파일 공유 (폰·파일 앱)</button>` : ''}
            <button class="btn primary" id="expRunBtn">소장본 .html 다운로드</button>
          </div>
        </div>
      </div>
    `;

    $('expBackdrop').onclick = $('expCancel').onclick = () => { host.innerHTML = ''; };
    const bakeBlob = async () => {
      const embed = $('expEmbedSwitch').checked;
      const btn = $('expRunBtn');
      const sBtn = $('expShareBtn');
      const prog = $('expProgBox');
      btn.disabled = true;
      if (sBtn) sBtn.disabled = true;
      prog.hidden = false;
      prog.textContent = '소장본 파일을 굽는 중이에요…';
      return X.buildStandaloneBookHtml(book, {
        embedImages: embed,
        customStickers: state.customStickers,
        readerPrefs: state.prefs,
        onProgress: (cur, tot) => { prog.textContent = `삽화 이미지를 박제하는 중… (${cur} / ${tot}장)`; },
      });
    };
    $('expRunBtn').onclick = async () => {
      try {
        const blob = await bakeBlob();
        S.downloadBlob(blob, `${S.fileSafeName(book.title)}_소장본.html`);
        host.innerHTML = '';
        showToast('단독 소장본 .html 파일을 저장했어요!');
      } catch (e) {
        $('expProgBox').textContent = '오류: ' + e.message;
        $('expRunBtn').disabled = false;
        if ($('expShareBtn')) $('expShareBtn').disabled = false;
      }
    };
    if ($('expShareBtn')) {
      $('expShareBtn').onclick = async () => {
        try {
          const blob = await bakeBlob();
          const fname = `${S.fileSafeName(book.title)}_소장본.html`;
          const shared = await shareFileBlob(blob, fname, book.title);
          if (!shared) S.downloadBlob(blob, fname);
          host.innerHTML = '';
        } catch (e) {
          if (e.name !== 'AbortError') $('expProgBox').textContent = '오류: ' + e.message;
          $('expRunBtn').disabled = false;
          if ($('expShareBtn')) $('expShareBtn').disabled = false;
        }
      };
    }
  }

  function openIosReaderMenuSheet(book, chapters) {
    const host = $('sheetHost');
    host.innerHTML = `
      <div class="sheet-backdrop" id="iosRdBackdrop">
        <div class="sheet" onclick="event.stopPropagation()">
          <div class="sheet-hd"><h3>${esc(book.title)}</h3></div>
          <div class="sheet-bd" style="display:flex;flex-direction:column;gap:12px">
            <div class="group">
              <div class="group-row" id="iosActSearch" style="cursor:pointer">
                <div class="grow" style="font-weight:550">🔍 이 책 전체에서 대사·단어 검색</div>
              </div>
              <div class="group-row" id="iosActFav" style="cursor:pointer">
                <div class="grow" style="font-weight:550">${book.favorite ? '★ 즐겨찾기 해제' : '☆ 즐겨찾기에 추가'}</div>
              </div>
              <div class="group-row" id="iosActCover" style="cursor:pointer">
                <div class="grow" style="font-weight:550">표지 · 띠지 꾸미기</div>
              </div>
              <div class="group-row" id="iosActQr" style="cursor:pointer">
                <div class="grow" style="font-weight:550;color:var(--accent)">1회성 암호화 QR로 다른 기기에 보내기</div>
              </div>
              <div class="group-row" id="iosActHtml" style="cursor:pointer">
                <div class="grow" style="font-weight:550">단독 소장본 (.html) 파일로 저장 · 공유</div>
              </div>
              <div class="group-row" id="iosActTxt" style="cursor:pointer">
                <div class="grow" style="font-weight:550">대화 로그 (.txt) 파일로 저장</div>
              </div>
              <div class="group-row" id="iosActMd" style="cursor:pointer">
                <div class="grow" style="font-weight:550">마크다운 로그 (.md) 파일로 저장</div>
              </div>
              <div class="group-row" id="iosActManage" style="cursor:pointer">
                <div class="grow" style="font-weight:550">삽화 오프라인 보관 · 도서 관리</div>
              </div>
            </div>
          </div>
          <div class="sheet-ft"><button class="btn primary" id="iosRdDone" style="width:100%">완료</button></div>
        </div>
      </div>
    `;
    $('iosRdBackdrop').onclick = $('iosRdDone').onclick = () => { host.innerHTML = ''; };
    $('iosActSearch').onclick = () => {
      host.innerHTML = '';
      state.rdSearchOpen = true;
      syncReaderSearchBar();
      $('rdMobileSearchInp')?.focus();
    };
    $('iosActFav').onclick = async () => { book.favorite = !book.favorite; await S.saveBook(book); updateSidebarCounts(); host.innerHTML = ''; renderReader(); };
    $('iosActCover').onclick = () => { host.innerHTML = ''; openCoverStudio(book); };
    $('iosActQr').onclick = () => { host.innerHTML = ''; openQrSyncSheet({ mode: 'send', singleBook: book }); };
    $('iosActHtml').onclick = () => { host.innerHTML = ''; openStandaloneExportSheet(book); };
    $('iosActTxt').onclick = () => {
      host.innerHTML = '';
      const blob = X.buildBookTxtLog(book, { includeMeta: true, includeUser: state.prefs.userMode !== 'hide' });
      S.downloadBlob(blob, `${S.fileSafeName(book.title)}_전체${book.stats?.turnCount || 0}턴.txt`);
      showToast('TXT 대화 로그 파일을 저장했어요!');
    };
    $('iosActMd').onclick = () => {
      host.innerHTML = '';
      const blob = X.buildBookMdLog(book, { includeMeta: true, includeUser: state.prefs.userMode !== 'hide' });
      S.downloadBlob(blob, `${S.fileSafeName(book.title)}_전체${book.stats?.turnCount || 0}턴.md`);
      showToast('Markdown(.md) 대화 로그 파일을 저장했어요!');
    };
    $('iosActManage').onclick = () => { host.innerHTML = ''; openBookDetailSheet(book); };
  }

  function openBookDetailSheet(book) {
    const host = $('sheetHost');
    const cachedCnt = Object.keys(book.offlineImages || {}).length;
    const done = isBookDone(book);
    const hasProg = Boolean((book.progress?.ratio || 0) > 0 || book.progress?.lastReadAt);
    host.innerHTML = `
      <div class="sheet-backdrop" id="dtBackdrop">
        <div class="sheet" onclick="event.stopPropagation()">
          <div class="sheet-hd"><h3>『${esc(book.title)}』 관리</h3></div>
          <div class="sheet-bd">
            <div class="group">
              <div class="group-row">
                <div class="grow">
                  <div style="font-weight:550">${book.favorite ? '★ 즐겨찾기 도서' : '☆ 즐겨찾기에 추가'}</div>
                  <div class="small sub">서재 왼쪽의 [즐겨찾기] 목록에서 빠르게 모아 볼 수 있어요</div>
                </div>
                <button class="btn ${book.favorite ? 'soft' : ''}" id="dtToggleFav">${book.favorite ? '즐겨찾기 해제' : '★ 즐겨찾기'}</button>
              </div>
              <div class="group-row">
                <div class="grow">
                  <div style="font-weight:550">읽기 상태 · 진도 관리 (${done ? '완독' : `${Math.round((book.progress?.ratio || 0) * 100)}%`})</div>
                  <div class="small sub">완독 서재로 옮기거나 처음부터 다시 읽도록 진도를 초기화해요</div>
                </div>
                <div style="display:flex;gap:5px;flex-wrap:wrap">
                  ${!done ? `<button class="btn small" id="dtMarkDone">완독 표시</button>` : ''}
                  ${hasProg ? `<button class="btn small" id="dtResetProg">진도 초기화</button>` : ''}
                </div>
              </div>
              <div class="group-row">
                <div class="grow">
                  <div style="font-weight:550">1회성 암호화 QR로 폰 · 태블릿 · PC에 보내기</div>
                  <div class="small sub">시작에 동의할 때만 1회성 종단간 암호화(AES-256) 중계로 전송되며 제작자·서버 저장은 0바이트예요</div>
                </div>
                <button class="btn primary" id="dtOpenQr">QR 보내기</button>
              </div>
              <div class="group-row">
                <div class="grow">
                  <div style="font-weight:550">표지 · 도서 정보 꾸미기</div>
                  <div class="small sub">표지 레이아웃·색상·띠지 문구·삽화 표지를 바꿔요</div>
                </div>
                <button class="btn" id="dtOpenCover">표지 꾸미기</button>
              </div>
              <div class="group-row">
                <div class="grow">
                  <div style="font-weight:550">단독 소장본 (.html) 파일로 내보내기</div>
                  <div class="small sub">리더 화면·표지·형광펜·스티커·삽화를 파일 하나로 박제해요 (네트워크 통신 0바이트 파일 이동)</div>
                </div>
                <button class="btn" id="dtOpenHtml">소장본 .html</button>
              </div>
              <div class="group-row">
                <div class="grow">
                  <div style="font-weight:550">삽화 오프라인 영구 보관 (${cachedCnt} / ${book.stats?.imageCount || 0}장 완료)</div>
                  <div class="small sub">크랙 이미지 링크가 나중에 사라져도 내 서재/폴더에서 깨지지 않게 그림을 미리 받아 둬요</div>
                </div>
                <button class="btn" id="dtArchiveImgs">그림 박제하기</button>
              </div>
              <div class="group-row">
                <div class="grow">
                  <div style="font-weight:550">대화 로그(.txt · .md) 및 원본(.book.json) 내보내기</div>
                  <div class="small sub">프롤로그부터 마지막 턴까지 전체 대화록을 텍스트·마크다운·무손실 JSON으로 저장해요</div>
                </div>
                <div style="display:flex;gap:5px;flex-wrap:wrap">
                  <button class="btn" id="dtExportTxt">TXT 저장</button>
                  <button class="btn" id="dtExportMd">MD 저장</button>
                  <button class="btn" id="dtExportJson">JSON 저장</button>
                </div>
              </div>
              <div class="group-row">
                <div class="grow">
                  <div style="font-weight:550;color:var(--down)">서재에서 이 책 지우기</div>
                  <div class="small sub">연결된 내 PC 폴더에서도 함께 삭제돼요</div>
                </div>
                <button class="btn danger" id="dtDelete">책 삭제</button>
              </div>
            </div>
          </div>
          <div class="sheet-ft"><button class="btn primary" id="dtClose">닫기</button></div>
        </div>
      </div>
    `;
    $('dtBackdrop').onclick = $('dtClose').onclick = () => { host.innerHTML = ''; };
    $('dtToggleFav').onclick = async () => {
      book.favorite = !book.favorite;
      await S.saveBook(book);
      updateSidebarCounts();
      renderMain();
      openBookDetailSheet(book);
    };
    if ($('dtMarkDone')) {
      $('dtMarkDone').onclick = async () => {
        const chs = P.splitBookChapters(book, state.prefs.turnsPerChapter);
        book.progress = {
          chapter: Math.max(0, chs.length - 1),
          scrollRatio: 1,
          pagedIndex: 0,
          turnsPerChapter: state.prefs.turnsPerChapter,
          ratio: 1,
          completed: true,
          lastReadAt: new Date().toISOString(),
        };
        await S.saveBookProgress(book);
        updateSidebarCounts();
        renderMain();
        openBookDetailSheet(book);
        showToast(`『${book.title}』을 완독으로 표시했어요!`);
      };
    }
    if ($('dtResetProg')) {
      $('dtResetProg').onclick = async () => {
        book.progress = { chapter: 0, ratio: 0, scrollRatio: 0, pagedIndex: 0, completed: false, lastReadAt: null };
        await S.saveBookProgress(book);
        updateSidebarCounts();
        renderMain();
        openBookDetailSheet(book);
        showToast('읽기 진도를 초기화했어요.');
      };
    }
    $('dtOpenQr').onclick = () => { host.innerHTML = ''; openQrSyncSheet({ mode: 'send', singleBook: book }); };
    $('dtOpenCover').onclick = () => { host.innerHTML = ''; openCoverStudio(book); };
    $('dtOpenHtml').onclick = () => { host.innerHTML = ''; openStandaloneExportSheet(book); };
    $('dtArchiveImgs').onclick = async () => {
      const btn = $('dtArchiveImgs');
      btn.disabled = true;
      const res = await S.archiveBookImages(book, (c, t) => { btn.textContent = `${c}/${t}장…`; });
      showToast(`삽화 ${res.ok}장을 오프라인 서재에 영구 보관했어요!`);
      openBookDetailSheet(book);
    };
    $('dtExportTxt').onclick = () => {
      const blob = X.buildBookTxtLog(book, { includeMeta: true, includeUser: true });
      S.downloadBlob(blob, `${S.fileSafeName(book.title)}_전체${book.stats?.turnCount || 0}턴.txt`);
      showToast('TXT 대화 로그 파일을 저장했어요!');
    };
    $('dtExportMd').onclick = () => {
      const blob = X.buildBookMdLog(book, { includeMeta: true, includeUser: true });
      S.downloadBlob(blob, `${S.fileSafeName(book.title)}_전체${book.stats?.turnCount || 0}턴.md`);
      showToast('Markdown(.md) 대화 로그 파일을 저장했어요!');
    };
    $('dtExportJson').onclick = () => {
      S.downloadBlob(new Blob([JSON.stringify(book, null, 2)], { type: 'application/json' }), `${S.fileSafeName(book.title)}.book.json`);
    };
    $('dtDelete').onclick = () => { host.innerHTML = ''; confirmDeleteBook(book); };
  }

  function confirmDeleteBook(book) {
    const host = $('sheetHost');
    host.innerHTML = `
      <div class="sheet-backdrop" id="delBackdrop">
        <div class="sheet" style="max-width:420px" onclick="event.stopPropagation()">
          <div class="sheet-hd"><h3>책을 삭제할까요?</h3></div>
          <div class="sheet-bd"><p style="margin:0" class="sub">『${esc(book.title)}』에 남긴 형광펜 메모와 표지 설정도 함께 지워져요.</p></div>
          <div class="sheet-ft">
            <button class="btn" id="delNo">취소</button>
            <button class="btn danger" id="delYes">삭제하기</button>
          </div>
        </div>
      </div>
    `;
    $('delBackdrop').onclick = $('delNo').onclick = () => { host.innerHTML = ''; };
    $('delYes').onclick = async () => {
      await S.deleteBook(book.id);
      await reloadDataFromIdb();
      host.innerHTML = '';
      showToast('서재에서 책을 삭제했어요.');
      renderMain();
    };
  }

  function openImageLightbox(book, src, origUrl, insId = null) {
    const host = $('lightboxHost');
    const ins = insId ? (book.insertedImages || []).find(x => x.id === insId) : null;
    host.innerHTML = `
      <div class="lightbox" id="lbWrap">
        <img src="${esc(src)}" alt="${esc(ins?.caption || '')}">
        ${ins ? `
          <div id="lbCapArea" style="color:rgba(255,255,255,.86);font-size:13px;max-width:min(560px,90vw);text-align:center" onclick="event.stopPropagation()">
            ${ins.caption ? `<span>${esc(ins.caption)}</span>` : `<span style="opacity:.6">캡션 없음</span>`}
          </div>
        ` : ''}
        <div style="display:flex;gap:7px;flex-wrap:wrap;justify-content:center" onclick="event.stopPropagation()">
          ${ins ? `
            <button type="button" class="btn" id="lbEditCap">✎ 캡션</button>
            <button type="button" class="btn" id="lbMoveUp">↑ 위 문단</button>
            <button type="button" class="btn" id="lbMoveDown">↓ 아래 문단</button>
            <button type="button" class="btn" id="lbAddPair">+ 옆에 사진 추가</button>
          ` : ''}
          <button type="button" class="btn primary" id="lbSetCover">이 삽화를 책 표지로 지정</button>
          ${ins ? `<button type="button" class="btn danger" id="lbDelIns">삽화 삭제</button>` : ''}
          <button type="button" class="btn" id="lbClose">닫기 (Esc)</button>
        </div>
      </div>
    `;
    $('lbWrap').onclick = $('lbClose').onclick = () => { host.innerHTML = ''; };
    $('lbSetCover').onclick = async e => {
      e.stopPropagation();
      book.cover = { ...(book.cover || {}), imageUrl: origUrl, layout: 'illust' };
      await S.saveBook(book);
      host.innerHTML = '';
      showToast('선택한 삽화를 책 표지로 지정했어요!');
    };
    if (ins) {
      $('lbEditCap').onclick = () => {
        const area = $('lbCapArea');
        if (!area) return;
        area.innerHTML = `
          <div style="display:flex;gap:6px;align-items:center;justify-content:center">
            <input class="inp" id="lbCapInp" value="${esc(ins.caption || '')}" placeholder="삽화 캡션 입력…" style="width:min(280px,65vw)">
            <button type="button" class="btn primary" id="lbCapSave">저장</button>
          </div>
        `;
        const inp = $('lbCapInp');
        inp?.focus();
        const saveFn = async () => {
          ins.caption = inp.value.trim();
          await S.saveBook(book);
          host.innerHTML = '';
          preserveReaderPositionAndRender();
          showToast('삽화 캡션을 저장했어요!');
        };
        $('lbCapSave').onclick = saveFn;
        inp.onkeydown = ev => { if (ev.key === 'Enter') saveFn(); };
      };
      $('lbMoveUp').onclick = async () => {
        const chs = P.splitBookChapters(book, state.prefs.turnsPerChapter);
        host.innerHTML = '';
        await moveInsertedImage(book, chs[state.chapterIdx], ins.id, -1);
      };
      $('lbMoveDown').onclick = async () => {
        const chs = P.splitBookChapters(book, state.prefs.turnsPerChapter);
        host.innerHTML = '';
        await moveInsertedImage(book, chs[state.chapterIdx], ins.id, 1);
      };
      $('lbAddPair').onclick = () => {
        host.innerHTML = '';
        triggerInlineImagePicker({ turnId: ins.turnId, turnNo: ins.turnNo, pIdx: ins.pIdx ?? 0, pos: ins.pos || 'after' });
      };
      $('lbDelIns').onclick = async () => {
        host.innerHTML = '';
        await deleteInsertedImage(book, ins.id);
      };
    }
  }

  // ---------- 6.4 동의 기반 1회성 종단간 암호화 QR 기기 전송 (평소 외부 통신 0바이트 · 제작자/서버 저장 0바이트) ----------
  function fmtByteSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  async function applyIncomingQrPayload(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('전송받은 데이터 형식이 올바르지 않아요.');
    if (payload.crackLibraryBackup && Array.isArray(payload.books)) {
      await S.importFullBackupPayload(payload);
      await reloadDataFromIdb();
      renderMain();
      return { kind: 'backup', count: payload.books.length };
    }
    if (payload.kind === 'singleBook' && payload.book) {
      if (Array.isArray(payload.customStickers)) {
        for (const st of payload.customStickers) {
          if (st?.id && st?.dataUrl) await S.idb.put('stickers', st);
        }
      }
      const norm = P.finalizeBook(payload.book);
      const r = await upsertImportedBook(norm);
      openBookReader(r.book.id);
      return { kind: 'singleBook', book: r.book, updated: r.updated };
    }
    if (Array.isArray(payload.turns)) {
      const norm = P.finalizeBook(payload);
      const r = await upsertImportedBook(norm);
      openBookReader(r.book.id);
      return { kind: 'singleBook', book: r.book, updated: r.updated };
    }
    throw new Error('알 수 없는 전송 데이터예요.');
  }

  function buildQrTransparencyNoticeHtml() {
    return `
      <div class="qr-consent-card">
        <div class="qr-consent-head">
          <span class="qr-consent-badge">1회성 암호화 전송 안내</span>
          <strong>아래 시작 버튼을 눌렀을 때만 1회성 암호화 중계 통로가 잠시 열려요</strong>
        </div>
        <p class="qr-consent-summary">
          평소 서재 이용 시에는 <b>대화·일기 데이터의 외부 전송이 0바이트</b>이며(웹페이지·웹폰트·외부 삽화 이미지 로드 등 일반 웹 리소스 제외), <b>제작자(운영자) 측 서버·DB·로그 저장은 아예 존재하지 않아요(0%).</b>
          QR 전송을 시작할 때만 내 브라우저에서 <b>AES-256 종단간 암호화</b>한 조각이 공개 중계 서버를 통해 상대 기기로 <b>저장 없이(Retain=0) 1회 실시간 전달</b>된 뒤 즉시 파기돼요.
        </p>
        <details class="qr-more-details">
          <summary>자세히 보기 (더보기) — 작동 원리 · 무저장 구조 · 한계와 주의사항 투명 공개</summary>
          <div class="qr-more-body">
            <div>
              <b>1. 왜 중계 서버를 거치나요?</b><br>
              QR 이미지 자체에는 약 2KB(글자 수백 자)밖에 담지 못해요. 수백~수천 턴짜리 책과 표지·형광펜·스티커를 케이블 없이 PC ↔ 아이폰/안드로이드 브라우저끼리 건네주려면 암호화된 조각을 실시간으로 패스해 줄 임시 통로(공개 WebSocket MQTT 브로커: <code>broker.emqx.io</code> / <code>broker.hivemq.com</code>)가 필요해요.
            </div>
            <div>
              <b>2. 제작자 측 &amp; 중계 서버 저장 0바이트 구조</b><br>
              • <b>제작자 측 무저장(100%)</b>: 이 웹 서재는 순수 정적 페이지(GitHub Pages)로만 돌아가며, 제작자가 운영하는 백엔드 서버·데이터베이스·애널리틱스·전송 기록 자체가 아예 없어요. 내 브라우저에도 QR 코드나 전송 이력을 일절 남기지 않아요.<br>
              • <b>종단간 암호화(AES-256-GCM)</b>: 12자리 일회용 난수 코드(<code>32^12 ≈ 115경</code> 조합 · <code>PBKDF2 30만 회</code>)로 <b>중계 채널(토픽명)과 AES-256 암호화 키를 함께 파생</b>하고, <b>대화 본문은 물론 책 제목·턴 수까지 전부 내 기기 안에서 암호화</b>한 뒤 내보내요. 중계 브로커도 암호문 외에는 내용을 절대 복호화할 수 없어요.<br>
              • <b>무보관 · 단일 브로커 우선 · 1회성 즉시 파기</b>: 평소에는 1순위 브로커 1곳만 연결(실패 시에만 예비 브로커 전환)하고 보관 옵션을 완전히 끈 상태(<code>Retain=0 · CleanSession=1 · QoS=0</code>)로 통과만 시키며, <b>1대 수신 완료 · 창 닫기 · 3분 경과 시 즉시 소켓 종료 및 메모리 0 덮어쓰기(<code>fill(0)</code>)</b>로 파기돼요. 스캔한 주소의 <code>#qr=...</code> 해시도 열자마자 주소창에서 즉시 지워져요.
            </div>
            <div>
              <b>3. 솔직한 한계 및 주의사항 (꼭 확인해 주세요)</b><br>
              • <b>네트워크 접속 IP 메타데이터</b>: 채팅 내용과 제목은 암호화되어 누구도 알 수 없지만, QR 전송을 켜 둔 몇 초~3분 동안에는 인터넷 통신 특성상 공개 중계 브로커에 <b>두 기기의 일반 네트워크 접속 정보(IP 주소·접속 시각·암호문 패킷 크기)</b>가 일반 웹사이트 접속처럼 지나가게 돼요.<br>
              • <b>코드 노출 금지</b>: QR 화면이나 12자리 코드를 공개 게시판·타인에게 보여 주면 유효시간(3분) 안에 첫 1명이 받아갈 수 있으니 반드시 <b>내 기기끼리만 스캔</b>해 주세요.<br>
              • <b>방화벽 환경</b>: 일부 회사·학교·공공 와이파이에서는 WebSocket 포트(8084/8884)가 차단되어 연결되지 않을 수 있어요.<br>
              • <b>외부 통신이 단 1바이트도 싫다면</b>: QR 대신 책의 <b>[소장본 .html]</b>이나 설정의 <b>[전체 백업 ZIP 받기]</b> 파일을 에어드롭·케이블·파일 앱으로 직접 옮기면 네트워크 중계를 전혀 거치지 않고 100% 오프라인 파일로 이동할 수 있어요.
            </div>
          </div>
        </details>
      </div>
    `;
  }

  function openQrSyncSheet({ mode = 'send', singleBook = null, autoCode = '' } = {}) {
    if (!Q) {
      showToast('QR 모듈을 불러오지 못했어요. 새로고침 후 다시 시도해 주세요.');
      return;
    }
    closeActiveQrSession();

    const canSendAny = Boolean(singleBook || state.books.length > 0);
    let curTab = (mode === 'receive' || !canSendAny) ? 'receive' : 'send';
    let sendScope = singleBook ? 'single' : 'all'; // 'all' | 'single'
    let senderConsented = false; // 명시적으로 시작 버튼을 누르기 전에는 WebSocket 연결 0바이트!
    let prefillCode = Q.normalizeOneTimeCode(autoCode || '');

    const host = $('sheetHost');
    const closeSheet = () => {
      closeActiveQrSession();
      host.innerHTML = '';
    };

    function buildOutgoingPayload() {
      if (sendScope === 'single' && singleBook) {
        const usedIds = new Set((singleBook.stickers || []).map(s => s.stickerId));
        const usedCustom = state.customStickers.filter(c => usedIds.has(c.id));
        return {
          payloadObj: {
            kind: 'singleBook',
            book: singleBook,
            customStickers: usedCustom,
          },
          summary: `『${singleBook.title}』 (${singleBook.stats?.turnCount || 0}턴)`,
        };
      }
      return {
        payloadObj: {
          crackLibraryBackup: 1,
          exportedAt: new Date().toISOString(),
          prefs: state.prefs,
          books: state.books,
          diary: [...state.diaryMap.values()],
          stickers: state.customStickers,
        },
        summary: `전체 서재 (책 ${state.books.length}권 · 일기 ${state.diaryMap.size}개)`,
      };
    }

    function renderModalShell() {
      const inApp = Q.detectInAppBrowser();
      const inAppBanner = inApp.isInApp ? `
        <div class="qr-inapp-warn">
          <strong>인앱 브라우저(${esc(inApp.appName || '앱 내장 뷰어')})에서 열렸어요!</strong>
          <div>카톡·인스타 등 앱 안쪽 브라우저에서 받으면 앱을 닫을 때 서재 데이터가 지워질 수 있어요. 내 폰에 영구 소장하려면 기본 브라우저(아이폰 <b>Safari</b> · 안드로이드 <b>Chrome</b>)에서 열어 주세요.</div>
          ${inApp.isAndroid ? `<div style="margin-top:7px"><button type="button" class="btn primary small" id="qrOpenExtChrome">안드로이드 Chrome으로 바로 열기</button></div>` : ''}
        </div>
      ` : '';

      let scopeBarHtml = '';
      if (curTab === 'send' && singleBook && state.books.length > 1) {
        scopeBarHtml = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <span class="small sub">보낼 범위</span>
            <div class="seg" id="qrScopeSeg">
              <button type="button" data-sc="single" class="${sendScope === 'single' ? 'on' : ''}">이 책 1권만</button>
              <button type="button" data-sc="all" class="${sendScope === 'all' ? 'on' : ''}">전체 서재 (${state.books.length}권)</button>
            </div>
          </div>
        `;
      }

      let bodyInnerHtml = '';
      if (curTab === 'send') {
        if (!canSendAny) {
          bodyInnerHtml = `
            <div class="empty-state" style="padding:22px 12px">
              <h3 style="font-size:15px">아직 보낼 책이 서재에 없어요</h3>
              <p class="small sub">먼저 채팅 파일을 불러오거나, 위에서 <b>[QR · 코드로 받기]</b> 탭을 눌러 다른 기기에서 책을 받아 보세요.</p>
            </div>
          `;
        } else if (!senderConsented) {
          const preview = buildOutgoingPayload();
          const approxBytes = new TextEncoder().encode(JSON.stringify(preview.payloadObj)).length;
          bodyInnerHtml = `
            ${scopeBarHtml}
            <div class="group">
              <div class="group-row">
                <div class="grow">
                  <div style="font-weight:620">${esc(preview.summary)}</div>
                  <div class="small sub">예상 원본 크기 약 ${fmtByteSize(approxBytes)} (전송 시 gzip 압축 + AES-256 암호화 적용 · 현재 중계 서버 미연결 상태)</div>
                </div>
                <span class="tag">대기 중 (0 B)</span>
              </div>
            </div>
            <button type="button" class="btn primary big" id="qrAgreeStartSend" style="width:100%;justify-content:center;padding:11px 16px;font-weight:650">
              위 설명 확인 · 1회성 암호화 QR 생성하기
            </button>
            <div class="small sub" style="text-align:center">
              중계 연결 없이 파일로 직접 옮기려면 책의 <b>[소장본 .html]</b> 또는 설정의 <b>[전체 백업 ZIP 받기]</b>를 이용해 주세요.
            </div>
          `;
        } else {
          bodyInnerHtml = `
            ${scopeBarHtml}
            <div class="qr-box-wrap" id="qrLiveSendBox">
              <div class="small sub">1회용 12자리 암호화 키와 QR을 준비하는 중…</div>
            </div>
          `;
        }
      } else {
        bodyInnerHtml = `
          ${inAppBanner}
          <div style="display:flex;flex-direction:column;gap:10px">
            <div class="small sub" style="line-height:1.55">
              보내는 기기(PC·폰·태블릿) 화면에 띄운 <b>QR을 기본 카메라로 스캔</b>하거나, 아래에 <b>12자리 일회용 코드</b>를 입력한 뒤 시작 버튼을 눌러 주세요. (버튼을 누르기 전까지는 외부 서버에 연결되지 않아요)
            </div>
            <input class="inp qr-pin-input" id="qrRxCodeInp" type="text" inputmode="latin" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="18" placeholder="ABCD - EFGH - 2345" value="${esc(Q.formatTransferCode(prefillCode))}">
            <button type="button" class="btn primary big" id="qrAgreeStartRx" style="width:100%;justify-content:center;padding:11px 16px;font-weight:650">
              위 설명 확인 · 암호화 연결로 지금 받기
            </button>
            <div id="qrLiveRxStatus" class="small sub" style="text-align:center;min-height:20px"></div>
            <div class="prog-bar" id="qrRxProgWrap" hidden><i id="qrRxProgFill" style="width:0%"></i></div>
          </div>
        `;
      }

      host.innerHTML = `
        <div class="sheet-backdrop" id="qrBackdrop">
          <div class="sheet" style="max-width:520px" onclick="event.stopPropagation()">
            <div class="sheet-hd">
              <h3>1회성 암호화 QR 기기 전송</h3>
              <button type="button" class="tbtn icon" id="qrHeadClose" aria-label="닫기">✕</button>
            </div>
            <div class="sheet-bd" style="display:flex;flex-direction:column;gap:13px">
              <div class="seg" id="qrModeSeg" style="display:flex;width:100%">
                <button type="button" style="flex:1" data-qm="send" class="${curTab === 'send' ? 'on' : ''}">다른 기기로 보내기</button>
                <button type="button" style="flex:1" data-qm="receive" class="${curTab === 'receive' ? 'on' : ''}">QR · 코드로 받기</button>
              </div>
              ${buildQrTransparencyNoticeHtml()}
              ${bodyInnerHtml}
            </div>
            <div class="sheet-ft">
              <button type="button" class="btn" id="qrFootClose">닫기 (연결 즉시 종료)</button>
            </div>
          </div>
        </div>
      `;

      $('qrBackdrop').onclick = closeSheet;
      $('qrHeadClose').onclick = closeSheet;
      $('qrFootClose').onclick = closeSheet;

      $('qrModeSeg').onclick = e => {
        const nextM = e.target.closest('button')?.dataset?.qm;
        if (!nextM || nextM === curTab) return;
        closeActiveQrSession();
        senderConsented = false;
        curTab = nextM;
        renderModalShell();
      };

      if ($('qrScopeSeg')) {
        $('qrScopeSeg').onclick = e => {
          const sc = e.target.closest('button')?.dataset?.sc;
          if (!sc || sc === sendScope) return;
          closeActiveQrSession();
          sendScope = sc;
          renderModalShell();
          if (senderConsented) bootSender();
        };
      }

      if ($('qrOpenExtChrome')) {
        $('qrOpenExtChrome').onclick = () => {
          const codeNow = Q.normalizeOneTimeCode($('qrRxCodeInp')?.value || prefillCode);
          const target = codeNow.length === 12
            ? `${location.origin}${location.pathname}#qr=${codeNow}`
            : `${location.origin}${location.pathname}`;
          Q.openExternalChromeOnAndroid(target);
        };
      }

      if ($('qrAgreeStartSend')) {
        $('qrAgreeStartSend').onclick = () => {
          senderConsented = true;
          renderModalShell();
          bootSender();
        };
      }

      if ($('qrRxCodeInp')) {
        const inp = $('qrRxCodeInp');
        inp.oninput = () => {
          const norm = Q.normalizeOneTimeCode(inp.value);
          prefillCode = norm;
          inp.value = Q.formatTransferCode(norm);
        };
        inp.onkeydown = e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            $('qrAgreeStartRx')?.click();
          }
        };
      }

      if ($('qrAgreeStartRx')) {
        $('qrAgreeStartRx').onclick = () => bootReceiver();
      }
    }

    async function bootSender() {
      closeActiveQrSession();
      const box = $('qrLiveSendBox');
      if (!box) return;
      try {
        const { payloadObj, summary } = buildOutgoingPayload();
        const sess = await Q.startSenderSession({
          payloadObj,
          summary,
          onState: st => {
            const statusEl = $('qrSendPhaseTxt');
            const barWrap = $('qrSendProgWrap');
            const barFill = $('qrSendProgFill');
            if (!statusEl) return;
            if (st.phase === 'connecting') {
              statusEl.textContent = '암호화 임시 중계 채널을 여는 중…';
            } else if (st.phase === 'waiting') {
              statusEl.textContent = '연결 준비 완료! 받는 기기(폰·태블릿) 카메라로 스캔하거나 12자리 코드를 입력해 주세요 (3분 후 자동 파기)';
            } else if (st.phase === 'preparing') {
              statusEl.textContent = '받는 기기 확인됨 · 데이터를 압축하고 AES-256으로 암호화하는 중…';
              if (barWrap) barWrap.hidden = false;
              if (barFill) barFill.style.width = '4%';
            } else if (st.phase === 'sending') {
              statusEl.textContent = `종단간 암호화 전송 중… (${st.progress || 0}%)`;
              if (barWrap) barWrap.hidden = false;
              if (barFill) barFill.style.width = `${st.progress || 0}%`;
            } else if (st.phase === 'done') {
              statusEl.textContent = '✓ 1회 전송 완료! 중계 연결과 임시 암호화 버퍼를 즉시 파기했어요.';
              if (barWrap) barWrap.hidden = false;
              if (barFill) barFill.style.width = '100%';
              showToast('다른 기기로 암호화 전송을 완료하고 연결을 닫았어요!');
            } else if (st.phase === 'expired' || st.phase === 'error') {
              statusEl.textContent = st.message || '연결이 종료되었어요.';
            }
          },
        });
        activeQrSession = sess;
        if (!$('qrLiveSendBox')) { sess.close(); return; }

        $('qrLiveSendBox').innerHTML = `
          <div class="small" style="font-weight:620">${esc(summary)} · 원본 ${fmtByteSize(sess.rawBytesLength)}</div>
          <div class="qr-svg-card">${sess.qrSvg}</div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:center">
            <div class="qr-code-pill" title="일회용 12자리 암호화 키"><span class="qr-code-num">${esc(sess.formattedCode)}</span></div>
            <span class="tag blue num" id="qrExpireCountdown">03:00 남음</span>
          </div>
          <div id="qrSendPhaseTxt" class="small sub" style="max-width:410px;line-height:1.5">암호화 임시 중계 채널을 여는 중…</div>
          <div class="prog-bar" id="qrSendProgWrap" style="width:100%" hidden><i id="qrSendProgFill" style="width:0%"></i></div>
          <div style="display:flex;gap:7px;flex-wrap:wrap;justify-content:center;margin-top:2px">
            <button type="button" class="btn small" id="qrCopyCodeBtn">12자리 코드 복사</button>
            <button type="button" class="btn small" id="qrCopyLinkBtn">일회용 링크 복사</button>
            <button type="button" class="btn small" id="qrRegenBtn">새 QR 재발급</button>
            <button type="button" class="btn danger small" id="qrStopNowBtn">연결 즉시 끊기</button>
          </div>
        `;

        if (sess.expiresAt) {
          const tickCountdown = () => {
            const el = $('qrExpireCountdown');
            if (!el) { clearInterval(qrCountdownTimer); qrCountdownTimer = 0; return; }
            const remSec = Math.max(0, Math.ceil((sess.expiresAt - Date.now()) / 1000));
            const mm = String(Math.floor(remSec / 60)).padStart(2, '0');
            const ss = String(remSec % 60).padStart(2, '0');
            el.textContent = remSec > 0 ? `${mm}:${ss} 남음` : '만료됨';
            if (remSec <= 0) { clearInterval(qrCountdownTimer); qrCountdownTimer = 0; }
          };
          tickCountdown();
          qrCountdownTimer = setInterval(tickCountdown, 1000);
        }

        $('qrCopyCodeBtn').onclick = async () => {
          try { await navigator.clipboard.writeText(sess.code); showToast('12자리 일회용 코드를 복사했어요!'); } catch (_) {}
        };
        $('qrCopyLinkBtn').onclick = async () => {
          try { await navigator.clipboard.writeText(sess.qrUrl); showToast('일회용 전송 링크를 복사했어요! (내 기기에서만 열어 주세요)'); } catch (_) {}
        };
        $('qrRegenBtn').onclick = () => bootSender();
        $('qrStopNowBtn').onclick = () => {
          closeActiveQrSession();
          senderConsented = false;
          renderModalShell();
          showToast('중계 연결을 즉시 끊고 일회용 키를 파기했어요.');
        };
      } catch (err) {
        if ($('qrLiveSendBox')) {
          $('qrLiveSendBox').innerHTML = `<div class="small" style="color:var(--down)">오류: ${esc(err.message || err)}</div>`;
        }
      }
    }

    async function bootReceiver() {
      closeActiveQrSession();
      const rawInput = $('qrRxCodeInp')?.value || prefillCode;
      const cleanCode = Q.normalizeOneTimeCode(rawInput);
      const statusEl = $('qrLiveRxStatus');
      const progWrap = $('qrRxProgWrap');
      const progFill = $('qrRxProgFill');
      const btn = $('qrAgreeStartRx');

      if (cleanCode.length !== 12) {
        if (statusEl) statusEl.innerHTML = `<span style="color:var(--down)">보내는 화면에 적힌 12자리 일회용 코드(영문·숫자)를 입력해 주세요.</span>`;
        $('qrRxCodeInp')?.focus();
        return;
      }

      if (btn) btn.disabled = true;
      if (progWrap) progWrap.hidden = false;
      if (progFill) progFill.style.width = '3%';

      try {
        activeQrSession = await Q.startReceiverSession({
          code: cleanCode,
          onState: st => {
            if (!statusEl) return;
            if (st.phase === 'connecting') {
              statusEl.textContent = '암호화 중계 채널에 연결하는 중…';
            } else if (st.phase === 'handshaking') {
              statusEl.textContent = '보내는 기기와 암호화 키를 대조하는 중…';
              if (progFill) progFill.style.width = '6%';
            } else if (st.phase === 'receiving') {
              statusEl.textContent = `${st.summary ? `${st.summary} · ` : ''}암호화 조각 수신 및 복호화 중… (${st.progress || 0}%)`;
              if (progFill) progFill.style.width = `${st.progress || 0}%`;
            } else if (st.phase === 'done') {
              statusEl.textContent = '✓ 복호화 및 서재 저장 완료! 중계 연결을 즉시 닫았어요.';
              if (progFill) progFill.style.width = '100%';
            } else if (st.phase === 'error') {
              statusEl.innerHTML = `<span style="color:var(--down)">${esc(st.message || '전송에 실패했어요.')}</span>`;
              if (btn) btn.disabled = false;
            }
          },
          onPayload: async payload => {
            const res = await applyIncomingQrPayload(payload);
            closeSheet();
            if (res.kind === 'backup') {
              showToast(`암호화 QR로 서재 도서 ${res.count}권을 안전하게 받았어요!`);
            } else if (res.book) {
              showToast(`암호화 QR로 『${res.book.title}』 책을 안전하게 받았어요!`);
            }
          },
        });
      } catch (err) {
        if (statusEl) statusEl.innerHTML = `<span style="color:var(--down)">${esc(err.message || err)}</span>`;
        if (btn) btn.disabled = false;
      }
    }

    renderModalShell();
  }

  function checkUrlQrHash() {
    const h = String(location.hash || '');
    const m = h.match(/^#qr=([A-Za-z0-9_-]{8,20})$/i);
    if (!m) return;
    const scannedCode = Q.normalizeOneTimeCode(m[1]);
    // 주소창과 브라우저 히스토리에서 일회용 코드 해시(#qr=...)를 즉시 소거
    try {
      history.replaceState(null, '', location.pathname + location.search);
    } catch (_) {
      location.hash = '';
    }
    if (scannedCode) {
      // 자동 연결하지 않고 먼저 안내문·더보기 설명을 확인할 수 있도록 동의 대기 상태로 시트 오픈
      openQrSyncSheet({ mode: 'receive', autoCode: scannedCode });
    }
  }

  // ---------- 6.5 앱 설치 안내 (평소 외부 서버 통신 0바이트 · 100% 내 기기 로컬) ----------
  function syncInstallButtonsVisibility() {
    const sideBtn = $('btnInstallAppSide');
    if (sideBtn) sideBtn.hidden = isRunningStandalone();
  }

  async function triggerAppInstall() {
    if (isRunningStandalone()) {
      showToast('이미 독립 앱으로 설치되어 실행 중이에요!');
      return;
    }
    if (deferredInstallPrompt) {
      try {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice?.outcome === 'accepted') {
          deferredInstallPrompt = null;
          showToast('크랙 라이브러리를 앱으로 설치했어요!');
        }
        return;
      } catch (_) {}
    }
    openInstallGuideSheet();
  }

  function openInstallGuideSheet() {
    const host = $('sheetHost');
    const ua = navigator.userAgent || '';
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isIosChrome = isIOS && /CriOS/i.test(ua);

    host.innerHTML = `
      <div class="sheet-backdrop" id="instBackdrop">
        <div class="sheet" style="max-width:480px" onclick="event.stopPropagation()">
          <div class="sheet-hd"><h3>바탕화면 · 홈 화면에 앱으로 설치하기</h3></div>
          <div class="sheet-bd" style="display:flex;flex-direction:column;gap:12px">
            <div class="group">
              <div class="group-row" style="${!isIOS && !isAndroid ? 'background:color-mix(in srgb,var(--accent) 8%,transparent)' : ''}">
                <div class="grow">
                  <div style="font-weight:620">💻 PC 크롬 · 엣지 · 웨일 ${!isIOS && !isAndroid ? '(현재 기기)' : ''}</div>
                  <div class="small sub" style="margin-top:3px">브라우저 오른쪽 맨 위 <b>⋮ 메뉴 → [전송, 공유, 저장] → [페이지 앱으로 설치...]</b>를 누르면 바탕화면·독(Dock)에 진짜 앱으로 깔려요.</div>
                </div>
              </div>
              <div class="group-row" style="${isIOS ? 'background:color-mix(in srgb,var(--accent) 8%,transparent)' : ''}">
                <div class="grow">
                  <div style="font-weight:620">📱 아이폰 · 아이패드 ${isIosChrome ? '(크롬 사용 중)' : isIOS ? '(사파리 사용 중)' : '(사파리 · 크롬)'}</div>
                  <div class="small sub" style="margin-top:3px">
                    • <b>아이폰 사파리</b>: 화면 아래쪽 <b>공유(↑) 아이콘 → [홈 화면에 추가]</b><br>
                    • <b>아이폰 크롬</b>: 주소창 오른쪽 <b>공유(↑) 아이콘 → [더보기(⋯)] → [홈 화면에 추가]</b>
                  </div>
                </div>
              </div>
              <div class="group-row" style="${isAndroid ? 'background:color-mix(in srgb,var(--accent) 8%,transparent)' : ''}">
                <div class="grow">
                  <div style="font-weight:620">🤖 안드로이드 (크롬 · 삼성 인터넷)</div>
                  <div class="small sub" style="margin-top:3px">오른쪽 위 <b>⋮ 메뉴 → [홈 화면에 추가] → [설치]</b>(삼성 인터넷은 하단 <b>≡ → 현재 페이지 추가 → 홈 화면</b>)를 누르면 앱처럼 설치돼요.</div>
                </div>
              </div>
            </div>
          </div>
          <div class="sheet-ft"><button class="btn primary" id="instClose" style="min-width:96px">확인</button></div>
        </div>
      </div>
    `;
    $('instBackdrop').onclick = $('instClose').onclick = () => { host.innerHTML = ''; };
  }

  // ---------- 6.8 모든 채팅방(전체 도서) 로그 전체 내보내기 시트 ----------
  function openBulkLogExportSheet(preselectedBooks = null) {
    if (!state.books.length) {
      showToast('아직 서재에 담긴 채팅방(도서)이 없어요. 먼저 채팅을 불러오거나 크랙에서 보내 주세요!');
      return;
    }

    const host = $('sheetHost');
    const sortedBooks = [...state.books].sort((a, b) => {
      const ta = new Date(a.progress?.lastReadAt || a.updatedAt || 0).getTime();
      const tb = new Date(b.progress?.lastReadAt || b.updatedAt || 0).getTime();
      return tb - ta;
    });

    const selectedIds = new Set(
      (Array.isArray(preselectedBooks) && preselectedBooks.length ? preselectedBooks : sortedBooks).map(b => b.id)
    );
    let format = 'txt';
    let filterQuery = '';
    let includeMeta = true;
    let includeUser = true;
    let embedImages = true;
    let busy = false;

    const FORMAT_HINTS = {
      txt: '턴 구분선(===== TURN N =====)이 정리된 표준 텍스트 로그(.txt)로 모든 방을 묶어 저장해요. 크랙 라이브러리 재불러오기도 100% 호환돼요.',
      md: '노션·옵시디언·메모 앱에서 읽기 좋은 마크다운(.md) 로그로 모든 채팅방을 묶어 저장해요.',
      html: '표지·형광펜·다꾸 스티커·목차·검색이 모두 살아 있는 오프라인 단독 소장본(.html)으로 각 채팅방을 개별 박제해 묶어 드려요.',
      json: '표지·형광펜·스티커·삽화·장기기억이 무손실로 담긴 원본(.book.json) 파일들로 내보내요.',
      all: 'TXT + MD + 단독 소장본 HTML + 원본 JSON 4가지 형식을 폴더별(txt/, md/, html/, json/)로 한 번에 모두 담아 드려요.',
    };

    host.innerHTML = `
      <div class="sheet-backdrop" id="bulkExpBackdrop">
        <div class="sheet" style="max-width:620px" onclick="event.stopPropagation()">
          <div class="sheet-hd">
            <h3>모든 채팅방 로그 전체 내보내기 (.zip)</h3>
            <span class="tag blue" id="bulkSelBadge"></span>
          </div>
          <div class="sheet-bd" style="display:flex;flex-direction:column;gap:14px">
            <div>
              <div style="font-weight:620;margin:0 2px 6px;font-size:12.5px">1. 내보낼 로그 형식</div>
              <div class="seg" id="bulkFmtSeg" style="display:flex;width:100%;flex-wrap:wrap">
                <button type="button" data-fmt="txt" class="on" style="flex:1">TXT (.txt)</button>
                <button type="button" data-fmt="md" style="flex:1">Markdown (.md)</button>
                <button type="button" data-fmt="html" style="flex:1">소장본 (.html)</button>
                <button type="button" data-fmt="json" style="flex:1">원본 (.json)</button>
                <button type="button" data-fmt="all" style="flex:1">통합팩 (전부)</button>
              </div>
              <div class="small sub" id="bulkFmtHint" style="margin:6px 2px 0">${esc(FORMAT_HINTS.txt)}</div>
            </div>

            <div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 2px 6px;flex-wrap:wrap">
                <span style="font-weight:620;font-size:12.5px">2. 내보낼 채팅방(도서) 선택</span>
                <div style="display:flex;gap:5px;flex-wrap:wrap">
                  <button type="button" class="btn small" id="bulkPickAll">전체 선택</button>
                  <button type="button" class="btn small" id="bulkPickFav">★ 즐겨찾기만</button>
                  <button type="button" class="btn small" id="bulkPickNone">전체 해제</button>
                </div>
              </div>
              <input type="search" class="inp" id="bulkSearchInp" placeholder="제목 · 부제 검색으로 필터…" style="width:100%;margin-bottom:7px">
              <div class="group" id="bulkBookList" style="max-height:208px;overflow-y:auto"></div>
            </div>

            <div>
              <div style="font-weight:620;margin:0 2px 6px;font-size:12.5px">3. 포함 옵션</div>
              <div class="group">
                <div class="group-row">
                  <div class="grow">
                    <div style="font-weight:550">유저노트 · 장기기억 · 통계 머리말 포함</div>
                    <div class="small sub">TXT · MD 로그 상단에 작품 정보, 유저노트, 장기기억 요약, 턴/글자 수를 함께 기록해요</div>
                  </div>
                  <input type="checkbox" class="switch" id="bulkOptMeta" checked>
                </div>
                <div class="group-row">
                  <div class="grow">
                    <div style="font-weight:550">내가 보낸 채팅(나) 함께 내보내기</div>
                    <div class="small sub">끄면 내 입력은 빼고 AI 서술만 순수 웹소설 본문처럼 내보내요</div>
                  </div>
                  <input type="checkbox" class="switch" id="bulkOptUser" checked>
                </div>
                <div class="group-row" id="bulkRowEmbed" hidden>
                  <div class="grow">
                    <div style="font-weight:550">단독 소장본(.html)에 본문 삽화 오프라인 영구 박제</div>
                    <div class="small sub">외부 이미지 링크가 만료되어도 그림이 평생 깨지지 않게 HTML 파일 안에 함께 구워 넣어요</div>
                  </div>
                  <input type="checkbox" class="switch" id="bulkOptEmbed" checked>
                </div>
              </div>
            </div>

            <div id="bulkProgWrap" hidden style="background:var(--panel);border-radius:9px;padding:10px 12px;box-shadow:0 0 0 .5px var(--sep-strong)">
              <div class="small" id="bulkProgTxt" style="font-weight:550;margin-bottom:6px">로그 파일을 준비하는 중…</div>
              <div style="height:6px;border-radius:999px;background:var(--seg-bg);overflow:hidden">
                <div id="bulkProgFill" style="height:100%;width:3%;background:var(--accent);transition:width .18s ease"></div>
              </div>
            </div>
          </div>
          <div class="sheet-ft">
            <button class="btn" id="bulkCancelBtn">취소</button>
            ${canShareFiles() ? `<button class="btn" id="bulkShareBtn">파일 공유</button>` : ''}
            <button class="btn primary" id="bulkRunBtn">전체 로그 ZIP 다운로드</button>
          </div>
        </div>
      </div>
    `;

    const getVisibleBooks = () => {
      const q = filterQuery.trim().toLowerCase();
      if (!q) return sortedBooks;
      return sortedBooks.filter(b =>
        (b.title || '').toLowerCase().includes(q) ||
        (b.subtitle || '').toLowerCase().includes(q) ||
        (b.author || '').toLowerCase().includes(q)
      );
    };

    const syncSummaryUi = () => {
      const picked = sortedBooks.filter(b => selectedIds.has(b.id));
      const sumTurns = picked.reduce((acc, b) => acc + (b.stats?.turnCount || 0), 0);
      $('bulkSelBadge').textContent = `선택 ${picked.length} / 전체 ${sortedBooks.length}권 · ${sumTurns.toLocaleString('ko-KR')}턴`;
      $('bulkRowEmbed').hidden = !(format === 'html' || format === 'all');
      $('bulkFmtHint').textContent = FORMAT_HINTS[format] || '';
      $('bulkRunBtn').disabled = busy || picked.length === 0;
      if ($('bulkShareBtn')) $('bulkShareBtn').disabled = busy || picked.length === 0;
    };

    const paintBookChecklist = () => {
      const vis = getVisibleBooks();
      const box = $('bulkBookList');
      if (!vis.length) {
        box.innerHTML = `<div style="padding:16px;text-align:center" class="small sub">검색어와 일치하는 채팅방이 없어요.</div>`;
        syncSummaryUi();
        return;
      }
      box.innerHTML = vis.map(b => `
        <label class="group-row" style="cursor:pointer;min-height:38px;padding:8px 12px">
          <input type="checkbox" data-bulk-bid="${esc(b.id)}" ${selectedIds.has(b.id) ? 'checked' : ''} ${busy ? 'disabled' : ''}>
          <div class="grow">
            <div style="font-weight:560;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
              ${b.favorite ? '<span style="color:#f5a623">★</span> ' : ''}${esc(b.title)}
              ${b.subtitle && b.subtitle !== b.title ? `<span class="sub" style="font-weight:400"> · ${esc(b.subtitle)}</span>` : ''}
            </div>
          </div>
          <span class="small sub num" style="white-space:nowrap">${(b.stats?.turnCount || 0).toLocaleString('ko-KR')}턴 · ${(((b.stats?.charCount || 0) / 1000)).toFixed(1)}천 자</span>
        </label>
      `).join('');
      syncSummaryUi();
    };

    const closeBulkSheet = () => {
      if (busy) return;
      host.innerHTML = '';
    };
    $('bulkExpBackdrop').onclick = closeBulkSheet;
    $('bulkCancelBtn').onclick = closeBulkSheet;

    $('bulkFmtSeg').onclick = e => {
      if (busy) return;
      const btn = e.target.closest('button[data-fmt]');
      if (!btn) return;
      format = btn.dataset.fmt;
      $('bulkFmtSeg').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.fmt === format));
      syncSummaryUi();
    };

    $('bulkBookList').addEventListener('change', e => {
      const cb = e.target.closest('input[data-bulk-bid]');
      if (!cb) return;
      if (cb.checked) selectedIds.add(cb.dataset.bulkBid);
      else selectedIds.delete(cb.dataset.bulkBid);
      syncSummaryUi();
    });

    $('bulkSearchInp').oninput = e => {
      filterQuery = e.target.value || '';
      paintBookChecklist();
    };

    $('bulkPickAll').onclick = () => {
      if (busy) return;
      for (const b of getVisibleBooks()) selectedIds.add(b.id);
      paintBookChecklist();
    };
    $('bulkPickFav').onclick = () => {
      if (busy) return;
      const favs = sortedBooks.filter(b => b.favorite);
      if (!favs.length) {
        showToast('즐겨찾기(★)로 표시된 도서가 아직 없어요.');
        return;
      }
      selectedIds.clear();
      for (const b of favs) selectedIds.add(b.id);
      paintBookChecklist();
    };
    $('bulkPickNone').onclick = () => {
      if (busy) return;
      for (const b of getVisibleBooks()) selectedIds.delete(b.id);
      paintBookChecklist();
    };

    $('bulkOptMeta').onchange = e => { includeMeta = e.target.checked; };
    $('bulkOptUser').onchange = e => { includeUser = e.target.checked; };
    $('bulkOptEmbed').onchange = e => { embedImages = e.target.checked; };

    const runArchiveExport = async (shareMode = false) => {
      const targets = sortedBooks.filter(b => selectedIds.has(b.id));
      if (!targets.length || busy) return;
      busy = true;
      $('bulkProgWrap').hidden = false;
      $('bulkCancelBtn').disabled = true;
      paintBookChecklist();

      try {
        const res = await X.exportBooksLogsArchive(targets, {
          format,
          includeMeta,
          includeUser,
          embedImages: (format === 'html' || format === 'all') ? embedImages : false,
          customStickers: state.customStickers,
          readerPrefs: state.prefs,
          onProgress: st => {
            const pct = Math.max(4, Math.round((st.current / Math.max(1, st.total)) * 100));
            if ($('bulkProgFill')) $('bulkProgFill').style.width = `${st.phase === 'zip' ? 98 : pct}%`;
            if ($('bulkProgTxt')) {
              if (st.phase === 'zip') {
                $('bulkProgTxt').textContent = `총 ${st.total}권의 로그 파일을 ZIP으로 압축하는 중…`;
              } else if (st.phase === 'image') {
                $('bulkProgTxt').textContent = `[${st.current} / ${st.total}] 『${st.title}』 삽화 박제 중… (${st.imgCur}/${st.imgTot}장)`;
              } else {
                $('bulkProgTxt').textContent = `[${st.current} / ${st.total}] 『${st.title}』 전체 로그 변환 중…`;
              }
            }
          },
        });

        if (shareMode) {
          const shared = await shareFileBlob(res.blob, res.filename, '크랙 라이브러리 전체 채팅 로그');
          if (!shared) S.downloadBlob(res.blob, res.filename);
        } else {
          S.downloadBlob(res.blob, res.filename);
        }
        busy = false;
        host.innerHTML = '';
        showToast(`채팅방 ${res.count}개(총 ${res.totalTurns.toLocaleString('ko-KR')}턴) 전체 로그를 내보냈어요!`);
      } catch (err) {
        busy = false;
        $('bulkCancelBtn').disabled = false;
        paintBookChecklist();
        if (err.name !== 'AbortError' && $('bulkProgTxt')) {
          $('bulkProgTxt').textContent = '오류: ' + (err.message || err);
        }
      }
    };

    $('bulkRunBtn').onclick = () => runArchiveExport(false);
    if ($('bulkShareBtn')) $('bulkShareBtn').onclick = () => runArchiveExport(true);

    paintBookChecklist();
  }

  // ---------- 7. 소장 · 연동 설정 화면 ----------
  function renderSettingsView() {
    $('tbHeading').textContent = '소장 · 연동 설정';
    $('tbSub').textContent = '100% 내 기기 로컬 보관 · 전체 파일 백업 · 크랙 원클릭 연동 스크립트';
    $('tbTools').innerHTML = '';

    const liveFolder = S.getFolderName();
    const userscriptUrl = new URL('userscript/crack-library.user.js', location.href).href;

    const pcFolderSection = CAN_PICK_DIR ? `
      <div>
        <div style="font-weight:650;margin:0 2px 8px">1. 내 컴퓨터 폴더 영구 소장 (권장 · PC)</div>
        <div class="group">
          <div class="group-row">
            <div class="grow">
              <div style="font-weight:550">${liveFolder ? `연결됨: 📁 ${esc(liveFolder)}` : '내 PC의 서재 폴더 연결하기'}</div>
              <div class="small sub">지정한 내 컴퓨터 폴더 안에 모든 책(<code>books/</code>), 플레이 다이어리(<code>diary/</code>), 내 스티커가 파일로 실시간 자동 저장돼요. 브라우저 캐시를 지워도 절대 날아가지 않아요.</div>
            </div>
            <div style="display:flex;gap:6px">
              <button class="btn ${liveFolder ? '' : 'primary'}" id="stConnectFolder">${liveFolder ? '다른 폴더 고르기' : '폴더 선택하기'}</button>
              ${liveFolder ? `<button class="btn" id="stDisconnectFolder">연결 해제</button>` : ''}
            </div>
          </div>
        </div>
      </div>
    ` : '';

    $('mainView').innerHTML = `
      <div style="max-width:760px;margin:0 auto;display:flex;flex-direction:column;gap:22px">
        ${pcFolderSection}

        <div>
          <div style="font-weight:650;margin:0 2px 8px">${CAN_PICK_DIR ? '2.' : '1.'} 모든 채팅방 로그 내보내기 · 파일 백업 & 기기 간 이동</div>
          <div class="group">
            <div class="group-row">
              <div class="grow">
                <div style="font-weight:550">모든 채팅방 로그 전체 내보내기 (TXT · MD · 단독 소장본 HTML · JSON)</div>
                <div class="small sub">서재에 담긴 모든 채팅방(${state.books.length}권)의 프롤로그~마지막 턴 전체 대화 로그를 <b>TXT · Markdown(.md) · 단독 소장본(.html) · JSON · 통합팩</b> 중 원하는 형식으로 한 번에 묶어(.zip) 저장해요.</div>
              </div>
              <button class="btn primary" id="stExportAllLogs">전체 로그 내보내기</button>
            </div>
            <div class="group-row">
              <div class="grow">
                <div style="font-weight:550">1회성 종단간 암호화 QR · 코드 전송 (케이블 없이 PC ↔ 폰 이동)</div>
                <div class="small sub">시작 버튼을 눌렀을 때만 12자리 일회용 키(<code>AES-256</code>)로 암호화해 무저장(<code>Retain=0</code>) 임시 중계로 1회 전달하고 즉시 파기해요. 제작자 측 서버·DB 저장은 0%이며, 중계 주의사항은 창 안의 <b>[자세히 보기]</b>에 투명하게 공개되어 있어요.</div>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                <button class="btn" id="stQrReceive">코드로 받기</button>
                <button class="btn" id="stQrSend">QR로 보내기</button>
              </div>
            </div>
            <div class="group-row">
              <div class="grow">
                <div style="font-weight:550">전체 서재 + 다이어리 + 내 스티커 백업 (.zip · 외부 중계 0바이트)</div>
                <div class="small sub">중계 서버조차 전혀 거치지 않고 지금 서재의 책 ${state.books.length}권과 일기 ${state.diaryMap.size}개, 커스텀 스티커 ${state.customStickers.length}개를 ZIP 파일 하나로 묶어 저장해요. 에어드롭·파일 앱·케이블로 옮긴 뒤 불러오면 그대로 복원돼요!</div>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                ${canShareFiles() ? `<button class="btn" id="stShareZip">파일 공유</button>` : ''}
                <button class="btn" id="stExportZip">전체 백업 ZIP 받기</button>
              </div>
            </div>
            <div class="group-row">
              <div class="grow">
                <div style="font-weight:550">채팅 로그 · 백업(.zip) · 단독 소장본(.html) 불러오기</div>
                <div class="small sub">크랙 채팅 다운로더(CCD) 및 로그 저장 스크립트의 TXT · JSON · MD · HTML · EPUB · 분할 ZIP 파일을 모두 지원해요.</div>
              </div>
              <button class="btn" id="stImportBtn">파일 불러오기</button>
            </div>
          </div>
        </div>

        <div>
          <div style="font-weight:650;margin:0 2px 8px">${CAN_PICK_DIR ? '3.' : '2.'} 크랙(crack.wrtn.ai) 모든 채팅방 & 2,000턴+ 원클릭 연동</div>
          <div class="group">
            <div class="group-row">
              <div class="grow">
                <div style="font-weight:550">크랙 라이브러리 연동 유저스크립트 설치 (PC Tampermonkey · v1.3)</div>
                <div class="small sub">현재 채팅방은 물론 <b>내 크랙 계정의 모든 채팅방 전체 로그</b>를 1턴부터 2,000턴+ 잘림 없이 한 번에 ZIP(<code>TXT · MD · HTML · JSON</code>)으로 내려받거나 웹 서재로 일괄 전송할 수 있어요! (※ 일반 CCD 다운로더는 기본 1,000턴 제한으로 앞부분이 잘릴 수 있어요)</div>
              </div>
              <a class="btn" href="${esc(userscriptUrl)}" target="_blank" rel="noopener">유저스크립트 설치</a>
            </div>
          </div>
        </div>

        <div>
          <div style="font-weight:650;margin:0 2px 8px">${CAN_PICK_DIR ? '4.' : '3.'} 앱 설치 & 개인정보 보호</div>
          <div class="group">
            <div class="group-row">
              <div class="grow">
                <div style="font-weight:550">${isRunningStandalone() ? '✓ 현재 독립 앱으로 실행 중이에요' : '바탕화면 · 독(Dock) · 폰 홈 화면에 앱으로 설치'}</div>
                <div class="small sub">앱으로 추가해 두면 인터넷이 없는 오프라인에서도 내 서재와 다이어리를 바로 열 수 있어요.</div>
              </div>
              <button class="btn" id="stInstallApp" ${isRunningStandalone() ? 'disabled' : ''}>${isRunningStandalone() ? '설치됨' : '앱으로 설치'}</button>
            </div>
            <div class="group-row">
              <div class="grow">
                <div style="font-weight:550">앱 화면 테마</div>
                <div class="small sub">서재와 다이어리 바깥 창의 밝기예요 (책 속 종이 색은 리더의 Aa에서 따로 골라요)</div>
              </div>
              <div class="seg" id="stThemeSeg">
                <button data-th="auto" class="${state.prefs.appTheme === 'auto' ? 'on' : ''}">시스템 맞춤</button>
                <button data-th="light" class="${state.prefs.appTheme === 'light' ? 'on' : ''}">라이트</button>
                <button data-th="dark" class="${state.prefs.appTheme === 'dark' ? 'on' : ''}">다크</button>
              </div>
            </div>
            <div class="group-row">
              <div class="grow">
                <div style="font-weight:550">대화·일기 데이터 외부 전송 0바이트 · 제작자 측 서버/DB 저장 0%</div>
                <div class="small sub">제작자가 운영하는 수집 서버·DB·애널리틱스·추적 코드는 단 한 줄도 없으며 모든 대화와 일기는 내 기기 로컬에만 보관돼요(웹페이지·웹폰트·외부 삽화 로드 등 일반 웹 리소스 제외). <b>[QR 전송]</b>도 사용자가 설명을 확인하고 시작 버튼을 눌렀을 때만 무저장(<code>Retain=0</code>) 종단간 암호화 중계를 1회성으로 잠시 거쳐요.</div>
              </div>
              <span class="tag green">무저장 · 투명 공개</span>
            </div>
          </div>
        </div>
      </div>
    `;

    if ($('stConnectFolder')) $('stConnectFolder').onclick = handleConnectFolder;
    if ($('stDisconnectFolder')) $('stDisconnectFolder').onclick = async () => {
      await S.disconnectLocalFolder();
      state.folderStatus = { state: 'none', name: '' };
      showToast('폴더 연결을 해제했어요. (폴더 안의 파일들은 그대로 남아 있어요)');
      renderMain();
    };
    $('stExportAllLogs').onclick = () => openBulkLogExportSheet();
    $('stImportBtn').onclick = () => $('fileInput').click();
    $('stInstallApp').onclick = triggerAppInstall;
    $('stQrSend').onclick = () => openQrSyncSheet({ mode: state.books.length ? 'send' : 'receive' });
    $('stQrReceive').onclick = () => openQrSyncSheet({ mode: 'receive' });
    $('stExportZip').onclick = async () => {
      const blob = await S.exportFullBackupZip();
      S.downloadBlob(blob, `크랙라이브러리_전체백업_${fmtYmd(new Date())}.zip`);
      showToast('전체 서재 백업 ZIP 파일을 저장했어요!');
    };
    if ($('stShareZip')) {
      $('stShareZip').onclick = async () => {
        try {
          const blob = await S.exportFullBackupZip();
          const fname = `크랙라이브러리_전체백업_${fmtYmd(new Date())}.zip`;
          const ok = await shareFileBlob(blob, fname, '크랙 라이브러리 백업');
          if (!ok) S.downloadBlob(blob, fname);
        } catch (e) {
          if (e.name !== 'AbortError') showToast('공유 오류: ' + e.message);
        }
      };
    }
    $('stThemeSeg').onclick = async e => {
      const th = e.target.closest('button')?.dataset?.th; if (!th) return;
      state.prefs.appTheme = th;
      await savePrefs();
      renderSettingsView();
    };
  }

  // ---------- 파일 불러오기 & 폴더 핸들러 ----------
  async function handleFiles(fileList) {
    const files = [...(fileList || [])];
    if (!files.length) return;
    let added = 0, updated = 0, backupRestored = false;
    const collectedBooks = [];

    for (const file of files) {
      try {
        const res = await P.parseAnyFile(file);
        if (res.kind === 'backup') {
          await S.importFullBackupPayload(res.payload);
          await reloadDataFromIdb();
          backupRestored = true;
        } else if (res.kind === 'books') {
          for (const b of res.books) collectedBooks.push({ book: b, filename: file.name });
        } else if (res.kind === 'book') {
          collectedBooks.push({ book: res.book, filename: file.name });
        }
      } catch (e) {
        console.error(e);
        showToast(`${file.name} 파일을 읽지 못했어요: ${e.message}`);
      }
    }

    const mergedList = P.mergeSplitBookList(collectedBooks);
    let lastOpenedBook = null;
    for (const b of mergedList) {
      const r = await upsertImportedBook(b);
      lastOpenedBook = r.book;
      if (r.updated) updated++; else added++;
    }

    if (mergedList.length === 1 && lastOpenedBook && !backupRestored) {
      openBookReader(lastOpenedBook.id);
      const trunc = lastOpenedBook.stats?.truncatedStartTurn;
      if (trunc > 1) {
        showToast(`『${lastOpenedBook.title}』 (${trunc}~${lastOpenedBook.stats.lastTurnNo}턴) 도서를 열었어요!`);
      } else {
        showToast(updated ? `『${lastOpenedBook.title}』에 대화 턴을 합쳤어요!` : `『${lastOpenedBook.title}』 책을 서재에 꽂았어요!`);
      }
      return;
    }

    if (backupRestored) showToast('전체 서재 백업을 성공적으로 복원했어요!');
    else if (added || updated) showToast(`새 책 ${added}권 추가${updated ? `, 기존 책 ${updated}권 병합` : ''} 완료!`);
    renderMain();
  }

  async function handleConnectFolder() {
    try {
      const res = await S.connectLocalFolder();
      state.folderStatus = { state: 'connected', name: res.name };
      await reloadDataFromIdb();
      showToast(`내 컴퓨터 「${res.name}」 폴더와 연결되었어요! (총 ${res.totalBooks}권 동기화)`);
      renderMain();
    } catch (e) {
      if (e.name !== 'AbortError') showToast(e.message, 4500);
    }
  }

  async function handleReconnectFolder() {
    const res = await S.reconnectSavedFolder({ prompt: true });
    state.folderStatus = res;
    await reloadDataFromIdb();
    if (res.state === 'connected') showToast(`「${res.name}」 폴더 자동 저장이 다시 켜졌어요!`);
    renderMain();
  }

  function closePopovers() {
    state.aaOpen = false;
    state.rdMoreOpen = false;
    state.stickerTrayOpen = false;
    $('popoverHost').innerHTML = '';
    $('btnRdAa')?.classList.remove('on');
    $('btnRdMore')?.classList.remove('on');
    $('btnRdSticker')?.classList.remove('on');
    $('btnQsSticker')?.classList.remove('soft');
    $('btnDiarySticker')?.classList.remove('soft');
  }

  function isMobileViewport() {
    return window.innerWidth <= 860;
  }

  function setSideCollapsed(collapsed) {
    $('app').classList.toggle('side-collapsed', Boolean(collapsed));
    $('btnExpandSide').hidden = !collapsed;
  }

  // ---------- 이벤트 바인딩 & 크랙 유저스크립트 postMessage 브릿지 ----------
  function wireGlobalEvents() {
    // 사이드바 네비게이션
    $('sidebar').addEventListener('click', e => {
      const navBtn = e.target.closest('.nav[data-nav]');
      if (navBtn) {
        setNav(navBtn.dataset.nav);
        if (isMobileViewport()) setSideCollapsed(true);
      }
    });
    if ($('btnSideFolder') && CAN_PICK_DIR) {
      $('btnSideFolder').onclick = () => {
        if (isMobileViewport()) setSideCollapsed(true);
        if (!S.getFolderName() && state.folderStatus.state === 'needs-permission') handleReconnectFolder();
        else if (!S.getFolderName()) handleConnectFolder();
        else setNav('settings');
      };
    }
    if ($('btnImportMain')) {
      $('btnImportMain').onclick = () => {
        if (isMobileViewport()) setSideCollapsed(true);
        $('fileInput').click();
      };
    }
    if ($('btnQrSide')) {
      $('btnQrSide').onclick = () => {
        if (isMobileViewport()) setSideCollapsed(true);
        openQrSyncSheet({ mode: state.books.length ? 'send' : 'receive' });
      };
    }
    if ($('btnInstallAppSide')) {
      $('btnInstallAppSide').onclick = triggerAppInstall;
    }
    window.addEventListener('hashchange', checkUrlQrHash);
    window.addEventListener('beforeinstallprompt', e => {
      deferredInstallPrompt = e;
      syncInstallButtonsVisibility();
    });
    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      syncInstallButtonsVisibility();
    });
    $('btnBackToLib').onclick = () => setNav('all');

    const toggleSide = () => {
      const nextCollapsed = !$('app').classList.contains('side-collapsed');
      setSideCollapsed(nextCollapsed);
    };
    $('btnCollapseSide').onclick = toggleSide;
    $('btnExpandSide').onclick = toggleSide;
    if ($('iosTabbar')) {
      $('iosTabbar').addEventListener('click', e => {
        const tab = e.target.closest('.ios-tab[data-ios-nav]');
        if (tab) setNav(tab.dataset.iosNav);
      });
    }

    // 파일 인풋
    $('fileInput').onchange = async e => { await handleFiles(e.target.files); e.target.value = ''; };
    if ($('inlineImgInput')) {
      $('inlineImgInput').onchange = async e => {
        const files = [...(e.target.files || [])];
        e.target.value = '';
        if (!files.length || !state.readingBookId) return;
        const book = state.books.find(b => b.id === state.readingBookId);
        const chs = book ? P.splitBookChapters(book, state.prefs.turnsPerChapter) : [];
        const anchor = pendingInlineTarget || (book ? findFallbackVisibleAnchor(book, chs[state.chapterIdx]) : null);
        pendingInlineTarget = null;
        if (book && anchor) await insertImagesAtAnchor(book, files, anchor);
      };
    }
    $('stickerUploadInput').onchange = async e => {
      const files = [...(e.target.files || [])];
      for (const f of files) await S.addCustomSticker(f);
      await reloadDataFromIdb();
      e.target.value = '';
      if (state.stickerTrayOpen) { state.stickerCat = 'custom'; paintStickerTray(); }
      showToast(`내 PNG 스티커 ${files.length}개를 추가했어요!`);
    };

    // 리더에서 Ctrl+V 클립보드 이미지 바로 붙여넣기 (노션 스타일)
    window.addEventListener('paste', async e => {
      if (!state.readingBookId) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      const items = [...(e.clipboardData?.items || [])];
      const imgFiles = items
        .filter(it => it.kind === 'file' && /^image\//i.test(it.type || ''))
        .map(it => it.getAsFile())
        .filter(Boolean);
      if (!imgFiles.length) return;
      e.preventDefault();
      const book = state.books.find(b => b.id === state.readingBookId);
      if (!book) return;
      const chs = P.splitBookChapters(book, state.prefs.turnsPerChapter);
      const anchor = findFallbackVisibleAnchor(book, chs[state.chapterIdx]);
      if (!anchor) return;
      closePopovers();
      await insertImagesAtAnchor(book, imgFiles, anchor);
    });

    // 화면 전체 드래그 앤 드롭 (리더 열람 중 이미지를 끌어오면 문단 사이 노션식 삽화 슬롯 활성화!)
    let dragDepth = 0;
    let activeDragSeam = null;
    const clearActiveDragSeam = () => {
      if (activeDragSeam) {
        activeDragSeam.classList.remove('drag-over');
        const b = activeDragSeam.querySelector('.nv-seam-btn');
        if (b) b.textContent = '+ 여기에 삽화 넣기';
        activeDragSeam = null;
      }
    };
    const isDraggingImages = dt => {
      if (!dt) return false;
      if (dt.items && dt.items.length) {
        const fileItems = [...dt.items].filter(it => it.kind === 'file');
        if (fileItems.length && fileItems.every(it => /^image\//i.test(it.type || ''))) return true;
      }
      if (dt.files && dt.files.length) {
        const files = [...dt.files];
        if (files.every(f => /^image\//i.test(f.type || '') || /\.(?:png|jpe?g|webp|gif|avif|svg)$/i.test(f.name || ''))) return true;
      }
      return false;
    };
    const locateNearestReaderSeam = (clientX, clientY) => {
      const bodyHost = $('readerBodyHost');
      if (!bodyHost) return null;
      const seams = [...bodyHost.querySelectorAll('.nv-insert-seam')];
      if (!seams.length) return null;
      const isPaged = state.prefs.layout === 'paged2' || state.prefs.layout === 'paged1';
      let best = null, bestScore = Infinity;
      for (const s of seams) {
        const r = s.getBoundingClientRect();
        if (r.width <= 0) continue;
        if (isPaged && (clientX < r.left - 36 || clientX > r.right + 36)) continue;
        const dy = Math.abs(r.top - clientY);
        if (dy < bestScore) { bestScore = dy; best = s; }
      }
      return best || seams[seams.length - 1];
    };

    window.addEventListener('dragenter', e => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      dragDepth++;
      if (state.readingBookId && isDraggingImages(e.dataTransfer)) {
        $('dropOverlay').hidden = true;
      } else {
        $('dropOverlay').hidden = false;
      }
    });
    window.addEventListener('dragover', e => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      if (state.readingBookId && isDraggingImages(e.dataTransfer)) {
        $('dropOverlay').hidden = true;
        const near = locateNearestReaderSeam(e.clientX, e.clientY);
        if (near !== activeDragSeam) {
          clearActiveDragSeam();
          if (near) {
            activeDragSeam = near;
            near.classList.add('drag-over');
            const b = near.querySelector('.nv-seam-btn');
            if (b) b.textContent = '+ 여기에 놓아서 삽화 넣기';
          }
        }
      }
    });
    window.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) {
        $('dropOverlay').hidden = true;
        clearActiveDragSeam();
      }
    });
    window.addEventListener('drop', async e => {
      dragDepth = 0;
      $('dropOverlay').hidden = true;
      const droppedSeam = activeDragSeam;
      clearActiveDragSeam();
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();

      if (isDraggingImages(e.dataTransfer)) {
        if (!state.readingBookId) {
          showToast('책을 펼친 뒤 원하는 문단 사이에 이미지를 끌어다 놓으면 삽화로 들어가요!', 3200);
          return;
        }
        const book = state.books.find(b => b.id === state.readingBookId);
        if (!book) return;
        const seam = droppedSeam || locateNearestReaderSeam(e.clientX, e.clientY);
        const anchor = seam
          ? {
              turnId: seam.dataset.seamTid,
              turnNo: seam.dataset.seamTno !== '' ? Number(seam.dataset.seamTno) : null,
              pIdx: Number(seam.dataset.seamPidx) || 0,
              pos: seam.dataset.seamPos || 'after',
            }
          : findFallbackVisibleAnchor(book, P.splitBookChapters(book, state.prefs.turnsPerChapter)[state.chapterIdx]);
        if (anchor) await insertImagesAtAnchor(book, e.dataTransfer.files, anchor);
        return;
      }

      await handleFiles(e.dataTransfer.files);
    });

    // 빈 곳 터치/클릭 시 선택된 스티커 내려놓기 & 팝오버 닫기
    document.addEventListener('pointerdown', e => {
      if (state.selectedStickerId && !e.target.closest('.placed-sticker') && !e.target.closest('#stTray')) {
        deselectAllStickers();
      }
    });
    document.addEventListener('click', e => {
      if (!$('popoverHost').innerHTML) return;
      if (state.stickerTrayOpen) {
        if (isMobileViewport() && !e.target.closest('#stTray')) {
          closePopovers();
        }
        return;
      }
      closePopovers();
    });

    window.addEventListener('pagehide', flushPendingProgress);

    // 단축키
    window.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSide();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && state.readingBookId) {
        e.preventDefault();
        if (isMobileViewport()) {
          state.rdSearchOpen = true;
          syncReaderSearchBar();
          $('rdMobileSearchInp')?.focus();
          $('rdMobileSearchInp')?.select();
        } else {
          $('rdSearchInp')?.focus();
          $('rdSearchInp')?.select();
        }
        return;
      }
      if (e.key === 'Escape') {
        if ($('lightboxHost').innerHTML) { $('lightboxHost').innerHTML = ''; return; }
        if ($('sheetHost').innerHTML) { closeActiveQrSession(); $('sheetHost').innerHTML = ''; return; }
        if ($('popoverHost').innerHTML) { closePopovers(); return; }
        if (state.readingBookId && (state.rdSearchOpen || state.readerSearch)) { clearReaderSearch(); return; }
        if (state.readingBookId && state.drawerOpen) { state.drawerOpen = false; renderReader(); return; }
        if (state.readingBookId) { setNav('all'); return; }
      }
      if (state.readingBookId && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        const book = state.books.find(b => b.id === state.readingBookId);
        if (!book) return;
        const chs = P.splitBookChapters(book, state.prefs.turnsPerChapter);
        if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          e.preventDefault();
          const nextCh = state.chapterIdx + (e.key === 'ArrowLeft' ? -1 : 1);
          if (nextCh >= 0 && nextCh < chs.length) {
            state.chapterIdx = nextCh;
            state.pagedIndex = 0;
            state.pendingRestore = null;
            renderReader();
          }
          return;
        }
        if (state.prefs.layout === 'paged2' || state.prefs.layout === 'paged1') {
          if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); turnPage(-1, chs); }
          else if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); turnPage(1, chs); }
        }
      }
    });

    window.addEventListener('resize', () => {
      if (state.readingBookId && (state.prefs.layout === 'paged2' || state.prefs.layout === 'paged1')) {
        const book = state.books.find(b => b.id === state.readingBookId);
        if (book) updatePagedMetrics(P.splitBookChapters(book, state.prefs.turnsPerChapter));
      }
    });

    // 크랙 연동 유저스크립트(crack-library.user.js)에서 바로 책 수신! (허용 출처 검증)
    const ALLOWED_BRIDGE_ORIGINS = new Set(['https://crack.wrtn.ai']);
    window.addEventListener('message', async e => {
      if (!ALLOWED_BRIDGE_ORIGINS.has(e.origin)) return;
      const d = e.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'CRACK_LIBRARY_PING') {
        e.source?.postMessage({ type: 'CRACK_LIBRARY_READY', version: '1.3.0', batchCapable: true }, e.origin);
        return;
      }
      if (d.type === 'CRACK_LIBRARY_PUSH_BOOK' && d.payload) {
        try {
          const parsed = typeof d.payload === 'string' ? P.parseJsonText(d.payload) : P.parseJsonText(JSON.stringify(d.payload));
          if (parsed.kind === 'book') {
            const r = await upsertImportedBook(parsed.book);
            if (d.batch?.silent) {
              if (!state.readingBookId) renderMain();
              if (d.batch.current && d.batch.total) {
                showToast(`[${d.batch.current} / ${d.batch.total}] 『${r.book.title}』 서재에 담는 중…`);
              }
            } else {
              openBookReader(r.book.id);
              showToast(r.updated ? `크랙에서 『${r.book.title}』 새 대화 턴을 업데이트했어요!` : `크랙에서 『${r.book.title}』 대화를 서재로 가져왔어요!`);
            }
            e.source?.postMessage({ type: 'CRACK_LIBRARY_IMPORT_OK', title: r.book.title, requestId: d.requestId || null }, e.origin);
          }
        } catch (err) {
          showToast('크랙에서 보낸 대화를 읽는 중 오류가 났어요: ' + err.message, 4500);
        }
        return;
      }
      if (d.type === 'CRACK_LIBRARY_PUSH_BOOKS' && Array.isArray(d.payloads)) {
        try {
          let added = 0, updated = 0;
          for (const item of d.payloads) {
            const parsed = typeof item === 'string' ? P.parseJsonText(item) : P.parseJsonText(JSON.stringify(item));
            if (parsed.kind === 'book') {
              const r = await upsertImportedBook(parsed.book);
              if (r.updated) updated++; else added++;
            }
          }
          if (!state.readingBookId) setNav('all');
          else renderMain();
          showToast(`크랙 전체 채팅방 전송 완료! (새 책 ${added}권${updated ? `, 기존 병합 ${updated}권` : ''})`);
          e.source?.postMessage({ type: 'CRACK_LIBRARY_IMPORT_OK', count: added + updated, requestId: d.requestId || null }, e.origin);
        } catch (err) {
          showToast('일괄 전송 처리 중 오류가 났어요: ' + err.message, 4500);
        }
        return;
      }
      if (d.type === 'CRACK_LIBRARY_BATCH_DONE') {
        if (!state.readingBookId) setNav('all');
        else renderMain();
        showToast(`크랙 채팅방 ${Number(d.count || 0).toLocaleString('ko-KR')}개를 서재에 모두 담았어요!`, 3200);
      }
    });
    if (window.opener) {
      for (const orig of ALLOWED_BRIDGE_ORIGINS) {
        try { window.opener.postMessage({ type: 'CRACK_LIBRARY_READY', version: '1.0.0' }, orig); } catch (_) {}
      }
    }
  }

  async function init() {
    document.documentElement.classList.toggle('no-dir-picker', !CAN_PICK_DIR);
    const savedPrefs = await S.idb.getKv('readerPrefs');
    if (savedPrefs) {
      state.prefs = { ...DEFAULT_PREFS, ...savedPrefs };
      if (!savedPrefs.prefsSchema || savedPrefs.prefsSchema < 2) {
        state.prefs.userMode = 'card';
        state.prefs.showTurnNo = true;
        state.prefs.prefsSchema = 2;
        await S.idb.setKv('readerPrefs', state.prefs);
      }
    }
    const savedQuoteDraft = await S.idb.getKv('quoteDraft').catch(() => null);
    if (savedQuoteDraft && typeof savedQuoteDraft === 'object') {
      state.quoteDraft = { ...state.quoteDraft, ...savedQuoteDraft };
    }
    applyAppTheme();

    state.folderStatus = CAN_PICK_DIR ? await S.reconnectSavedFolder({ prompt: false }) : { state: 'none', name: '' };
    await reloadDataFromIdb();

    // 빈 유령 다이어리 항목이 남아 있으면 자동 정리
    let cleanedGhostDiary = false;
    for (const [dt, ent] of [...state.diaryMap.entries()]) {
      if (isDiaryEntryEmpty(ent)) {
        state.diaryMap.delete(dt);
        await S.deleteDiaryEntry(dt);
        cleanedGhostDiary = true;
      }
    }
    if (cleanedGhostDiary) updateSidebarCounts();

    // 이전 버전이 자동으로 넣어 두었던 샘플 예시 도서가 남아 있으면 자동 정리
    const autoSamples = state.books.filter(b =>
      b.id === 'sample_dearest_welcome' ||
      b.id === 'sample_welcome_book' ||
      /\(예시 도서\)\s*$/.test(b.title || '')
    );
    if (autoSamples.length) {
      for (const sb of autoSamples) await S.deleteBook(sb.id);
      await reloadDataFromIdb();
    }

    // 이전 버전에서 이미 불러왔던 부분 저장 도서(본문 내 #392 등 실제 턴 번호가 있는 책)의 회차·턴 번호 자동 보정 (형광펜·스티커 100% 보존)
    let repairedAnyTurns = false;
    for (const b of state.books) {
      if (!b.turnAuditV12) {
        const changed = P.auditBookEmbeddedTurns(b);
        b.turnAuditV12 = true;
        if (changed) {
          await S.saveBook(b);
          repairedAnyTurns = true;
        }
      }
    }
    if (repairedAnyTurns) await reloadDataFromIdb();

    wireGlobalEvents();
    syncInstallButtonsVisibility();
    syncIosTabbar();
    renderMain();
    checkUrlQrHash();

    if ('serviceWorker' in navigator && /^https?:$/i.test(location.protocol)) {
      let refreshing = false;
      const hadController = Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController && !refreshing) {
          refreshing = true;
          location.reload();
        }
      });
      navigator.serviceWorker.register('./sw.js?v=20261230-19').then(reg => reg.update()).catch(() => {});
    }
  }

  init();
})();
