/* 크랙 라이브러리 — 단독 소장본(.html) 영구 박제 생성기 & 고해상도 다꾸 발췌 카드(PNG) 렌더러 */
(function (global) {
  'use strict';

  const { escHtml, COVER_PALETTES } = global.CrackParser;

  // ---------- 1. Canvas 기반 2배율(Retina) 다꾸 발췌 카드 PNG 렌더러 ----------
  function wrapCanvasLines(ctx, text, maxWidth) {
    const paragraphs = String(text || '').split('\n');
    const lines = [];
    for (const para of paragraphs) {
      if (!para.trim()) { lines.push(''); continue; }
      let line = '';
      for (const ch of Array.from(para)) {
        const test = line + ch;
        if (ctx.measureText(test).width > maxWidth && line) {
          lines.push(line);
          line = ch;
        } else {
          line = test;
        }
      }
      if (line) lines.push(line);
    }
    return lines;
  }

  function loadImg(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  async function renderQuoteCardPng({ quote, speaker, bookTitle, dateLabel, themeId = 'cream', align = 'left', fontScale = 'medium', showQuoteMark = true, stickers = [], customStickers = [] }) {
    await (document.fonts?.ready || Promise.resolve()).catch(() => {});
    const theme = global.CrackStickers.QUOTE_THEMES.find(t => t.id === themeId) || global.CrackStickers.QUOTE_THEMES[0];
    const W = 960;
    const padX = 92;
    const fontStack = theme.font === 'serif'
      ? '"Gowun Batang", "Noto Serif KR", Georgia, serif'
      : '"Pretendard Variable", "Apple SD Gothic Neo", -apple-system, sans-serif';

    const tmp = document.createElement('canvas');
    const tctx = tmp.getContext('2d');
    const baseSize = quote.length > 220 ? 27 : quote.length > 110 ? 31 : 35;
    const scaleDelta = fontScale === 'small' ? -4 : fontScale === 'large' ? 4 : 0;
    const fontSize = Math.max(21, baseSize + scaleDelta);
    const lineH = Math.round(fontSize * 1.78);
    tctx.font = `400 ${fontSize}px ${fontStack}`;
    const lines = wrapCanvasLines(tctx, quote, W - padX * 2);

    const topExtra = (theme.macLights ? 52 : 24) + (showQuoteMark ? 0 : -14);
    const footerH = 92;
    const H = Math.max(580, topExtra + 84 + lines.length * lineH + footerH + 74);

    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d');

    // 바깥 배경 여백 + 그림자 카드
    ctx.fillStyle = theme.id === 'cinema' ? '#0d0e11' : '#ece9e2';
    ctx.fillRect(0, 0, W, H);

    const cardM = 34;
    const cW = W - cardM * 2, cH = H - cardM * 2;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.16)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, cardM, cardM, cW, cH, 24);
    ctx.fillStyle = theme.bgSolid || (theme.bg.startsWith('#') ? theme.bg : '#fbf7ef');
    ctx.fill();
    ctx.restore();

    // 테두리
    ctx.save();
    roundRect(ctx, cardM, cardM, cW, cH, 24);
    ctx.clip();

    if (theme.id === 'rose') {
      const g = ctx.createLinearGradient(cardM, cardM, cardM + cW, cardM + cH);
      g.addColorStop(0, '#fff4f7'); g.addColorStop(1, '#f6e1ec');
      ctx.fillStyle = g; ctx.fillRect(cardM, cardM, cW, cH);
    } else if (theme.id === 'sky') {
      const g = ctx.createLinearGradient(cardM, cardM, cardM + cW, cardM + cH);
      g.addColorStop(0, '#f0f6fd'); g.addColorStop(1, '#dbe9f9');
      ctx.fillStyle = g; ctx.fillRect(cardM, cardM, cW, cH);
    }

    // 줄노트 배경
    if (theme.ruled) {
      ctx.strokeStyle = 'rgba(130, 104, 72, 0.14)';
      ctx.lineWidth = 1.5;
      for (let y = cardM + 96; y < cardM + cH - 70; y += lineH) {
        ctx.beginPath();
        ctx.moveTo(padX - 10, y);
        ctx.lineTo(W - padX + 10, y);
        ctx.stroke();
      }
    }

    // 맥 메모장 트래픽 라이트 헤더
    if (theme.macLights) {
      ctx.fillStyle = 'rgba(0,0,0,0.03)';
      ctx.fillRect(cardM, cardM, cW, 54);
      const cols = ['#ff5f57', '#febc2e', '#28c840'];
      cols.forEach((c, idx) => {
        ctx.beginPath();
        ctx.arc(cardM + 30 + idx * 22, cardM + 27, 7, 0, Math.PI * 2);
        ctx.fillStyle = c;
        ctx.fill();
      });
    }

    // 따옴표 장식
    if (showQuoteMark) {
      ctx.fillStyle = theme.sub;
      ctx.globalAlpha = 0.25;
      ctx.font = `700 74px Georgia, serif`;
      ctx.fillText('“', padX - 8, cardM + topExtra + 52);
      ctx.globalAlpha = 1;
    }

    // 본문 텍스트
    ctx.fillStyle = theme.ink;
    ctx.font = `400 ${fontSize}px ${fontStack}`;
    ctx.textAlign = align === 'center' ? 'center' : 'left';
    const tx = align === 'center' ? W / 2 : padX;
    let ty = cardM + topExtra + 78;
    for (const l of lines) {
      ctx.fillText(l, tx, ty);
      ty += lineH;
    }

    // 하단 출처 줄
    const footY = cardM + cH - 46;
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(padX, footY - 28);
    ctx.lineTo(W - padX, footY - 28);
    ctx.stroke();

    const dateW = dateLabel ? ctx.measureText(dateLabel).width + 24 : 0;
    const maxCiteW = W - padX * 2 - dateW;
    ctx.fillStyle = theme.sub;
    ctx.font = `500 21px "Pretendard Variable", sans-serif`;
    ctx.textAlign = 'left';
    let cite = [speaker || '', bookTitle ? `『${bookTitle}』` : ''].filter(Boolean).join(' · ') || '크랙 라이브러리';
    while (cite.length > 4 && ctx.measureText(cite).width > maxCiteW) {
      cite = cite.slice(0, -2) + '…';
    }
    ctx.fillText(cite, padX, footY + 4);

    if (dateLabel) {
      ctx.textAlign = 'right';
      ctx.font = `400 19px "Pretendard Variable", sans-serif`;
      ctx.fillText(dateLabel, W - padX, footY + 4);
    }

    // 카드 위에 올린 다꾸 스티커 합성
    for (const st of stickers) {
      const def = global.CrackStickers.findSticker(st.stickerId, customStickers);
      const uri = st.customSrc || (def ? global.CrackStickers.stickerDataUri(def) : '');
      if (!uri) continue;
      try {
        const img = await loadImg(uri);
        const cx = cardM + (st.x / 100) * cW;
        const cy = cardM + (st.y / 100) * cH;
        const drawW = (st.size || 80) * 2.0;
        const drawH = drawW * ((img.naturalHeight || 80) / (img.naturalWidth || 80));
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(((st.rot || 0) * Math.PI) / 180);
        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      } catch (_) {}
    }

    ctx.restore();
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1.5;
    roundRect(ctx, cardM, cardM, cW, cH, 24);
    ctx.stroke();

    return new Promise(resolve => cv.toBlob(resolve, 'image/png'));
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // ---------- 2. 평생 오프라인 열람용 단독 소장본 (.html) 생성기 ----------
  async function buildStandaloneBookHtml(book, { embedImages = false, customStickers = [], readerPrefs = {}, onProgress } = {}) {
    const working = JSON.parse(JSON.stringify(book));
    if (embedImages) {
      await global.CrackStorage.archiveBookImages(working, onProgress);
      // 원본 책에도 캐시 반영
      book.offlineImages = { ...(book.offlineImages || {}), ...(working.offlineImages || {}) };
      await global.CrackStorage.saveBook(book);
    }

    // 책에서 실제로 사용 중인 스티커 SVG/DataURL 맵 포함
    const stickerMap = {};
    for (const s of (working.stickers || [])) {
      const def = global.CrackStickers.findSticker(s.stickerId, customStickers);
      if (def) stickerMap[s.stickerId] = global.CrackStickers.stickerDataUri(def);
      else if (s.customSrc) stickerMap[s.stickerId || s.id] = s.customSrc;
    }

    const pal = COVER_PALETTES.find(p => p.id === working.cover?.palette) || COVER_PALETTES[0];
    const safeJson = JSON.stringify(working).replace(/<\//g, '<\\/');
    const safeStickers = JSON.stringify(stickerMap).replace(/<\//g, '<\\/');
    const initPaper = readerPrefs.paper || 'cream';
    const initFont = readerPrefs.font || 'serif';
    const initSize = readerPrefs.size || 17.5;
    const initUserMode = readerPrefs.userMode || 'card';
    const initChSize = Number(readerPrefs.turnsPerChapter) || 20;

    const html = `<!doctype html>
<html lang="ko" data-paper="${escHtml(initPaper)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escHtml(working.title)} — 크랙 라이브러리 소장본</title>
<style>
:root{--font:-apple-system,BlinkMacSystemFont,"Pretendard Variable","Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif;--serif:"Gowun Batang","RIDIBatang","Noto Serif KR","Nanum Myeongjo","AppleMyungjo",Georgia,serif;--acc:#007aff;--acc-soft:rgba(0,122,255,.12)}
[data-paper="white"]{--bg:#ededf2;--paper:#ffffff;--ink:#1b1b1d;--sub:#6b6b70;--line:rgba(0,0,0,.09);--bar:rgba(245,245,247,.84);--dlg:rgba(0,122,255,.09)}
[data-paper="cream"]{--bg:#efeae0;--paper:#fbf8f1;--ink:#2a2520;--sub:#7a7065;--line:rgba(75,58,40,.12);--bar:rgba(247,242,233,.86);--dlg:rgba(185,132,68,.14)}
[data-paper="sepia"]{--bg:#e4d9c3;--paper:#f3ead8;--ink:#362b1e;--sub:#7e6c56;--line:rgba(84,62,36,.14);--bar:rgba(238,228,209,.86);--dlg:rgba(168,112,48,.16)}
[data-paper="dark"]{--bg:#18181b;--paper:#232327;--ink:#e7e6e3;--sub:#98989f;--line:rgba(255,255,255,.1);--bar:rgba(30,30,34,.84);--dlg:rgba(10,132,255,.16);--acc:#0a84ff}
[data-paper="oled"]{--bg:#050506;--paper:#0f0f11;--ink:#dad9d6;--sub:#828289;--line:rgba(255,255,255,.09);--bar:rgba(15,15,17,.86);--dlg:rgba(100,168,255,.14);--acc:#0a84ff}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 var(--font);-webkit-font-smoothing:antialiased}
.bar{position:sticky;top:0;z-index:30;display:flex;align-items:center;gap:10px;padding:9px 20px;background:var(--bar);backdrop-filter:saturate(180%) blur(20px);border-bottom:.5px solid var(--line);flex-wrap:wrap}
.bar h1{margin:0;font-size:14px;font-weight:650;flex:1;min-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.btn{appearance:none;border:.5px solid var(--line);background:var(--paper);color:var(--ink);border-radius:6px;padding:4px 10px;font:12.5px var(--font);cursor:pointer}
.btn.on{background:var(--acc);color:#fff;border-color:transparent}
.seg{display:inline-flex;background:rgba(128,128,128,.13);border-radius:7px;padding:2px}
.seg button{border:0;background:transparent;color:var(--ink);padding:2px 9px;border-radius:5px;font:12px var(--font);cursor:pointer}
.seg button.on{background:var(--paper);font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,.15)}
.layout{display:flex;max-width:1160px;margin:0 auto;padding:24px 16px 80px;gap:20px;align-items:flex-start}
.toc{width:230px;position:sticky;top:68px;background:var(--paper);border-radius:11px;padding:12px;border:.5px solid var(--line);max-height:calc(100vh - 96px);overflow-y:auto;flex-shrink:0}
.toc h3{margin:2px 6px 8px;font-size:11.5px;color:var(--sub)}
.toc button{display:block;width:100%;text-align:left;border:0;background:transparent;color:var(--ink);padding:6px 8px;border-radius:6px;font:12.5px var(--font);cursor:pointer}
.toc button:hover{background:rgba(128,128,128,.1)}.toc button.on{background:var(--acc-soft);color:var(--acc);font-weight:600}
.paper{flex:1;min-width:0;max-width:740px;margin:0 auto;background:var(--paper);border-radius:14px;padding:48px clamp(22px,6vw,64px) 72px;box-shadow:0 10px 34px rgba(0,0,0,.09),0 0 0 .5px var(--line);position:relative;overflow:hidden}
.cover-hero{width:210px;aspect-ratio:1/1.46;margin:0 auto 26px;border-radius:4px 10px 10px 4px;box-shadow:-3px 0 0 rgba(0,0,0,.14),0 14px 28px rgba(0,0,0,.22);padding:16px 14px 14px 20px;display:flex;flex-direction:column;justify-content:space-between;gap:6px;position:relative;overflow:hidden;background:${pal.bg};color:${pal.ink};background-size:cover;background-position:center}
.cover-hero.img{color:#fff}
.cover-hero.img::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.24),rgba(0,0,0,.08) 40%,rgba(0,0,0,.72))}
.cover-hero>*{position:relative;z-index:2}
.cov-obi{margin:4px -14px -4px -20px;background:rgba(255,252,244,.95);color:#2a241e;padding:5.5px 11px 5.5px 18px;font-size:10px;font-weight:600;line-height:1.34;box-shadow:0 2px 6px rgba(0,0,0,.18)}
.pipe{display:flex;align-items:baseline;gap:8px}.sp-n{font:700 .84em var(--font);white-space:nowrap;flex:none}.sp-b{font:400 1em var(--font);color:var(--sub);opacity:.55;flex:none}
.book-hd{text-align:center;padding-bottom:28px;margin-bottom:32px;border-bottom:1px solid var(--line)}
.book-hd h2{font-family:var(--serif);font-size:24px;margin:0 0 6px}.book-hd p{margin:3px 0;font-size:12.5px;color:var(--sub)}
.novel{font-family:var(--n-font,var(--serif));font-size:var(--n-size,${initSize}px);line-height:1.92;word-break:keep-all}
.ch{padding-top:18px;margin-top:26px;border-top:1px solid var(--line)}.ch:first-child{border-top:0;margin-top:0}
.ch-t{text-align:center;margin:10px 0 26px}.ch-t small{display:block;font:11.5px var(--font);color:var(--sub);letter-spacing:.08em}.ch-t h3{margin:4px 0;font-size:1.3em}
.hud{font:12px/1.45 var(--font);color:var(--sub);background:rgba(128,128,128,.08);border-left:2px solid var(--acc);padding:6px 11px;border-radius:0 6px 6px 0;margin:.7em 0 .9em}
.sp{font:650 .86em var(--font);color:var(--sub);margin:1.1em 0 .25em}
.u-card{background:rgba(128,128,128,.07);border:1px solid var(--line);border-radius:10px;padding:10px 14px 11px;margin:1.1em 0 .95em}
.u-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;font:600 11.5px/1 var(--font);color:var(--sub)}
.u-pill{display:inline-flex;align-items:center;padding:3px 8px;border-radius:999px;background:var(--acc-soft);color:var(--acc);font-weight:700;font-size:11px}
.u-card .p:last-child{margin-bottom:0}
.t-div{display:flex;align-items:center;gap:10px;margin:1.4em 0 .8em;font:550 11px/1 var(--font);color:var(--sub);opacity:.72}.t-div::after{content:"";flex:1;height:.5px;background:var(--line)}
.p{margin:0 0 .84em}.p.u-sub{padding-left:12px;border-left:2px solid rgba(0,122,255,.35)}
.dlg{background:var(--dlg);border-radius:4px;padding:1px 3px}.nar{opacity:.84;font-style:normal}
.p[data-hl="yellow"]{background:rgba(255,214,10,.26);padding:2px 6px;border-radius:4px}
.p[data-hl="pink"]{background:rgba(255,105,155,.22);padding:2px 6px;border-radius:4px}
.p[data-hl="mint"]{background:rgba(52,199,145,.22);padding:2px 6px;border-radius:4px}
.p[data-hl="purple"]{background:rgba(175,115,255,.22);padding:2px 6px;border-radius:4px}
.p[data-hl="blue"]{background:rgba(64,156,255,.22);padding:2px 6px;border-radius:4px}
.memo{display:block;font:12px/1.45 var(--font);color:var(--sub);background:rgba(128,128,128,.09);border-radius:6px;padding:5px 9px;margin:-4px 0 .9em}
.ill{margin:1.3em auto;text-align:center}.ill img{max-width:100%;max-height:460px;border-radius:9px;box-shadow:0 6px 20px rgba(0,0,0,.15)}.ill figcaption{margin-top:6px;font:12px/1.4 var(--font);color:var(--sub)}
.ill-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:1.3em auto;align-items:start}
.ill-grid .ill{margin:0}.ill-grid .ill img{width:100%;max-height:360px;object-fit:cover}
.hr{border:0;text-align:center;margin:1.8em 0;color:var(--sub)} .hr::before{content:"* * *";letter-spacing:.4em}
.ch{position:relative}
.st-layer{position:absolute;inset:0;pointer-events:none;overflow:visible;z-index:8}
.st{position:absolute;pointer-events:none;transform-origin:center;filter:drop-shadow(0 2px 4px rgba(0,0,0,.14))}
.cov-frame{border:1px solid currentColor;padding:9px 8px;border-radius:3px;background:rgba(255,255,255,.06);backdrop-filter:blur(2px)}
@media(max-width:860px){input{font-size:16px!important}.toc{display:none}.toc.open{display:block;position:fixed;left:0;right:0;bottom:0;top:auto;width:100%;max-height:68dvh;border-radius:20px 20px 0 0;z-index:40;box-shadow:0 -12px 36px rgba(0,0,0,.28);padding:16px 16px calc(20px + env(safe-area-inset-bottom,0px))}.paper{padding:26px 18px 48px}}
</style>
</head>
<body>
<header class="bar">
  <button class="btn" id="btnToc">목차</button>
  <h1>${escHtml(working.title)}</h1>
  <input class="btn" id="q" type="search" placeholder="본문 검색…" style="width:140px">
  <div class="seg" id="segUser">
    <button data-u="card" class="${initUserMode === 'card' ? 'on' : ''}" title="내가 보낸 채팅을 박스로 또렷하게 구분해요">박스</button>
    <button data-u="subtle" class="${initUserMode === 'subtle' ? 'on' : ''}" title="내 입력 왼쪽에 은은한 선을 표시해요">선</button>
    <button data-u="blend" class="${initUserMode === 'blend' ? 'on' : ''}" title="내 입력을 소설 문단으로 자연스럽게 합쳐요">합본</button>
    <button data-u="hide" class="${initUserMode === 'hide' ? 'on' : ''}" title="AI 서술만 읽어요">숨김</button>
  </div>
  <div class="seg" id="segFont">
    <button data-f="serif" class="${initFont === 'serif' ? 'on' : ''}">명조</button>
    <button data-f="sans" class="${initFont === 'sans' ? 'on' : ''}">고딕</button>
  </div>
  <button class="btn" id="fMinus">A−</button>
  <button class="btn" id="fPlus">A+</button>
  <div class="seg" id="segPaper">
    <button data-p="white">흰종이</button>
    <button data-p="cream">미색</button>
    <button data-p="sepia">세피아</button>
    <button data-p="dark">다크</button>
    <button data-p="oled">칠흑</button>
  </div>
</header>
<div class="layout">
  <aside class="toc" id="toc">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin:0 4px 8px">
      <h3 style="margin:0">회차 목차 (1화당 턴 수)</h3>
    </div>
    <div class="seg" id="segChUnit" style="display:flex;width:100%;margin-bottom:8px">
      <button data-cu="10" style="flex:1">10턴</button>
      <button data-cu="20" style="flex:1">20턴</button>
      <button data-cu="50" style="flex:1">50턴</button>
      <button data-cu="100" style="flex:1">100턴</button>
      <button data-cu="9999" style="flex:1">통째로</button>
    </div>
    <div id="tocList"></div>
  </aside>
  <article class="paper" id="paper">
    <div id="coverBox"></div>
    <div class="book-hd">
      <h2>${escHtml(working.title)}</h2>
      ${working.subtitle ? `<p>${escHtml(working.subtitle)}</p>` : ''}
      <p>${escHtml(working.author || '크랙 로그')} · 총 ${working.stats?.turnCount || 0}턴 · ${(working.stats?.charCount || 0).toLocaleString('ko-KR')}자</p>
    </div>
    <div class="novel" id="novel" style="--n-font:${initFont === 'sans' ? 'var(--font)' : 'var(--serif)'}"></div>
  </article>
</div>
<script type="application/json" id="crack-library-book-data">${safeJson}</script>
<script type="application/json" id="crack-library-stickers-data">${safeStickers}</script>
<script>
(function(){
  const book = JSON.parse(document.getElementById('crack-library-book-data').textContent);
  const stMap = JSON.parse(document.getElementById('crack-library-stickers-data').textContent);
  const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const cssUrl = u => String(u??'').trim().replace(/['"()\\\\\\r\\n]/g,c=>'%'+c.charCodeAt(0).toString(16).padStart(2,'0'));
  const imgSrc = u => (book.offlineImages && book.offlineImages[u]) || u;
  let userMode = '${escHtml(initUserMode)}', fontSize = ${Number(initSize) || 17.5}, query = '';

  // 표지
  const cov = book.cover || {};
  const covUrl = cov.imageUrl ? imgSrc(cov.imageUrl) : '';
  const covFont = cov.font === 'sans' ? 'var(--font)' : 'var(--serif)';
  const obi = cov.obiText ? '<div class="cov-obi">'+esc(cov.obiText)+'</div>' : '';
  const titleInner = '<div style="font-family:'+covFont+';font-size:15.5px;font-weight:700;line-height:1.3;word-break:keep-all">'+esc(book.title)+'</div>'
    +(book.subtitle?'<div style="font-size:10.5px;opacity:.85;margin-top:4px;word-break:keep-all">'+esc(book.subtitle)+'</div>':'');
  const centerStyle = (cov.layout === 'illust' && covUrl) ? 'margin-top:auto;margin-bottom:2px' : 'margin:auto 0';
  document.getElementById('coverBox').innerHTML = '<div class="cover-hero'+(covUrl?' img':'')+'" style="'+(covUrl?'background-image:url(\\''+cssUrl(covUrl)+'\\')':'')+'">'
    +'<div style="font-size:9px;letter-spacing:.08em;opacity:.82">'+esc(cov.badge||'NOVEL READER')+'</div>'
    +'<div style="'+centerStyle+'">'+(cov.layout==='frame'?'<div class="cov-frame">'+titleInner+'</div>':titleInner)+'</div>'
    +'<div>'+(book.author?'<div style="font-size:10px;opacity:.82">'+esc(book.author)+'</div>':'')+obi+'</div></div>';

  function fmt(t){
    let s = esc(t).replace(/\\*\\*([^*\\n]+?)\\*\\*/g,'<strong>$1</strong>').replace(/(^|[^*])\\*([^*\\n]+?)\\*(?!\\*)/g,'$1<em class="nar">$2</em>');
    s = s.replace(/(&quot;(?:(?!&quot;)[^\\n])+&quot;|“[^”\\n]+?”)/g,'<span class="dlg">$1</span>');
    return s.replace(/\\n/g,'<br>');
  }

  const reSinglePipeHud = /^(?:\\[[^\\]\\n]+[|｜][^\\]\\n]+\\]|(?:p\\.\\s*\\d+|#\\s*\\d+|\\d{2,4}\\s*(?:년|[.\\/-])\\s*\\d{1,2}[^|\\n｜]*|(?:Day|Turn|Episode|EP|Stage|제\\s*\\d+\\s*[화장일턴])\\b[^|\\n｜]*)\\s*[|｜]\\s*.+)$/i;
  const rePipeDlg = /^(?:\\*\\*([^*\\n|｜[\\]]{1,20})\\*\\*|([^\\s|｜*<>"“[\\]#\\-•>][^\\n|｜*<>"“[\\]]{0,17}))\\s*[|｜]\\s*(.+)$/;
  const reSpeaker = /^(?:—|―|--)\\s*\\*\\*([^*]+)\\*\\*\\.?\\s*$|^(?:—|―)\\s*([^\\s\\n"—.!?…,;:~'”’()[\\]][^\\n"—.!?…,;:~'”’()[\\]]{0,15})\\s*$/;

  function parseMsg(content, imgs, role){
    const lines = String(content||'').split('\\n'), out = [];
    let buf = [];
    const flush = () => { if(!buf.length)return; const j=buf.join('\\n').trim(); buf=[]; if(j) out.push({t:'p',tx:j,role}); };
    lines.forEach((raw, i) => {
      const tr = raw.trim();
      if(!tr){ flush(); return; }
      const im = /^(?:\\[!\\[([^\\]]*)\\]\\(\\s*((?:https?:\\/\\/|data:image\\/|\\.?\\/?assets\\/)[^\\s)]+)[^)]*\\)\\]\\([^)]*\\)|!\\[([^\\]]*)\\]\\(\\s*((?:https?:\\/\\/|data:image\\/|\\.?\\/?assets\\/)[^\\s)]+)[^)]*\\))$/.exec(tr);
      if(im){ flush(); out.push({t:'ill',u:im[2]||im[4],a:im[1]||im[3]||''}); return; }
      const him = /^<img\\b[^>]*?\\bsrc=["']((?:https?:\\/\\/|data:image\\/|\\.?\\/?assets\\/)[^"']+)["'][^>]*>$/i.exec(tr);
      if(him){ flush(); out.push({t:'ill',u:him[1],a:''}); return; }
      if(/^(-{3,}|\\*{3,}|_{3,})$/.test(tr)){ flush(); out.push({t:'hr'}); return; }
      if(/^[^|\\n｜]{1,24}[|｜][^|\\n｜]{1,36}[|｜].+$/.test(tr) || reSinglePipeHud.test(tr) || (i<4 && (/^p\\.\\s*\\d+/i.test(tr) || (tr.startsWith('>') && tr.length<140)))){ flush(); out.push({t:'hud',tx:tr.replace(/^>\\s*/,'')}); return; }
      const pm = rePipeDlg.exec(tr);
      if(pm){ flush(); const nm=(pm[1]||pm[2]||'').trim(); const spk=(pm[3]||'').trim(); out.push({t:'pipe',nm,tx:spk,role}); return; }
      const sp = reSpeaker.exec(tr);
      if(sp){ flush(); out.push({t:'sp',tx:sp[1]||sp[2]}); return; }
      if(buf.length && (/^["“‘]/.test(tr) || /["”’]\\s*$/.test(buf[buf.length-1]))) flush();
      buf.push(tr);
    });
    flush();
    (imgs||[]).forEach(u => out.push({t:'ill',u,a:''}));
    return out;
  }

  // 턴 수 기준으로 정확히 회차 나누기 (1~20턴 = 제 1화, 21~40턴 = 제 2화)
  let chSize = ${Number(initChSize) > 0 ? Number(initChSize) : 20};
  let chs = [];
  const tocEl = document.getElementById('tocList');

  function buildChapters(){
    chs = [];
    let idx = 0;
    if(book.turns[0]?.prologue && book.turns.length > 1){
      chs.push({title:'프롤로그', sub:'', turns:[book.turns[0]]});
      idx = 1;
    }
    const rest = book.turns.slice(idx);
    if(rest.length){
      if(chSize >= 9999){
        const f = rest[0].no || 1, l = rest[rest.length-1].no || rest.length;
        chs.push({title:'전체 본문', sub:(f===l?f+'턴':f+' ~ '+l+'턴'), turns:rest});
      } else {
        const buckets = [];
        let curB = null, grp = [];
        rest.forEach((t, i) => {
          const no = (Number.isFinite(t.no) && t.no > 0) ? t.no : (i + 1);
          const b = Math.floor((no - 1) / chSize);
          if(curB !== null && b !== curB){ buckets.push({b:curB, sl:grp}); grp = []; }
          curB = b; grp.push(t);
        });
        if(grp.length) buckets.push({b:curB, sl:grp});
        buckets.forEach(({b, sl}) => {
          const f = sl[0].no || (b*chSize+1), l = sl[sl.length-1].no || (f+sl.length-1);
          chs.push({title:'제 '+(b+1)+'화', sub:(f===l?f+'턴':f+' ~ '+l+'턴'), turns:sl});
        });
      }
    }
    tocEl.innerHTML = chs.map((c,i)=>'<button data-ch="'+i+'">'+esc(c.title)+(c.sub?' <span style="opacity:.6;font-size:11px">· '+esc(c.sub)+'</span>':'')+'</button>').join('');
    document.querySelectorAll('#segChUnit button').forEach(btn => btn.classList.toggle('on', Number(btn.dataset.cu) === chSize));
  }
  tocEl.addEventListener('click', e => {
    const b = e.target.closest('button[data-ch]');
    if(b) document.getElementById('ch_'+b.dataset.ch)?.scrollIntoView({behavior:'smooth'});
  });
  document.getElementById('segChUnit').onclick = e => {
    const cu = Number(e.target.dataset?.cu);
    if(!cu) return;
    chSize = cu;
    buildChapters();
    render();
  };
  buildChapters();

  function renderInsGroup(list){
    if(!list || !list.length) return '';
    const fig = it => {
      const src = imgSrc(it.url || it.dataUrl || '');
      if(!src) return '';
      const mh = it.size==='small'?'260px':it.size==='full'?'680px':'460px';
      const mw = it.size==='small'?'72%':'100%';
      return '<figure class="ill"><img src="'+esc(src)+'" loading="lazy" alt="'+esc(it.caption||'')+'" style="max-height:'+mh+';max-width:'+mw+'">'+(it.caption?'<figcaption>'+esc(it.caption)+'</figcaption>':'')+'</figure>';
    };
    if(list.length >= 2 && list[0].layout !== 'stack') return '<div class="ill-grid">'+list.map(fig).join('')+'</div>';
    return list.map(fig).join('');
  }

  function render(){
    const q = query.trim().toLowerCase();
    const allTurnIds = new Set((book.turns||[]).map(t=>t.id));
    const html = chs.map((c, ci) => {
      const inner = c.turns.map(t => {
        if(q){
          const hay = ((t.user?.content||'')+'\\n'+(t.replies||[]).map(r=>r.content||'').join('\\n')).toLowerCase();
          if(!hay.includes(q)) return '';
        }
        const turnIns = (book.insertedImages||[]).filter(it =>
          it && (it.turnId === t.id || (!allTurnIds.has(it.turnId) && it.turnNo != null && it.turnNo === t.no))
        );
        const usedIns = new Set();
        const takeIns = (pi, pos) => {
          const hit = turnIns.filter(it => !usedIns.has(it.id) && (it.pIdx ?? 0) === pi && (it.pos || 'after') === pos);
          hit.forEach(it => usedIns.add(it.id));
          return renderInsGroup(hit);
        };
        const rawU = t.user ? parseMsg(t.user.content, t.user.images, 'user') : [];
        const isPara = b => b.t === 'p' || b.t === 'pipe';
        const hiddenOffset = userMode === 'hide' ? rawU.filter(isPara).length : 0;
        let pIdx = hiddenOffset;
        let hiddenCarryHtml = '';
        if (userMode === 'hide' && hiddenOffset > 0) {
          const hid = turnIns.filter(it => !usedIns.has(it.id) && (it.pIdx ?? 0) < hiddenOffset);
          hid.forEach(it => usedIns.add(it.id));
          hiddenCarryHtml = renderInsGroup(hid);
        }
        const renderBlock = b => {
          if(b.t==='hud') return '<div class="hud">'+esc(b.tx)+'</div>';
          if(b.t==='sp') return '<div class="sp">'+esc(b.tx)+'</div>';
          if(b.t==='hr') return '<hr class="hr">';
          if(b.t==='ill') return '<figure class="ill"><img src="'+esc(imgSrc(b.u))+'" loading="lazy" alt="'+esc(b.a||'')+'">'+(b.a?'<figcaption>'+esc(b.a)+'</figcaption>':'')+'</figure>';
          const curPi = pIdx++;
          const beforeHtml = takeIns(curPi, 'before');
          const afterHtml = takeIns(curPi, 'after');
          const key = t.id + ':' + curPi;
          const hl = book.highlights && book.highlights[key];
          if(b.t==='pipe') return beforeHtml + '<p class="p pipe"'+(hl?.color?' data-hl="'+esc(hl.color)+'"':'')+'><span class="sp-n">'+esc(b.nm)+'</span><span class="sp-b">|</span><span class="dlg">'+fmt(b.tx)+'</span></p>'+(hl?.memo?'<span class="memo">✎ '+esc(hl.memo)+'</span>':'') + afterHtml;
          const cls = 'p' + (b.role==='user' && userMode==='subtle' ? ' u-sub' : '');
          return beforeHtml + '<p class="'+cls+'"'+(hl?.color?' data-hl="'+esc(hl.color)+'"':'')+'>'+fmt(b.tx)+'</p>'
            + (hl?.memo ? '<span class="memo">✎ '+esc(hl.memo)+'</span>' : '') + afterHtml;
        };
        const uBlocks = userMode !== 'hide' ? rawU : [];
        const aBlocks = [];
        (t.replies||[]).forEach(r => aBlocks.push(...parseMsg(r.content, r.images, 'assistant')));
        const tLabel = t.prologue ? '프롤로그' : (t.no ? t.no + '턴' : '');
        let uHtml = '';
        if (uBlocks.length) {
          const innerU = uBlocks.map(renderBlock).join('');
          uHtml = userMode === 'card'
            ? '<div class="u-card"><div class="u-head"><span class="u-pill">나</span><span>'+esc(tLabel)+'</span></div>'+innerU+'</div>'
            : (tLabel ? '<div class="t-div">'+esc(tLabel)+' · 나</div>' : '') + innerU;
        } else if (tLabel && !t.prologue) {
          uHtml = '<div class="t-div">'+esc(tLabel)+'</div>';
        }
        const replyHtml = aBlocks.map(renderBlock).join('');
        const leftover = turnIns.filter(it => !usedIns.has(it.id));
        return uHtml + hiddenCarryHtml + replyHtml + renderInsGroup(leftover);
      }).join('');
      if(q && !inner) return '';
      const chSts = (book.stickers || []).filter(s =>
        s.anchorTurnNo != null ? c.turns.some(t => t.no === s.anchorTurnNo) : (s.chapter ?? 0) === ci
      );
      const stHtml = (!q && chSts.length) ? '<div class="st-layer">'+chSts.map(s => {
        const uri = s.customSrc || stMap[s.stickerId] || stMap[s.id] || '';
        if(!uri) return '';
        return '<img class="st" src="'+esc(uri)+'" alt="" style="left:'+(s.x??50)+'%;top:'+(s.y??20)+'%;width:'+(s.size||72)+'px;height:auto;transform:translate(-50%,-50%) rotate('+(s.rot||0)+'deg)">';
      }).join('')+'</div>' : '';
      return '<section class="ch" id="ch_'+ci+'">'+stHtml+'<div class="ch-t"><small>CHAPTER '+(ci+1)+'</small><h3>'+esc(c.title)+'</h3>'+(c.sub?'<small>'+esc(c.sub)+'</small>':'')+'</div>'+inner+'</section>';
    }).join('');
    document.getElementById('novel').innerHTML = html || '<p style="text-align:center;color:var(--sub);padding:40px">검색 결과가 없어요.</p>';
  }
  render();

  document.getElementById('btnToc').onclick = () => { const el = document.getElementById('toc'); if(window.innerWidth<=860){ el.classList.toggle('open'); el.hidden=false; } else { el.hidden = !el.hidden; } };
  document.getElementById('q').oninput = e => { query = e.target.value; render(); };
  document.getElementById('fMinus').onclick = () => { fontSize = Math.max(13, fontSize - 1); document.getElementById('novel').style.setProperty('--n-size', fontSize+'px'); };
  document.getElementById('fPlus').onclick = () => { fontSize = Math.min(28, fontSize + 1); document.getElementById('novel').style.setProperty('--n-size', fontSize+'px'); };
  document.getElementById('segPaper').onclick = e => {
    const p = e.target.dataset?.p; if(!p) return;
    document.documentElement.dataset.paper = p;
    [...e.currentTarget.children].forEach(b => b.classList.toggle('on', b.dataset.p===p));
  };
  document.querySelector('#segPaper [data-p="${escHtml(initPaper)}"]')?.classList.add('on');
  document.getElementById('segFont').onclick = e => {
    const f = e.target.dataset?.f; if(!f) return;
    document.getElementById('novel').style.setProperty('--n-font', f==='sans'?'var(--font)':'var(--serif)');
    [...e.currentTarget.children].forEach(b => b.classList.toggle('on', b.dataset.f===f));
  };
  document.getElementById('segUser').onclick = e => {
    const u = e.target.dataset?.u; if(!u) return;
    userMode = u;
    [...e.currentTarget.children].forEach(b => b.classList.toggle('on', b.dataset.u===u));
    render();
  };
})();
</script>
</body>
</html>`;

    return new Blob([html], { type: 'text/html;charset=utf-8' });
  }

  // ---------- 3. 개별 도서 & 모든 채팅방 전체 로그(TXT · MD · HTML · JSON) 일괄 내보내기 ----------
  function fmtExportDateTime(d = new Date()) {
    const dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt)) return '';
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
  }

  function bookTurnRangeLabel(book) {
    const turns = book?.turns || [];
    if (!turns.length) return '0턴';
    const hasPrologue = Boolean(turns[0]?.prologue);
    const real = turns.filter(t => !t.prologue);
    if (!real.length) return hasPrologue ? '프롤로그' : '0턴';
    const first = real[0].no ?? 1;
    const last = real[real.length - 1].no ?? real.length;
    const span = first === last ? `${first}턴` : `${first}~${last}턴`;
    return hasPrologue ? `프롤로그 + ${span}` : span;
  }

  function computeBookLogStats(book, includeUser = true) {
    const turns = book?.turns || [];
    const realTurns = turns.filter(t => !t.prologue).length;
    let userChars = 0, aiChars = 0;
    for (const t of turns) {
      if (includeUser && t.user) userChars += String(t.user.content || '').length;
      for (const r of (t.replies || [])) aiChars += String(r.content || '').length;
    }
    return { realTurns, totalChars: userChars + aiChars, userChars, aiChars };
  }

  function buildBookTxtLogText(book, { includeMeta = true, includeUser = true } = {}) {
    const turns = book?.turns || [];
    const stats = computeBookLogStats(book, includeUser);
    const out = ['\uFEFF', `${book.title || '제목 없는 이야기'}\n`];
    if (includeMeta && book.subtitle && book.subtitle !== book.title) {
      out.push(`대화: ${book.subtitle}\n`);
    }
    out.push(`범위: ${bookTurnRangeLabel(book)} · 저장 ${fmtExportDateTime(new Date())}\n`);
    const effectiveId = book.chatId || book.id || '';
    if (includeMeta) {
      out.push(`통계: 총 ${stats.realTurns.toLocaleString('ko-KR')}턴 · ${stats.totalChars.toLocaleString('ko-KR')}자${includeUser ? ` (내 입력 ${stats.userChars.toLocaleString('ko-KR')}자 / AI ${stats.aiChars.toLocaleString('ko-KR')}자)` : ' (AI 서술만)'}\n`);
      if (effectiveId) out.push(`채팅방 ID: ${effectiveId}\n`);
      if (book.userNote && String(book.userNote).trim()) {
        out.push(`\n유저노트:\n${String(book.userNote).trim()}\n`);
      }
      const mem = Array.isArray(book.memories) ? book.memories.filter(m => m && (m.title || m.summary)) : [];
      if (mem.length) {
        out.push(`\n장기기억 ${mem.length.toLocaleString('ko-KR')}개:\n`);
        out.push(mem.map(m => `- ${m.title ? `${m.title}: ` : ''}${m.summary || ''}`).join('\n') + '\n');
      }
    }

    const fmtExtraImgs = m => {
      const list = (m?.images || []).filter(u => u && /^https?:\/\//i.test(u) && !/^https:\/\/crack-painter\.local\//i.test(u) && !String(m.content || '').includes(u));
      return list.length ? `\n${list.join('\n')}` : '';
    };

    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      const blocks = [];
      if (includeUser && t.user) {
        const uTxt = String(t.user.content || '')
          .replace(/!\[[^\]]*\]\(https:\/\/crack-painter\.local\/[^)]+\)/g, '')
          .trim();
        if (uTxt || t.user.images?.length) blocks.push(`[USER]\n${uTxt}${fmtExtraImgs(t.user)}`);
      }
      for (const r of (t.replies || [])) {
        const rTxt = String(r.content || '')
          .replace(/!\[([^\]]*)\]\(https:\/\/crack-painter\.local\/[^)]+\)/g, (_, alt) => alt ? `[크랙 페인터 삽화: ${alt}]` : '[크랙 페인터 삽화]')
          .trim();
        if (rTxt || r.images?.length) blocks.push(`[CHARACTER]\n${rTxt}${fmtExtraImgs(r)}`);
      }
      if (!blocks.length) continue;
      const headNo = t.prologue ? '프롤로그' : (t.no ?? (i + 1));
      out.push(`\n===== TURN ${headNo} =====\n${blocks.join('\n\n')}\n`);
    }
    return out.join('');
  }

  function buildBookMdLogText(book, { includeMeta = true, includeUser = true } = {}) {
    const turns = book?.turns || [];
    const stats = computeBookLogStats(book, includeUser);
    const out = [`# ${book.title || '제목 없는 이야기'}\n\n`];
    if (includeMeta && book.subtitle && book.subtitle !== book.title) {
      out.push(`- 대화: ${book.subtitle}\n`);
    }
    out.push(`- 범위: ${bookTurnRangeLabel(book)}\n`);
    out.push(`- 저장: ${fmtExportDateTime(new Date())}\n`);
    const effectiveId = book.chatId || book.id || '';
    if (includeMeta && effectiveId) out.push(`- 채팅방 ID: \`${effectiveId}\`\n`);
    if (includeMeta) {
      out.push(`\n> 총 ${stats.realTurns.toLocaleString('ko-KR')}턴 · ${stats.totalChars.toLocaleString('ko-KR')}자${includeUser ? ` (내 입력 ${stats.userChars.toLocaleString('ko-KR')}자 / AI ${stats.aiChars.toLocaleString('ko-KR')}자)` : ' (AI 서술만)'}\n\n`);
      if (book.userNote && String(book.userNote).trim()) {
        const quoted = String(book.userNote).trim().split('\n').map(l => `> ${l}`).join('\n');
        out.push(`## 유저노트\n\n${quoted}\n\n`);
      }
      const mem = Array.isArray(book.memories) ? book.memories.filter(m => m && (m.title || m.summary)) : [];
      if (mem.length) {
        out.push(`## 장기기억 (${mem.length.toLocaleString('ko-KR')}개)\n\n`);
        out.push(mem.map(m => `- ${m.title ? `**${m.title}** — ` : ''}${m.summary || ''}`).join('\n') + '\n\n');
      }
    }
    out.push('---\n\n');

    const safeMd = s => {
      const str = String(s || '');
      const end = str.lastIndexOf('-->');
      return str.replace(/<!--/g, (o, idx) => idx > end ? '&lt;!--' : o);
    };
    const fmtExtraImgs = m => {
      const list = (m?.images || []).filter(u => u && /^https?:\/\//i.test(u) && !/^https:\/\/crack-painter\.local\//i.test(u) && !String(m.content || '').includes(u));
      return list.length ? `\n\n${list.map((u, idx) => `[이미지 ${idx + 1}](${u})`).join(' · ')}` : '';
    };

    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      const heading = t.prologue ? '프롤로그' : `${t.no ?? (i + 1)}턴`;
      const parts = [];
      if (includeUser && t.user) {
        const uTxt = safeMd(t.user.content || '').trim();
        if (uTxt || t.user.images?.length) parts.push(`**나**\n\n${uTxt}${fmtExtraImgs(t.user)}\n\n`);
      }
      for (const r of (t.replies || [])) {
        let rTxt = String(r.content || '').replace(
          /!\[([^\]]*)\]\((https:\/\/crack-painter\.local\/[^)]+)\)/g,
          (_, alt) => alt ? `*[크랙 페인터 삽화: ${alt}]*` : `*[크랙 페인터 삽화]*`
        );
        rTxt = safeMd(rTxt).trim();
        const who = t.prologue ? '프롤로그' : 'AI';
        if (rTxt || r.images?.length) parts.push(`**${who}**\n\n${rTxt}${fmtExtraImgs(r)}\n\n`);
      }
      if (!parts.length) continue;
      out.push(`## ${heading}\n\n${parts.join('')}`);
    }
    return out.join('');
  }

  function buildBookTxtLog(book, opts = {}) {
    return new Blob([buildBookTxtLogText(book, opts)], { type: 'text/plain;charset=utf-8' });
  }

  function buildBookMdLog(book, opts = {}) {
    return new Blob([buildBookMdLogText(book, opts)], { type: 'text/markdown;charset=utf-8' });
  }

  async function exportBooksLogsArchive(books, {
    format = 'txt', // txt | md | html | json | all
    includeMeta = true,
    includeUser = true,
    embedImages = false,
    customStickers = [],
    readerPrefs = {},
    onProgress,
  } = {}) {
    const list = Array.isArray(books) ? books.filter(Boolean) : [];
    if (!list.length) throw new Error('내보낼 도서(채팅방)를 한 개 이상 선택해 주세요.');

    const S = global.CrackStorage;
    const entries = [];
    const usedPaths = new Set();
    const summaryLines = [];
    let totalTurnsAll = 0;
    let totalCharsAll = 0;

    const allocPath = (folder, stem, ext) => {
      const prefix = folder ? `${folder}/` : '';
      let path = `${prefix}${stem}.${ext}`;
      let seq = 2;
      while (usedPaths.has(path.toLowerCase())) {
        path = `${prefix}${stem}_${seq++}.${ext}`;
      }
      usedPaths.add(path.toLowerCase());
      return path;
    };

    const effectivePrefs = includeUser ? readerPrefs : { ...readerPrefs, userMode: 'hide' };

    for (let i = 0; i < list.length; i++) {
      const book = list[i];
      onProgress?.({ current: i + 1, total: list.length, title: book.title || '제목 없음', phase: 'book' });
      await new Promise(r => setTimeout(r, 0));

      const stats = computeBookLogStats(book, includeUser);
      totalTurnsAll += stats.realTurns;
      totalCharsAll += stats.totalChars;

      const subSlug = (book.subtitle && book.subtitle !== book.title)
        ? `_${S.fileSafeName(book.subtitle).slice(0, 24)}`
        : '';
      const shortTag = String(book.chatId || book.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(-6);
      const stem = `${S.fileSafeName(book.title)}${subSlug}_전체${stats.realTurns}턴${shortTag ? `_${shortTag}` : ''}`;

      if (format === 'txt' || format === 'all') {
        const blob = buildBookTxtLog(book, { includeMeta, includeUser });
        entries.push({ name: allocPath(format === 'all' ? 'txt' : '', stem, 'txt'), data: blob });
      }
      if (format === 'md' || format === 'all') {
        const blob = buildBookMdLog(book, { includeMeta, includeUser });
        entries.push({ name: allocPath(format === 'all' ? 'md' : '', stem, 'md'), data: blob });
      }
      if (format === 'html' || format === 'all') {
        const htmlBlob = await buildStandaloneBookHtml(book, {
          embedImages,
          customStickers,
          readerPrefs: effectivePrefs,
          onProgress: (cur, tot) => {
            onProgress?.({ current: i + 1, total: list.length, title: book.title, phase: 'image', imgCur: cur, imgTot: tot });
          },
        });
        entries.push({ name: allocPath(format === 'all' ? 'html' : '', `${stem}_소장본`, 'html'), data: htmlBlob });
      }
      if (format === 'json' || format === 'all') {
        const jsonData = includeUser
          ? book
          : { ...book, turns: (book.turns || []).map(t => ({ ...t, user: null })) };
        const blob = new Blob([JSON.stringify(jsonData, null, 2)], { type: 'application/json;charset=utf-8' });
        entries.push({ name: allocPath(format === 'all' ? 'json' : '', stem, 'book.json'), data: blob });
      }

      summaryLines.push(
        `${String(i + 1).padStart(3, '0')}. ${book.title}${book.subtitle && book.subtitle !== book.title ? ` (${book.subtitle})` : ''} — ${stats.realTurns.toLocaleString('ko-KR')}턴 · ${stats.totalChars.toLocaleString('ko-KR')}자${book.chatId ? ` [ID: ${book.chatId}]` : ''}`
      );
    }

    const fmtNames = { txt: 'TXT', md: 'MD', html: '소장본HTML', json: 'JSON', all: '통합팩' };
    const report = [
      '\uFEFF크랙 라이브러리 — 모든 채팅방 로그 전체 내보내기 요약',
      `저장 시각: ${fmtExportDateTime(new Date())}`,
      `내보낸 형식: ${fmtNames[format] || format.toUpperCase()}`,
      `저장된 채팅방(도서): ${list.length.toLocaleString('ko-KR')}권`,
      `합계 분량: 총 ${totalTurnsAll.toLocaleString('ko-KR')}턴 · ${totalCharsAll.toLocaleString('ko-KR')}자`,
      '',
      '=== 내보낸 채팅방 목록 ===',
      ...summaryLines,
      '',
    ].join('\n');
    entries.unshift({ name: '_전체목록_요약.txt', data: report });

    onProgress?.({ current: list.length, total: list.length, title: '', phase: 'zip' });
    const zipBlob = await S.makeZipBlobAsync(entries);
    const now = new Date();
    const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const filename = `크랙라이브러리_전체로그_${list.length}개방_${fmtNames[format] || 'LOG'}_${ymd}.zip`;
    return { blob: zipBlob, filename, count: list.length, totalTurns: totalTurnsAll, totalChars: totalCharsAll };
  }

  global.CrackStandalone = {
    renderQuoteCardPng,
    buildStandaloneBookHtml,
    buildBookTxtLogText,
    buildBookMdLogText,
    buildBookTxtLog,
    buildBookMdLog,
    exportBooksLogsArchive,
  };
})(window);
