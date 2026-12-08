/**
 * 서지실 송년회: Thanks to 익명 편지 서버 (Google Apps Script)
 *
 * 화면은 GitHub Pages에 있고, 이 스크립트는 Google Sheet를 읽고 쓰는 서버 역할만 합니다.
 *   GET  ?action=config        : 화면에 필요한 이름, 문구, 금액, 전체 통수
 *   POST {action:"send", ...}  : 익명 편지 저장
 *   POST {action:"inbox", k}   : 개인 토큰에 해당하는 사람이 받은 편지
 *
 * Sheet 구성
 *   설정   : 행사 이름, 연도, 선물 상한, 글자 수, 편지 접수 열림/마감, 회차
 *   멤버   : 참가자 이름 (A열), 받은 편지함 토큰 (B열)
 *   안내   : 화이트 엘리펀트 진행 순서와 규칙
 *   Thanks : 참석자가 남긴 편지 기록 (자동으로 쌓임)
 */
const SH = { C: '설정', M: '멤버', G: '안내', T: 'Thanks' };
const KEY = { TITLE: '행사 이름', YEAR: '연도', PRICE: '선물 상한(원)', MAX: '메시지 최대 글자', OPEN: '편지 접수', ROUND: '회차', INBOX: '받은 편지 공개' };
const DEFAULT_SETTINGS = [
  [KEY.TITLE, '서지실 송년회', '화면 맨 위 제목'],
  [KEY.YEAR, 2026, '제목 앞에 붙는 연도'],
  [KEY.PRICE, 25000, '안내 화면에 표시되는 선물 금액 상한. 안내 시트의 {상한} 자리에도 들어갑니다.'],
  [KEY.MAX, 300, '편지 한 통의 최대 글자 수'],
  [KEY.OPEN, '열림', '열림 또는 마감. 마감이면 편지를 받지 않습니다.'],
  [KEY.INBOX, '닫힘', '공개 또는 닫힘. 공개이면 각자의 개인 주소에서 받은 편지가 보입니다.'],
  [KEY.ROUND, 1, '숫자를 바꾸면 모든 참석자 화면의 "이미 보낸 동료" 표시가 풀립니다. 테스트 후 본 행사 전에 올려 주세요.']
];
const DEFAULT_GUIDE = [
  ['순서', '포장한 선물을 이름표 없이 한곳에 모읍니다.'],
  ['순서', '번호를 뽑아 순서를 정합니다.'],
  ['순서', '1번이 선물 하나를 골라 모두 앞에서 엽니다.'],
  ['순서', '2번부터는 새 선물을 열거나, 이미 열린 다른 사람의 선물을 빼앗습니다.'],
  ['순서', '빼앗긴 사람은 바로 다시 고릅니다. 누군가 새 선물을 열면 그 차례가 끝납니다.'],
  ['순서', '모두 끝나면 1번에게 선물을 맞바꿀 기회가 한 번 주어집니다.'],
  ['규칙', '선물은 {상한}원 이하, 반드시 포장합니다.'],
  ['규칙', '한 선물은 두 번까지만 빼앗기고, 그 뒤에는 주인이 확정됩니다.'],
  ['규칙', '방금 빼앗긴 선물은 바로 되찾을 수 없습니다.'],
  ['규칙', '자기가 가져온 선물은 고르지 않습니다.']
];

/* ---------- Sheet 메뉴 ---------- */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('송년회')
    .addItem('1. 시트 준비', 'setupSheets')
    .addItem('2. 웹 앱 주소 확인 (배포 후)', 'showUrl')
    .addSeparator()
    .addItem('편지 접수 열기', 'openLetters')
    .addItem('편지 접수 마감', 'closeLetters')
    .addSeparator()
    .addItem('받은 편지 공개하기', 'openInbox')
    .addItem('받은 편지 닫기', 'closeInbox')
    .addToUi();
}

/** Sheet를 직접 고치면 바로 화면에 반영되도록 캐시를 비운다. */
function onEdit() {
  CacheService.getScriptCache().remove('cfg');
}

function setupSheets() {
  const ss = SpreadsheetApp.getActive();
  const mk = function (name, header, rows) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.appendRow(header);
      sh.setFrozenRows(1);
      if (rows && rows.length) sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
    }
    return sh;
  };
  const names = [];
  for (let i = 1; i <= 12; i++) names.push(['참가자' + i]);
  mk(SH.C, ['항목', '값', '설명'], DEFAULT_SETTINGS);
  mk(SH.M, ['이름', '받은 편지 토큰'], names);
  mk(SH.G, ['구분', '내용'], DEFAULT_GUIDE);
  mk(SH.T, ['시각', '받는 사람', '메시지', '묶음 ID'], null);
  CacheService.getScriptCache().remove('cfg');
  ss.toast('멤버 시트 A열의 이름을 실제 참석자로 바꿔 주세요. 웹 앱 배포는 한 번만 하면 됩니다.', '시트 준비 완료', 8);
}

function openLetters() { setSetting_(KEY.OPEN, '열림', '편지를 다시 받습니다.'); }
function closeLetters() { setSetting_(KEY.OPEN, '마감', '편지 접수를 마감했습니다.'); }
function openInbox() { setSetting_(KEY.INBOX, '공개', '각자의 개인 주소에서 받은 편지가 보입니다.'); }
function closeInbox() { setSetting_(KEY.INBOX, '닫힘', '받은 편지함을 닫았습니다.'); }

/** 설정 시트의 항목 값을 바꾼다. 항목이 없으면 맨 아래에 추가한다. */
function setSetting_(key, value, message) {
  const sh = sheet_(SH.C);
  const rows = sh.getDataRange().getValues();
  let row = -1;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === key) { row = i + 1; break; }
  }
  if (row < 0) {
    row = sh.getLastRow() + 1;
    sh.getRange(row, 1).setValue(key);
  }
  sh.getRange(row, 2).setValue(value);
  CacheService.getScriptCache().remove('cfg');
  SpreadsheetApp.getActive().toast(message, 'Thanks to', 5);
}

/* ---------- 웹 앱 ---------- */

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'config';
  if (action === 'config') return json_(getConfig());
  return json_({ ok: false, error: '알 수 없는 요청입니다.' });
}

function doPost(e) {
  let p;
  try {
    p = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: '요청 형식이 올바르지 않습니다.' });
  }
  if (p && p.action === 'send') return json_(sendThanks(p));
  if (p && p.action === 'inbox') return json_(inbox(p));
  return json_({ ok: false, error: '알 수 없는 요청입니다.' });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** 배포한 웹 앱 주소(/exec)를 보여 준다. 이 주소를 화면 쪽 config.json의 apiUrl에 넣는다. */
function showUrl() {
  const url = ScriptApp.getService().getUrl();
  SpreadsheetApp.getUi().alert(url
    ? '웹 앱 주소:\n\n' + url
    : '아직 배포되지 않았습니다. Apps Script 편집기에서 배포 > 새 배포 > 웹 앱으로 배포해 주세요.');
}

/** 화면에 필요한 값. 누가 누구에게 보냈는지는 포함하지 않고 전체 통수만 내려보낸다. */
function getConfig() {
  try {
    return { ok: true, config: load_(false) };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
}

/** 익명 편지 저장. 보낸 사람은 받지도, 기록하지도 않는다. */
function sendThanks(p) {
  try {
    p = p || {};
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      const cfg = load_(true);
      if (!cfg.open) throw new Error('편지 접수를 마감했어요.');
      const recipients = (Array.isArray(p.recipients) ? p.recipients : []).map(String)
        .filter(function (n, i, a) { return a.indexOf(n) === i; });
      if (!recipients.length) throw new Error('편지를 받을 동료를 한 명 이상 골라주세요.');
      if (recipients.some(function (n) { return cfg.participants.indexOf(n) < 0; })) {
        throw new Error('명단에 없는 이름이 있어요. 화면을 새로 고친 뒤 다시 골라주세요.');
      }
      const msg = String(p.message == null ? '' : p.message).replace(/\r\n?/g, '\n').trim();
      if (!msg) throw new Error('전하고 싶은 마음을 적어주세요.');
      if (msg.length > cfg.msgMax) throw new Error('편지는 ' + cfg.msgMax + '자 이내로 적어주세요.');
      const sh = sheet_(SH.T);
      const now = new Date();
      const batch = Utilities.getUuid().slice(0, 8);
      // 메시지 앞에 ' 를 붙여 수식, 날짜, 숫자로 해석되지 않게 한다.
      const rows = recipients.map(function (n) { return [now, n, "'" + msg, batch]; });
      sh.getRange(sh.getLastRow() + 1, 1, rows.length, 4).setValues(rows);
      cfg.total += rows.length;
      CacheService.getScriptCache().put('cfg', JSON.stringify(cfg), 20);
      return { ok: true, total: cfg.total };
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
}

/**
 * 개인 토큰으로 자기가 받은 편지만 돌려준다.
 * 토큰은 멤버 시트 B열에 있고, 다른 사람의 편지나 명단은 응답에 포함하지 않는다.
 */
function inbox(p) {
  try {
    const k = String((p && p.k) || '').trim();
    if (!/^[A-Za-z0-9]{8,64}$/.test(k)) throw new Error('주소가 올바르지 않아요. 받은 QR을 다시 찍어 주세요.');
    const rowsOf = function (name) {
      const sh = sheet_(name);
      return sh.getLastRow() < 2 ? [] : sh.getDataRange().getValues().slice(1);
    };
    let name = '';
    rowsOf(SH.M).forEach(function (r) {
      if (!name && String(r[1] == null ? '' : r[1]).trim() === k) name = String(r[0]).trim();
    });
    if (!name) throw new Error('주소가 올바르지 않아요. 받은 QR을 다시 찍어 주세요.');
    let open = false;
    rowsOf(SH.C).forEach(function (r) {
      if (String(r[0]).trim() === KEY.INBOX) open = String(r[1] == null ? '' : r[1]).trim() === '공개';
    });
    if (!open) return { ok: true, name: name, open: false, letters: [] };
    const letters = [];
    rowsOf(SH.T).forEach(function (r) {
      if (String(r[1]).trim() === name && r[2] !== '') letters.push(String(r[2]));
    });
    return { ok: true, name: name, open: true, letters: letters };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
}

/* ---------- 내부 함수 ---------- */

function load_(fresh) {
  const cache = CacheService.getScriptCache();
  if (!fresh) {
    const hit = cache.get('cfg');
    if (hit) return JSON.parse(hit);
  }
  const vals = function (name) {
    const sh = sheet_(name);
    return sh.getLastRow() < 2 ? [] : sh.getDataRange().getValues().slice(1);
  };
  const set = {};
  vals(SH.C).forEach(function (r) { const k = String(r[0]).trim(); if (k) set[k] = r[1]; });
  const num = function (k, d) { const n = Number(set[k]); return n > 0 ? Math.floor(n) : d; };
  const cfg = {
    title: String(set[KEY.TITLE] || '서지실 송년회').trim(),
    year: String(set[KEY.YEAR] == null ? '' : set[KEY.YEAR]).trim(),
    maxPrice: num(KEY.PRICE, 25000),
    msgMax: Math.min(num(KEY.MAX, 300), 2000),
    open: String(set[KEY.OPEN] == null ? '열림' : set[KEY.OPEN]).trim() !== '마감',
    round: String(set[KEY.ROUND] == null ? '1' : set[KEY.ROUND]).trim() || '1',
    participants: [], steps: [], rules: [], total: 0
  };
  vals(SH.M).forEach(function (r) {
    const n = String(r[0]).trim();
    if (n && cfg.participants.indexOf(n) < 0) cfg.participants.push(n);
  });
  const price = cfg.maxPrice.toLocaleString('ko-KR');
  vals(SH.G).forEach(function (r) {
    const kind = String(r[0]).trim(), text = String(r[1] == null ? '' : r[1]).trim().replace(/\{상한\}/g, price);
    if (!text) return;
    if (kind === '순서') cfg.steps.push(text);
    else if (kind === '규칙') cfg.rules.push(text);
  });
  cfg.total = vals(SH.T).filter(function (r) { return r[1] !== '' && r[2] !== ''; }).length;
  cache.put('cfg', JSON.stringify(cfg), 20);
  return cfg;
}

function sheet_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('"' + name + '" 시트가 없습니다. Sheet 메뉴에서 "1. 시트 준비"를 먼저 실행해 주세요.');
  return sh;
}
