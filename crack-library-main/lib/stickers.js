/* 크랙 라이브러리 — 다꾸 스티커 · 마스킹테이프 · 빈티지 우표 · 왁스실링 · 다이어리 스탬프 팩 */
(function (global) {
  'use strict';

  // SVG 기반 고해상도 다꾸 스티커 & 마스킹테이프 24종 (어떤 배율로 키워도 깨지지 않음 + Canvas 발췌 카드 호환!)
  const BUILTIN_STICKERS = [
    {
      id: 'tape_pink', name: '분홍 체크 마스킹테이프', cat: 'tape', defaultW: 118,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 38"><defs><pattern id="p1" width="14" height="14" patternUnits="userSpaceOnUse"><rect width="14" height="14" fill="#fbd2dd"/><rect width="7" height="7" fill="#f5abc0" opacity=".55"/><rect x="7" y="7" width="7" height="7" fill="#f5abc0" opacity=".55"/></pattern></defs><path d="M4 3 L136 2 L133 19 L137 35 L3 36 L7 19 Z" fill="url(#p1)" opacity=".88"/></svg>`,
    },
    {
      id: 'tape_blue', name: '하늘 모눈 마스킹테이프', cat: 'tape', defaultW: 118,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 38"><defs><pattern id="p2" width="12" height="12" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="#cde5fb"/><path d="M12 0H0V12" fill="none" stroke="#8abcf0" stroke-width="1"/></pattern></defs><path d="M3 2 L137 3 L134 19 L136 36 L4 35 L6 19 Z" fill="url(#p2)" opacity=".88"/></svg>`,
    },
    {
      id: 'tape_mint', name: '민트 도트 마스킹테이프', cat: 'tape', defaultW: 118,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 38"><defs><pattern id="p3" width="14" height="14" patternUnits="userSpaceOnUse"><rect width="14" height="14" fill="#cdeee2"/><circle cx="7" cy="7" r="2.4" fill="#7ec9af"/></pattern></defs><path d="M4 2 L136 3 L133 19 L137 35 L3 36 L6 19 Z" fill="url(#p3)" opacity=".88"/></svg>`,
    },
    {
      id: 'tape_vintage', name: '크라프트 종이 테이프', cat: 'tape', defaultW: 120,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 38"><path d="M3 3 L137 2 L134 19 L136 35 L4 36 L7 19 Z" fill="#dcc3a1" opacity=".86"/><path d="M14 19 H126" stroke="#a68763" stroke-width="1" stroke-dasharray="4 4" opacity=".6"/></svg>`,
    },
    {
      id: 'tape_star', name: '별빛 라벤더 테이프', cat: 'tape', defaultW: 120,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 38"><path d="M4 3 L136 2 L133 19 L137 35 L3 36 L6 19 Z" fill="#dcd3f8" opacity=".9"/><g fill="#fff"><circle cx="24" cy="18" r="2"/><circle cx="52" cy="13" r="1.6"/><circle cx="88" cy="24" r="2"/><circle cx="114" cy="15" r="1.7"/><path d="M70 11l1.8 4.2 4.2 1.8-4.2 1.8-1.8 4.2-1.8-4.2-4.2-1.8 4.2-1.8z"/></g></svg>`,
    },
    {
      id: 'wax_rose', name: '로즈 왁스 실링', cat: 'vintage', defaultW: 68,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><path d="M40 7c8-1 14 4 20 9s13 11 12 21-6 17-11 24-12 13-22 12-17-7-23-13S5 45 7 35s7-17 14-22S32 8 40 7z" fill="#b9485b"/><circle cx="40" cy="40" r="22" fill="none" stroke="#923142" stroke-width="2.2"/><circle cx="40" cy="40" r="19" fill="#c75468"/><path d="M40 31c3-4 9-3 10 2 1 5-5 9-10 14-5-5-11-9-10-14 1-5 7-6 10-2z" fill="#f6ccd3" opacity=".85"/></svg>`,
    },
    {
      id: 'wax_gold', name: '골드 왁스 실링', cat: 'vintage', defaultW: 68,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><path d="M41 6c9 0 15 6 22 12s11 13 10 23-7 17-13 23-13 11-22 10-17-6-23-13S6 45 8 36s8-17 15-23S32 6 41 6z" fill="#c99b49"/><circle cx="40" cy="40" r="21" fill="#d8ad5d" stroke="#9f752b" stroke-width="2"/><path d="M40 27l3.2 8.4 8.8.7-6.7 5.7 2.1 8.6L40 45.7l-7.4 4.7 2.1-8.6-6.7-5.7 8.8-.7z" fill="#fff3d6" opacity=".88"/></svg>`,
    },
    {
      id: 'stamp_post', name: '빈티지 우표 (달밤)', cat: 'vintage', defaultW: 72,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 96"><rect x="6" y="6" width="68" height="84" rx="3" fill="#faf5ea" stroke="#cbbba0" stroke-width="2" stroke-dasharray="3 3"/><rect x="13" y="13" width="54" height="62" fill="#283552"/><circle cx="46" cy="33" r="10" fill="#f7e3a1"/><circle cx="50" cy="30" r="9" fill="#283552"/><path d="M13 62 Q28 50 42 59 T67 55 V75 H13 Z" fill="#182036"/><text x="40" y="85" font-size="8" text-anchor="middle" fill="#6d5d47" font-family="Georgia,serif">ARCHIVE · 26</text></svg>`,
    },
    {
      id: 'stamp_letter', name: '러브레터 봉투', cat: 'cute', defaultW: 72,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 68"><rect x="5" y="9" width="80" height="52" rx="7" fill="#fff9f5" stroke="#e4c3b8" stroke-width="2"/><path d="M7 12 L45 40 L83 12" fill="none" stroke="#e4c3b8" stroke-width="2"/><path d="M45 33c2.5-3.3 7.5-2.5 8.3 1.7.8 4.2-4.2 7.5-8.3 11.5-4.1-4-9.1-7.3-8.3-11.5.8-4.2 5.8-5 8.3-1.7z" fill="#f0718b"/></svg>`,
    },
    {
      id: 'heart_pastel', name: '파스텔 통통 하트', cat: 'cute', defaultW: 56,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><path d="M36 60C20 48 10 38 10 25c0-8 6.5-14 14.5-14 4.8 0 9 2.3 11.5 6 2.5-3.7 6.7-6 11.5-6C55.5 11 62 17 62 25c0 13-10 23-26 35z" fill="#ff8fab" stroke="#fff" stroke-width="3.5"/><ellipse cx="23" cy="21" rx="4" ry="2.4" transform="rotate(-30 23 21)" fill="#fff" opacity=".65"/></svg>`,
    },
    {
      id: 'heart_blue', name: '소다 하트', cat: 'cute', defaultW: 56,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><path d="M36 60C20 48 10 38 10 25c0-8 6.5-14 14.5-14 4.8 0 9 2.3 11.5 6 2.5-3.7 6.7-6 11.5-6C55.5 11 62 17 62 25c0 13-10 23-26 35z" fill="#7cc0ff" stroke="#fff" stroke-width="3.5"/><ellipse cx="23" cy="21" rx="4" ry="2.4" transform="rotate(-30 23 21)" fill="#fff" opacity=".65"/></svg>`,
    },
    {
      id: 'ribbon_pink', name: '새틴 리본', cat: 'cute', defaultW: 72,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 70"><path d="M45 33 C28 14 10 18 12 33 C14 47 30 45 45 35 Z" fill="#f79bb4" stroke="#fff" stroke-width="2"/><path d="M45 33 C62 14 80 18 78 33 C76 47 60 45 45 35 Z" fill="#f79bb4" stroke="#fff" stroke-width="2"/><path d="M42 36 L26 62 L35 58 L39 64 L45 42" fill="#ef7fa0"/><path d="M48 36 L64 62 L55 58 L51 64 L45 42" fill="#ef7fa0"/><circle cx="45" cy="34" r="6.5" fill="#fbd0dc" stroke="#ef7fa0" stroke-width="1.5"/></svg>`,
    },
    {
      id: 'sparkle_gold', name: '반짝 별무리', cat: 'cute', defaultW: 64,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><path d="M40 8 L45 31 L68 36 L45 41 L40 64 L35 41 L12 36 L35 31 Z" fill="#ffd460" stroke="#fff" stroke-width="2.5"/><path d="M62 50 L64.5 59.5 L74 62 L64.5 64.5 L62 74 L59.5 64.5 L50 62 L59.5 59.5 Z" fill="#ffe394"/><circle cx="20" cy="18" r="3.5" fill="#ffe394"/></svg>`,
    },
    {
      id: 'clip_gold', name: '골드 페이퍼클립', cat: 'vintage', defaultW: 48,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 95"><path d="M16 26 V68 A11 11 0 0 0 38 68 V20 A15 15 0 0 0 8 20 V64" fill="none" stroke="#d4a44a" stroke-width="4.2" stroke-linecap="round"/></svg>`,
    },
    {
      id: 'clover', name: '네잎클로버', cat: 'cute', defaultW: 60,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><g fill="#6dc993" stroke="#fff" stroke-width="2"><path d="M40 38 C28 24 23 12 33 10 C40 9 40 18 40 18 C40 18 40 9 47 10 C57 12 52 24 40 38Z"/><path d="M40 42 C28 56 23 68 33 70 C40 71 40 62 40 62 C40 62 40 71 47 70 C57 68 52 56 40 42Z"/><path d="M38 40 C24 28 12 23 10 33 C9 40 18 40 18 40 C18 40 9 40 10 47 C12 57 24 52 38 40Z"/><path d="M42 40 C56 28 68 23 70 33 C71 40 62 40 62 40 C62 40 71 40 70 47 C68 57 56 52 42 40Z"/></g><circle cx="40" cy="40" r="4" fill="#4fa874"/></svg>`,
    },
    {
      id: 'coffee_ring', name: '커피잔 자국', cat: 'vintage', defaultW: 82,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90"><circle cx="45" cy="45" r="34" fill="none" stroke="#9e744f" stroke-width="3.2" opacity=".35"/><circle cx="46" cy="44" r="32" fill="none" stroke="#7d5634" stroke-width="1.2" opacity=".28"/><circle cx="75" cy="65" r="3" fill="#9e744f" opacity=".32"/></svg>`,
    },
    {
      id: 'memo_sticky', name: '미니 포스트잇', cat: 'vintage', defaultW: 78,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90"><path d="M10 12 H80 V66 L64 82 H10 Z" fill="#fff4a8" stroke="#e5d677" stroke-width="1.5"/><path d="M64 82 V66 H80 Z" fill="#ead975"/><rect x="30" y="6" width="30" height="10" rx="2" fill="#f7b6c8" opacity=".75"/></svg>`,
    },
    {
      id: 'bunny', name: '모찌 토끼', cat: 'cute', defaultW: 64,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><ellipse cx="29" cy="22" rx="7" ry="16" transform="rotate(-10 29 22)" fill="#fff" stroke="#dcd6d8" stroke-width="2"/><ellipse cx="51" cy="22" rx="7" ry="16" transform="rotate(10 51 22)" fill="#fff" stroke="#dcd6d8" stroke-width="2"/><ellipse cx="29" cy="23" rx="3.5" ry="10" transform="rotate(-10 29 23)" fill="#fbd0dc"/><ellipse cx="51" cy="23" rx="3.5" ry="10" transform="rotate(10 51 23)" fill="#fbd0dc"/><ellipse cx="40" cy="49" rx="23" ry="19" fill="#fff" stroke="#dcd6d8" stroke-width="2"/><circle cx="32" cy="47" r="2.3" fill="#3a2e32"/><circle cx="48" cy="47" r="2.3" fill="#3a2e32"/><ellipse cx="25" cy="52" rx="4" ry="2.2" fill="#fbc2d0"/><ellipse cx="55" cy="52" rx="4" ry="2.2" fill="#fbc2d0"/><path d="M37 52 Q40 55 43 52" fill="none" stroke="#3a2e32" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    },
    {
      id: 'cat_paw', name: '냥발바닥 도장', cat: 'cute', defaultW: 58,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><circle cx="40" cy="42" r="28" fill="#fff5f7" stroke="#f3c6d1" stroke-width="2"/><ellipse cx="40" cy="49" rx="11" ry="8.5" fill="#f297b0"/><ellipse cx="26" cy="36" rx="4.5" ry="5.5" transform="rotate(-20 26 36)" fill="#f297b0"/><ellipse cx="35" cy="30" rx="4.2" ry="5.5" transform="rotate(-6 35 30)" fill="#f297b0"/><ellipse cx="45" cy="30" rx="4.2" ry="5.5" transform="rotate(6 45 30)" fill="#f297b0"/><ellipse cx="54" cy="36" rx="4.5" ry="5.5" transform="rotate(20 54 36)" fill="#f297b0"/></svg>`,
    },
    {
      id: 'badge_fav', name: '명장면 스탬프', cat: 'vintage', defaultW: 78,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 110 46"><rect x="4" y="5" width="102" height="36" rx="7" fill="none" stroke="#d94f6b" stroke-width="2.5"/><rect x="8" y="9" width="94" height="28" rx="4" fill="none" stroke="#d94f6b" stroke-width="1" stroke-dasharray="3 2"/><text x="55" y="28" font-size="13" font-weight="700" text-anchor="middle" fill="#d94f6b" font-family="sans-serif">★ BEST SCENE</text></svg>`,
    },
  ];

  // 플레이 다이어리 감정 · 사건 스탬프 12종
  const DIARY_STAMPS = [
    { id: 'flutter', icon: '💗', label: '설렘 폭발' },
    { id: 'sweet',   icon: '🍯', label: '달달함' },
    { id: 'tears',   icon: '💧', label: '눈물 줄줄' },
    { id: 'spicy',   icon: '🔥', label: '매운맛' },
    { id: 'angst',   icon: '🥀', label: '찌통 · 갈등' },
    { id: 'peace',   icon: '🌿', label: '힐링 일상' },
    { id: 'plot',    icon: '🗝️', label: '떡밥 회수' },
    { id: 'laugh',   icon: '🤭', label: '티키타카' },
    { id: 'night',   icon: '🌙', label: '밤샘 정주행' },
    { id: 'ending',  icon: '🎬', label: '엔딩 · 완결' },
    { id: 'shock',   icon: '⚡', label: '소름 반전' },
    { id: 'crown',   icon: '👑', label: '인생 회차' },
  ];

  // 발췌 카드 배경 테마 6종
  const QUOTE_THEMES = [
    { id: 'cream',   name: '미색 책종이', bg: '#fbf7ef', ink: '#29231d', sub: '#85786a', border: '#e3d8c6', font: 'serif' },
    { id: 'mac',     name: '맥 메모장',   bg: '#ffffff', ink: '#1d1d1f', sub: '#7a7a80', border: '#e2e2e7', font: 'sans', macLights: true },
    { id: 'cinema',  name: '다크 시네마', bg: '#18191e', ink: '#f2efe9', sub: '#99979e', border: '#2e303a', font: 'serif' },
    { id: 'rose',    name: '로맨스 파스텔', bg: 'linear-gradient(145deg, #fff3f6, #f7e3ec)', bgSolid: '#fdf0f4', ink: '#3e232d', sub: '#996a7a', border: '#edd0dc', font: 'serif' },
    { id: 'letter',  name: '빈티지 편지지', bg: '#f2e8d5', ink: '#362a1d', sub: '#7d6850', border: '#d4c3a5', font: 'serif', ruled: true },
    { id: 'sky',     name: '새벽 공기',   bg: 'linear-gradient(145deg, #eef5fc, #dce9f8)', bgSolid: '#e9f2fc', ink: '#1d2d42', sub: '#647d9c', border: '#c7dbf2', font: 'sans' },
  ];

  function stickerDataUri(st) {
    if (st.dataUrl) return st.dataUrl;
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(st.svg);
  }

  function findSticker(id, customList = []) {
    return BUILTIN_STICKERS.find(s => s.id === id) || customList.find(s => s.id === id) || null;
  }

  global.CrackStickers = {
    BUILTIN_STICKERS,
    DIARY_STAMPS,
    QUOTE_THEMES,
    stickerDataUri,
    findSticker,
  };
})(window);
