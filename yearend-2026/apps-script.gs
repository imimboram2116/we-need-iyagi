// <이야기가 필요해> 2026 연말결산 미리 답하기 — 저장 서버 (Google Apps Script)
// 구글 시트 > 확장 프로그램 > Apps Script 에 이 코드를 붙여넣고
// 배포 > 새 배포 > 웹 앱 (실행: 나, 액세스: 모든 사용자) 로 배포한다.

const SHEET = '응답';
// 간단 버전(yearend-2026-lite)은 '응답-간단' 탭에 따로 저장한다. 같은 이름이어도 원래 답을 덮어쓰지 않게
const SHEETS = ['응답', '응답-간단'];
// 간단 버전을 최종 제출하면 슬랙 #보람-비서로 알린다 (2026-12-10 람보님 요청)
// 봇 토큰은 Apps Script > 프로젝트 설정 > 스크립트 속성에 SLACK_TOKEN 으로 넣는다 (#보람-비서 비서 봇 boramhelper 의 xoxb 토큰)
const SLACK_CHANNEL = 'C0CP99907GE';
const SLACK_SHEETS = ['응답-간단'];
const FIXED = ['이름', '상태', '마지막 저장', '최종 제출', '비밀번호(암호화)', '원본 데이터'];

function doGet() {
  return json_({ ok: true });
}

function doPost(e) {
  const req = JSON.parse(e.postData.contents);
  if (req.action === 'search') {
    try { return json_(search_(req.kind, String(req.q || '').trim())); }
    catch (err) { return json_({ ok: false, error: String(err.message || err) }); }
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    return json_(handle_(req));
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

// 자동완성 검색. 영화와 OTT는 TMDB, 노래는 디저.
// TMDB 키는 Apps Script > 프로젝트 설정 > 스크립트 속성에 TMDB_KEY 로 넣는다.
function search_(kind, q) {
  if (!q) return { ok: true, items: [] };
  const cache = CacheService.getScriptCache();
  const ck = kind + ':' + q;
  const hit = cache.get(ck);
  if (hit && hit !== '[]') return { ok: true, items: JSON.parse(hit) };  // 빈 결과는 다시 찾아본다

  let items = [];
  if (kind === 'song') {
    const r = JSON.parse(UrlFetchApp.fetch('https://api.deezer.com/search?limit=15&q=' + encodeURIComponent(q)).getContentText());
    items = (r.data || []).map(function (x) {
      return { title: x.title, sub: x.artist.name, value: x.title + ' (' + x.artist.name + ')' };
    });
  } else if (kind === 'book') {
    // 카카오 책 검색. 스크립트 속성에 KAKAO_KEY (REST API 키) 를 넣는다.
    const key = PropertiesService.getScriptProperties().getProperty('KAKAO_KEY');
    if (!key) return { ok: true, items: [] };
    const r = JSON.parse(UrlFetchApp.fetch('https://dapi.kakao.com/v3/search/book?size=10&query=' + encodeURIComponent(q), {
      headers: { Authorization: 'KakaoAK ' + key },
    }).getContentText());
    items = (r.documents || []).map(function (x) {
      const a = (x.authors || []).join(', ');
      return { title: x.title, sub: [a, (x.datetime || '').slice(0, 4)].filter(String).join(' '), value: x.title + (a ? ' (' + a + ')' : ''), img: x.thumbnail || '' };
    });
  } else if (kind === 'place') {
    // 카카오 지도 장소 검색 (같은 KAKAO_KEY). 음식점 칸에서 쓴다
    const key = PropertiesService.getScriptProperties().getProperty('KAKAO_KEY');
    if (!key) return { ok: true, items: [] };
    const r = JSON.parse(UrlFetchApp.fetch('https://dapi.kakao.com/v2/local/search/keyword.json?size=10&query=' + encodeURIComponent(q), {
      headers: { Authorization: 'KakaoAK ' + key },
    }).getContentText());
    items = (r.documents || []).map(function (x) {
      const area = (x.road_address_name || x.address_name || '').split(' ').slice(0, 2).join(' ');
      const cat = (x.category_name || '').split(' > ').pop();
      return { title: x.place_name, sub: [cat, area].filter(String).join(' · '), value: x.place_name + (area ? ' (' + area + ')' : '') };
    });
  } else if (kind === 'show') {
    // 공연예술통합전산망(KOPIS) 공연 검색. 스크립트 속성 KOPIS_KEY. 2026년에 하는 공연에서 찾는다
    const key = PropertiesService.getScriptProperties().getProperty('KOPIS_KEY');
    if (!key) return { ok: true, items: [] };
    const xml = UrlFetchApp.fetch('http://www.kopis.or.kr/openApi/restful/pblprfr?service=' + encodeURIComponent(key) +
      '&stdate=20260101&eddate=20261231&cpage=1&rows=20&shprfnm=' + encodeURIComponent(q), { muteHttpExceptions: true }).getContentText();
    const root = XmlService.parse(xml).getRootElement();
    items = root.getChildren('db').map(function (d) {
      const t = d.getChildText('prfnm') || '';
      const genre = d.getChildText('genrenm') || '';
      const place = d.getChildText('fcltynm') || '';
      return { title: t, sub: [genre, place].filter(String).join(' · '), value: t, img: d.getChildText('poster') || '', genre: genre };
    });
  } else if (kind === 'movie' || kind === 'ott') {
    const key = PropertiesService.getScriptProperties().getProperty('TMDB_KEY');
    if (!key) return { ok: true, items: [] };
    const path = kind === 'movie' ? 'search/movie' : 'search/multi';
    const r = JSON.parse(UrlFetchApp.fetch('https://api.themoviedb.org/3/' + path +
      '?language=ko-KR&include_adult=false&api_key=' + encodeURIComponent(key) + '&query=' + encodeURIComponent(q)).getContentText());
    items = (r.results || [])
      .filter(function (x) { return kind === 'movie' || x.media_type === 'movie' || x.media_type === 'tv'; })
      .map(function (x) {
        const t = x.title || x.name;
        const y = (x.release_date || x.first_air_date || '').slice(0, 4);
        const type = kind === 'ott' ? (x.media_type === 'tv' ? '시리즈' : '영화') : '';
        return { title: t, sub: [y, type].filter(String).join(' '), value: t };
      });
  }
  const seen = {};
  items = items.filter(function (x) { const k = x.title + '|' + x.sub; if (seen[k]) return false; seen[k] = 1; return true; }).slice(0, 8);
  if (items.length) cache.put(ck, JSON.stringify(items), 21600);
  return { ok: true, items: items };
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// 시트에 붙은 스크립트면 그 시트를, 따로 만든 스크립트면 답변 시트를 하나 만들어 쓴다
function ss_() {
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  const ss = SpreadsheetApp.create('이야기가 필요해 2026 연말결산 답변');
  props.setProperty('SHEET_ID', ss.getId());
  return ss;
}

function sheet_(name) {
  const ss = ss_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(FIXED);
    sh.setFrozenRows(1);
  }
  return sh;
}

// 시트에 =, +, -, @ 로 시작하는 글이 수식으로 읽히지 않게
function cell_(v) {
  const s = v == null ? '' : String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function handle_(req) {
  const name = String(req.name || '').trim();
  if (!name) throw new Error('이름을 적어 주세요.');
  if (!/^[0-9a-f]{64}$/.test(String(req.pw))) throw new Error('비밀번호를 다시 적어 주세요.');

  const tab = SHEETS.indexOf(req.sheet) >= 0 ? req.sheet : SHEET;
  const sh = sheet_(tab);
  const values = sh.getDataRange().getValues();
  const header = values[0];
  let row = -1;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]).trim() === name) { row = i; break; }
  }
  if (row >= 0 && values[row][4] !== req.pw) throw new Error('이 이름으로 저장된 비밀번호와 달라요.');

  if (req.action === 'load') {
    if (row < 0) return { ok: true, isNew: true };
    return {
      ok: true,
      data: JSON.parse(values[row][5] || '{}'),
      status: values[row][1],
      updatedAt: values[row][2],
      submittedAt: values[row][3],
    };
  }
  if (req.action !== 'save' && req.action !== 'submit') throw new Error('알 수 없는 요청이에요.');

  const data = req.data || {};
  const labels = req.labels || {};
  const keys = Object.keys(labels);
  const hdr = header.slice();
  keys.forEach(function (k) { if (hdr.indexOf(labels[k]) < 0) hdr.push(labels[k]); });
  if (hdr.length > header.length) sh.getRange(1, 1, 1, hdr.length).setValues([hdr]);

  const now = new Date();
  const prev = row >= 0 ? values[row] : null;
  const wasSubmitted = prev && (prev[1] === '제출' || prev[1] === '제출 후 수정 중');
  const status = req.action === 'submit' ? '제출' : (wasSubmitted ? '제출 후 수정 중' : '작성 중');
  const submittedAt = req.action === 'submit' ? now : (prev ? prev[3] : '');

  const out = new Array(hdr.length).fill('');
  if (prev) prev.forEach(function (v, i) { out[i] = v; });
  out[0] = cell_(name);
  out[1] = status;
  out[2] = now;
  out[3] = submittedAt;
  out[4] = req.pw;
  out[5] = JSON.stringify(data);
  keys.forEach(function (k) { out[hdr.indexOf(labels[k])] = cell_(data[k]); });

  if (row < 0) sh.appendRow(out);
  else sh.getRange(row + 1, 1, 1, hdr.length).setValues([out]);
  if (req.action === 'submit' && SLACK_SHEETS.indexOf(tab) >= 0) slack_(name, !!wasSubmitted, keys, labels, data);
  return { ok: true, status: status, updatedAt: now, submittedAt: submittedAt };
}

// 제출 알림: 슬랙 실패는 제출을 막지 않는다 (답은 이미 시트에 저장됨)
function slack_(name, again, keys, labels, data) {
  const token = PropertiesService.getScriptProperties().getProperty('SLACK_TOKEN');
  if (!token) return;
  const lines = [];
  keys.forEach(function (k) {
    const v = String(data[k] == null ? '' : data[k]).trim();
    if (!v && /_why$/.test(k)) return;  // 안 쓴 이유 칸은 빼고 보낸다
    lines.push('*' + labels[k] + '*\n' + (v || '(비어 있음)'));
  });
  const text = '[연말결산 간단 버전] ' + name + '님이 ' + (again ? '답을 고쳐 다시 제출했어요' : '제출했어요') + '\n\n' + lines.join('\n\n');
  try {
    UrlFetchApp.fetch('https://slack.com/api/chat.postMessage', {
      method: 'post',
      contentType: 'application/json; charset=utf-8',
      headers: { Authorization: 'Bearer ' + token },
      payload: JSON.stringify({ channel: SLACK_CHANNEL, text: text }),
      muteHttpExceptions: true,
    });
  } catch (err) {}
}
