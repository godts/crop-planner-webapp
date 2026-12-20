// 하우스 작부달력 — 밭 준비 기간(전 작물 정리·토양 살균·가스 빼기·지온 잡기) 실화면 점검·스크린샷
// 로컬 서버 + 헤드리스 브라우저(모바일 360px). 결과 스크린샷은 downloads/crop-planner-prep-2026-12-20/
import { chromium } from '/workspace/.tools/verify/node_modules/playwright/index.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = '/workspace/projects/crop-planner-webapp';
const OUT = '/workspace/downloads/crop-planner-prep-2026-12-20';
fs.mkdirSync(OUT, { recursive: true });
const PORT = 8140;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(PORT, r));
const URL = `http://127.0.0.1:${PORT}/`;

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' :: ' + detail : ''}`); };

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errs = [];
const ctx = await browser.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const m = await ctx.newPage();
m.on('pageerror', e => errs.push('pageerror: ' + e.message));
m.on('console', msg => { if (msg.type() === 'error') errs.push('console: ' + msg.text()); });
await m.goto(URL, { waitUntil: 'networkidle' });

const mdOf = iso => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// 첫 화면 바로가기 칩은 오늘 바로 심는 기준(밭 준비 0일)
{
  const nowChips = await m.locator('#quickNow button').allInnerTexts();
  check('첫 화면 바로가기 칩(지금 심기 좋은 작물) 표시', nowChips.length >= 1 || (await m.locator('#quickNow').innerText()).includes('후보가 없습니다'), nowChips.join(', ') || (await m.locator('#quickNow').innerText()));
  const exp = await m.evaluate(() => {
    const t = new Date(); const d = new Date(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()));
    return window.CropCalc.shortcutNowCrops(window.APP_DATA.crops, window.APP_DATA.market, { heating: 'unheated', region: 'central', today: d, limit: 5 }).map(x => x.cropName);
  });
  assert(JSON.stringify(nowChips) === JSON.stringify(exp), 'shortcut chips == engine (prep 0)', `${nowChips.join(',')} vs ${exp.join(',')}`);
  if (nowChips.length) {
    const ttl = await m.locator('#quickNow button').first().getAttribute('title');
    check('바로가기 칩 툴팁이 마감 여유로 표기', ttl.includes('마감 여유'), ttl);
  }
}
function assert(ok, name, detail = '') { check(name, ok, detail); }

// ---------- 날짜로 찾기: 기본 밭 준비 14일 ----------
await m.locator('#tabs button[data-tab="date"]').click();
check('날짜로 찾기 기본 날짜 = 내일', /^\d{4}-\d{2}-\d{2}$/.test(await m.locator('#dateInput').inputValue()), await m.locator('#dateInput').inputValue());
check('밭 준비 기간 기본 14일(빠른 버튼 0·7·14·21 + 숫자 입력 0~30)',
  (await m.locator('#prepInput').inputValue()) === '14' &&
  (await m.locator('#prepBox button[data-prep="14"]').getAttribute('class')).includes('on') &&
  (await m.locator('#prepBox button[data-prep]').count()) === 4 &&
  (await m.locator('#prepInput').getAttribute('min')) === '0' && (await m.locator('#prepInput').getAttribute('max')) === '30',
  await m.locator('#prepInput').inputValue());

await m.locator('#dateInput').fill('2026-12-20');
await m.locator('#dateInput').dispatchEvent('change');

{
  const prepTx = (await m.locator('#prepResult').innerText()).trim();
  check('실제 파종 예정일 표시: 12월 20일 하우스 비움 + 밭 준비 14일 → 1월 3일 파종 기준',
    prepTx === '12월 20일 하우스 비움 + 밭 준비 14일 → 1월 3일 파종 기준', prepTx);
  const hint = await m.locator('#dateCondHint').innerText();
  check('조건 안내에 하우스 비는 날·밭 준비·파종일 반영', hint.includes('12월 20일') && hint.includes('밭 준비 14일') && hint.includes('1월 3일'), hint);
  const nowLine = await m.locator('#datePrepNow').innerText();
  check('목록 위 파종일 기준 줄', nowLine.includes('1월 3일') && nowLine.includes('밭 준비 14일'), nowLine);
}

// 엔진 결과와 화면 비교(준비 14일 → 실제 파종일 2027-01-03 기준)
{
  const exp = await m.evaluate(() => window.CropCalc.recommendByDate('2026-12-20', window.APP_DATA.crops, window.APP_DATA.market, { heating: 'unheated', region: 'central', prepDays: 14 })
    .map(r => ({ name: r.cropName, sow: window.CropCalc.ymd(r.sow), hs: window.CropCalc.ymd(r.harvestStart), dl: window.CropCalc.ymd(r.deadline), margin: r.marginDays })));
  const total = parseInt(await m.locator('#candCount').innerText(), 10);
  check('후보 수가 엔진(준비 14일)과 같다', total === exp.length, `${total} vs ${exp.length}`);
  const n = await m.locator('#candList .cand').count();
  check('기본 상위 5개만 표시', n === Math.min(5, exp.length), String(n));
  let allSow = true; let allMarginLabel = true; let namesOk = true;
  for (let i = 0; i < n; i += 1) {
    const card = m.locator('#candList .cand').nth(i);
    const nm = (await card.locator('.c-name').innerText()).replace(/\s+/g, ' ').trim();
    if (!nm.startsWith(exp[i].name)) namesOk = false;
    const harv = await card.locator('.c-harv').innerText();
    if (!harv.startsWith(`파종 ${mdOf(exp[i].sow)} · `)) allSow = false;
    const ml = (await card.locator('.c-margin small').innerText()).trim();
    if (ml !== '마감 여유') allMarginLabel = false;
  }
  check('후보 카드 순서·이름이 엔진과 같다', namesOk, exp.slice(0, n).map(x => x.name).join(', '));
  check('후보 카드 예상 수확 줄이 실제 파종일(1/3) 기준', allSow && (await m.locator('#candList .cand').first().locator('.c-harv').innerText()).includes('파종 1/3'), await m.locator('#candList .cand').first().locator('.c-harv').innerText());
  check('후보 카드 오른쪽 라벨이 마감 여유', allMarginLabel && (await m.locator('#candList .cand').first().locator('.c-margin').innerText()).replace(/\s+/g, ' ').includes('마감 여유'), (await m.locator('#candList .cand').first().locator('.c-margin').innerText()).replace(/\s+/g, ' '));
  check('마감 여유 일수 = 엔진 marginDays', (await m.locator('#candList .cand').first().locator('.c-margin').innerText()).replace(/\s+/g, ' ').startsWith(`D+${exp[0].margin}`), `D+${exp[0].margin}`);
  await m.locator('#panel-date').scrollIntoViewIfNeeded();
  await m.evaluate(() => window.scrollTo(0, 0));
  await m.screenshot({ path: path.join(OUT, 'plan-prep14-date-mobile360.png'), fullPage: true });
  await m.locator('#candList .cand').first().screenshot({ path: path.join(OUT, 'plan-prep14-date-card-mobile360.png') });
}

// ---------- 0일로 바꾸면 바로 파종 기준(기존 동작) ----------
await m.locator('#prepBox button[data-prep="0"]').click();
{
  const prepTx = (await m.locator('#prepResult').innerText()).trim();
  check('0일 선택 → 밭 준비 없이 같은 날 바로 파종 기준', prepTx.includes('밭 준비 없이(0일)') && prepTx.includes('12월 20일'), prepTx);
  const first = (await m.locator('#candList .cand').first().locator('.c-name').innerText()).replace(/\s+/g, ' ').trim();
  const harv = await m.locator('#candList .cand').first().locator('.c-harv').innerText();
  const exp0 = await m.evaluate(() => window.CropCalc.recommendByDate('2026-12-20', window.APP_DATA.crops, window.APP_DATA.market, { heating: 'unheated', region: 'central', prepDays: 0 }).map(r => r.cropName));
  check('0일 후보는 12월 20일 파종 기준 — 첫 후보 고수', first.includes('고수') && first.startsWith(exp0[0]) && harv.startsWith('예상 수확') && !harv.includes('파종 '), `${first} / ${harv}`);
  const total0 = parseInt(await m.locator('#candCount').innerText(), 10);
  check('0일 후보 수', total0 === exp0.length, `${total0} vs ${exp0.length}`);
}

// ---------- 7일 · 숫자 입력(0~30 제한) ----------
await m.locator('#prepBox button[data-prep="7"]').click();
{
  const prepTx = (await m.locator('#prepResult').innerText()).trim();
  check('7일 선택 → 12월 27일 파종 기준', prepTx.includes('밭 준비 7일') && prepTx.includes('12월 27일'), prepTx);
}
await m.locator('#prepInput').fill('30');
await m.locator('#prepInput').dispatchEvent('change');
{
  const prepTx = (await m.locator('#prepResult').innerText()).trim();
  check('숫자 입력 30일 → 1월 19일 파종 기준, 빠른 버튼 선택 해제', prepTx.includes('밭 준비 30일') && prepTx.includes('1월 19일') && !(await m.locator('#prepBox button[data-prep]').first().getAttribute('class')).includes('on'), prepTx);
}
await m.locator('#prepInput').fill('45');
await m.locator('#prepInput').dispatchEvent('change');
{
  const v = await m.locator('#prepInput').inputValue();
  const prepTx = (await m.locator('#prepResult').innerText()).trim();
  check('45일 입력은 30일로 제한', v === '30' && prepTx.includes('1월 19일'), `input=${v} · ${prepTx}`);
}
await m.locator('#prepBox button[data-prep="14"]').click();

// ---------- 1년 타임라인: 밭 준비 14일 반영 ----------
await m.locator('#tabs button[data-tab="timeline"]').click();
{
  check('타임라인에도 밭 준비 기간 컨트롤(기본 14일)', (await m.locator('#prepTlInput').inputValue()) === '14' && (await m.locator('#prepTlBox button[data-prep="14"]').getAttribute('class')).includes('on'));
  // 타임라인을 처음 열면 현재 작물(주키니호박) 계획이 담겨 있다
  const firstItem = (await m.locator('#tlList .tl-item:not(.prep):not(.fallow)').first().innerText()).replace(/\n/g, ' ');
  check('타임라인 첫 작물(주키니호박) 담김', firstItem.includes('주키니호박') && firstItem.includes('파종 '), firstItem.slice(0, 90));
  const fromTx = await m.locator('#nextFrom').innerText();
  check('이어 심기 기준일 안내: 수확 끝 다음 날 + 밭 준비 14일 → 파종 기준', /주키니호박 수확 끝 다음 날\(\d+\/\d+\) \+ 밭 준비 14일 → \d+\/\d+ 파종 기준/.test(fromTx), fromTx);

  const firstSmall = await m.locator('#tlList .tl-item:not(.prep):not(.fallow)').first().locator('.tx > small').innerText();
  const he = firstSmall.match(/수확 \S+ ~ (\d{4}-\d{2}-\d{2})/)[1];
  const expSow = addDays(he, 1 + 14);
  const nextN = await m.locator('#nextList .cand').count();
  check('이어 심기 후보 표시', nextN >= 1, String(nextN));
  const firstNextHarv = await m.locator('#nextList .cand').first().locator('.c-harv').innerText();
  check('이어 심기 후보는 마지막 수확 종료 다음 날 + 14일 파종 기준', firstNextHarv.startsWith(`파종 ${mdOf(expSow)} · `), `${firstNextHarv} (수확 끝 ${he} + 1 + 14 = ${expSow})`);
  const expNext = await m.evaluate((heIso) => window.CropCalc.chainNext([{ cropId: 'zucchini', harvestEnd: heIso }], window.APP_DATA.crops, window.APP_DATA.market, { heating: 'unheated', region: 'central', prepDays: 14, excludeIds: ['zucchini'] }).map(r => ({ name: r.cropName, sow: window.CropCalc.ymd(r.sow) })), he);
  const nm0 = (await m.locator('#nextList .cand').first().locator('.c-name').innerText()).replace(/\s+/g, ' ').trim();
  check('이어 심기 첫 후보가 엔진 chainNext(준비 14일)와 같다', nm0.startsWith(expNext[0].name) && expNext[0].sow === expSow, `${nm0} / ${expNext[0].name} ${expNext[0].sow}`);

  // 이어 심기 첫 후보를 타임라인에 추가
  await m.locator('#nextList .cand').first().click();
  const crops = await m.locator('#tlList .tl-item:not(.prep):not(.fallow)').count();
  const prepItem = m.locator('#tlList .tl-item.prep');
  const prepCnt = await prepItem.count();
  const prepTx = prepCnt ? (await prepItem.first().innerText()).replace(/\n/g, ' ') : '';
  check('작물 2작기 + 사이에 밭 준비 14일 일정 줄', crops === 2 && prepCnt === 1 && prepTx.includes('밭 준비 14일') && prepTx.includes('전 작물 정리 · 토양 살균 · 가스 빼기 · 지온 잡기'), prepTx.slice(0, 100));
  const item2Small = await m.locator('#tlList .tl-item:not(.prep):not(.fallow)').nth(1).locator('.tx > small').innerText();
  const sow2 = item2Small.match(/파종 (\d{4}-\d{2}-\d{2})/)[1];
  const gapDays = Math.round((new Date(sow2 + 'T00:00:00Z') - new Date(he + 'T00:00:00Z')) / 86400000) - 1;
  check('두 작물 사이 공백이 정확히 14일', gapDays === 14, `${he} → ${sow2} · 공백 ${gapDays}일`);
  const svgBand = await m.locator('#tlChart svg.tl rect[stroke-dasharray]').count();
  check('간트 차트에 밭 준비 구간 점선 칸 표시', svgBand >= 1, String(svgBand));
  await m.evaluate(() => window.scrollTo(0, 0));
  await m.screenshot({ path: path.join(OUT, 'plan-prep14-timeline-mobile360.png'), fullPage: true });
  await m.locator('#panel-timeline .card').first().screenshot({ path: path.join(OUT, 'plan-prep14-timeline-card-mobile360.png'), style: 'header.top{position:static !important}' });
  await m.locator('#tlChart').screenshot({ path: path.join(OUT, 'plan-prep14-timeline-chart-mobile360.png') });

  // 타임라인에서 준비 0일로 바꾸면 다음 후보 기준일이 바로 다음 날로
  await m.locator('#prepTlBox button[data-prep="0"]').click();
  const fromTx0 = await m.locator('#nextFrom').innerText();
  const prepTx0 = (await m.locator('#tlList .tl-item.prep').first().innerText()).replace(/\n/g, ' ');
  const next0Harv = await m.locator('#nextList .cand').first().locator('.c-harv').innerText();
  check('타임라인 밭 준비 0일 → 이어 심기 기준일이 수확 끝 다음 날로 돌아옴', fromTx0.includes('수확 끝 다음 날') && !fromTx0.includes('밭 준비') && !next0Harv.startsWith('파종 '), `${fromTx0} / ${next0Harv}`);
  check('기존 두 작물 사이 14일 공백은 “작물 없는 기간 14일”로 표시', prepTx0.includes('작물 없는 기간 14일'), prepTx0.slice(0, 80));

  await m.locator('#prepTlBox button[data-prep="14"]').click();
  const fromTx1 = await m.locator('#nextFrom').innerText();
  const prepTx1 = (await m.locator('#tlList .tl-item.prep').first().innerText()).replace(/\n/g, ' ');
  check('14일로 되돌리면 밭 준비 14일 표시 복귀', fromTx1.includes('밭 준비 14일') && prepTx1.includes('밭 준비 14일'), `${fromTx1} / ${prepTx1.slice(0, 40)}`);

  // 타임라인을 비우고 ‘선택한 날부터 시작’ — 선택한 날(12/20) + 밭 준비 14일 = 1/3 파종
  await m.locator('#btnTlReset').click();
  const emptyTx = await m.locator('#tlChart').innerText();
  check('타임라인 비우기 → 빈 안내', emptyTx.includes('타임라인이 비어 있습니다'), emptyTx.slice(0, 40));
  await m.locator('#btnTlFromDate').click();
  const item0 = (await m.locator('#tlList .tl-item:not(.prep):not(.fallow)').first().innerText()).replace(/\n/g, ' ');
  check('선택한 날부터 시작: 12월 20일 + 밭 준비 14일 → 2027-01-03 파종', item0.includes('파종 2027-01-03'), item0.slice(0, 90));
}

// 320px 가로 넘침
await m.setViewportSize({ width: 320, height: 720 });
const over320 = await m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
check('320px 가로 넘침 없음', over320 <= 1, 'overflow ' + over320);
await m.setViewportSize({ width: 360, height: 760 });
const over360 = await m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
check('360px 가로 넘침 없음', over360 <= 1, 'overflow ' + over360);

check('JS 오류 없음', errs.length === 0, errs.slice(0, 3).join(' | '));

fs.writeFileSync(path.join(OUT, '_verify-prep.json'), JSON.stringify({ at: new Date().toISOString(), results, errs }, null, 1));
console.log('---');
console.log('passed', results.filter(r => r.ok).length, '/', results.length, 'errs', errs.length);
await browser.close();
server.close();
process.exit(results.every(r => r.ok) ? 0 : 1);
