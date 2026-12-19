// 하우스 작부달력 — 로컬 서버 + 헤드리스 브라우저 실화면 점검·스크린샷
import { chromium } from '/workspace/.tools/verify/node_modules/playwright/index.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = '/workspace/projects/crop-planner-webapp';
const OUT = '/workspace/downloads/crop-planner-live-2026-12-19';
fs.mkdirSync(OUT, { recursive: true });
const PORT = 8139;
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
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' :: ' + detail : ''}`); };

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errs = [];

// ---------- 모바일 360 ----------
const mctx = await browser.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const m = await mctx.newPage();
m.on('pageerror', e => errs.push('m pageerror: ' + e.message));
m.on('console', msg => { if (msg.type() === 'error') errs.push('m console: ' + msg.text()); });
await m.goto(URL, { waitUntil: 'networkidle' });

check('title 하우스 작부달력', (await m.title()).includes('하우스 작부달력'), await m.title());
check('헤더에 plan.jacobtalktoyou.com', (await m.locator('.brand small').innerText()) === 'plan.jacobtalktoyou.com');
check('상단 조건 칩 2줄(하우스·권역)', await m.locator('#segHeat button').count() === 2 && await m.locator('#segRegion button').count() === 3);
check('탭 3개', await m.locator('#tabs button').count() === 3);
{
  const nChips = await m.locator('#cropChips button').count();
  check('작물 칩 90종 이상', nChips >= 90, String(nChips));
  check('분류 칩 8개(전체 포함)', await m.locator('#grpChips button').count() === 8);
  const chipText = await m.locator('#chipCount').innerText();
  check('전체 종수 안내', /전체 \d+종/.test(chipText), chipText);
}
check('기본 선택 주키니호박 결과 카드', (await m.locator('.res-card .res-name').innerText()).includes('주키니호박'));
check('마감선 박스 표시', (await m.locator('.deadline-box .big').innerText()).match(/\d+월 \d+일/) !== null, await m.locator('.deadline-box .big').innerText());
check('4단계 역산 스텝', await m.locator('.steps .step').count() === 4);
check('차트 SVG(월별)', await m.locator('#chartCard svg.chart rect').count() > 5, String(await m.locator('#chartCard svg.chart rect').count()));
// 2026-12-19 추가: 작물로 찾기 상단 '앞으로의 방향 + 추천 근거'
{
  const dirTx = await m.locator('.dir-box').innerText();
  check('주키니 앞으로의 방향 블록(지금 심기 좋음·파종 마감일)', dirTx.includes('앞으로의 방향') && dirTx.includes('지금 심기 좋음') && /\d+월 \d+일까지/.test(dirTx) && dirTx.includes('수확·판매를 마칠 수 있습니다'), dirTx.replace(/\n/g, ' ').slice(0, 80));
  const reasonTx = await m.locator('.reason-box').innerText();
  const nReason = await m.locator('.reason-box .reason-list li').count();
  check('추천 근거 블록(재배시기·시세·마감선·작형 비교)', nReason >= 3 && reasonTx.includes('농사로 표준영농작업력') && reasonTx.includes('평균 경락가가 가장 높은 구간') && reasonTx.includes('75%') && reasonTx.includes('원/kg'), `li=${nReason}`);
  check('방향·근거가 마감선·4단계 스텝보다 위에 있다', await m.evaluate(() => {
    const d = document.querySelector('.dir-box'), r = document.querySelector('.reason-box'), dl = document.querySelector('.deadline-box');
    return !!(d && r && dl && (d.compareDocumentPosition(dl) & Node.DOCUMENT_POSITION_FOLLOWING) && (r.compareDocumentPosition(dl) & Node.DOCUMENT_POSITION_FOLLOWING));
  }));
  await m.locator('.dir-box').screenshot({ path: path.join(OUT, 'mobile-360-dir-zucchini.png') });
  await m.locator('.reason-box').screenshot({ path: path.join(OUT, 'mobile-360-reason-zucchini.png') });
}
await m.screenshot({ path: path.join(OUT, 'mobile-360-crop.png'), fullPage: true });
await m.locator('#chartCard').screenshot({ path: path.join(OUT, 'mobile-360-chart-month.png') });

// 순별 토글
await m.locator('#segGran button[data-g="period"]').click();
check('차트 순별 토글 후 라벨', (await m.locator('#chartCard .chart-note').innerText()).includes('순별'));
await m.locator('#chartCard').screenshot({ path: path.join(OUT, 'mobile-360-chart-period.png') });
await m.locator('#segGran button[data-g="month"]').click();
// 최근 연도 토글
await m.locator('#segWhich button[data-w="cur"]').click();
check('차트 최근 연도(2025년) 토글', (await m.locator('#chartCard .chart-note').innerText()).includes('2025년'), (await m.locator('#chartCard .chart-note').innerText()).slice(0, 30));
await m.locator('#segWhich button[data-w="normal"]').click();

// 가온 토글
await m.locator('#segHeat button[data-v="heated"]').click();
check('가온 전환 시 결과 갱신', (await m.locator('.res-card .badge.form').innerText()).length > 0, await m.locator('.res-card .badge.form').innerText());
await m.screenshot({ path: path.join(OUT, 'mobile-360-crop-heated.png'), fullPage: true });
await m.locator('#segHeat button[data-v="unheated"]').click();

// 다른 작물(냉이) 선택 + 검색 — 2026-12-19 정산 통계 연결 뒤 차트·정산 자료 표기가 나와야 함
await m.locator('#cropSearch').fill('냉이');
check('검색 "냉이" 결과 1개', await m.locator('#cropChips button').count() === 1);
await m.locator('#cropChips button').first().click();
check('냉이 결과 카드', (await m.locator('.res-card .res-name').innerText()) === '냉이');
check('냉이 차트·정산 자료 표기', (await m.locator('#chartCard svg.chart').count()) === 1 && (await m.locator('#chartCard').innerText()).includes('정산 가격'));
{
  const dirTx = await m.locator('.dir-box').innerText();
  check('냉이 방향: 지금은 늦음 → 다음 시기(2027년 8월 28일경) 안내', dirTx.includes('지금은 늦음') && dirTx.includes('촉성재배') && dirTx.includes('2027년 8월 28일'), dirTx.replace(/\n/g, ' ').slice(0, 90));
  await m.locator('.dir-box').screenshot({ path: path.join(OUT, 'mobile-360-dir-naengi.png') });
}
// 시장 통계가 없는 작물(밀)은 공식 성출하기 기준을 밝힌다
await m.locator('#cropSearch').fill('밀');
await m.locator('#cropChips button').filter({ hasText: /^밀$/ }).first().click();
check('밀 결과 카드', (await m.locator('.res-card .res-name').innerText()) === '밀');
check('통계 없는 작물 근거: 공식 성출하기 기준 명시', (await m.locator('.reason-box').innerText()).includes('도매시장 경락가 통계가 없는 작물') && (await m.locator('.reason-box').innerText()).includes('성출하기'), (await m.locator('.reason-box').innerText()).replace(/\n/g, ' ').slice(0, 90));
// 시장 통계가 없는 작물(녹두)은 예전처럼 안내만
await m.locator('#cropSearch').fill('녹두');
check('검색 "녹두" 결과 1개', await m.locator('#cropChips button').count() === 1);
await m.locator('#cropChips button').first().click();
check('녹두 결과 카드', (await m.locator('.res-card .res-name').innerText()) === '녹두');
check('시장 통계 없는 작물 안내', (await m.locator('#chartCard').innerText()).includes('공개 도매시장 통계가 확보되지 않아'));
await m.locator('#cropSearch').fill('');
await m.locator('#cropChips button[data-crop="zucchini"]').click();

// 고들빼기·고수 검색 + 역산
await m.locator('#cropSearch').fill('고들빼기');
check('검색 "고들빼기" 결과 1개', await m.locator('#cropChips button').count() === 1, String(await m.locator('#cropChips button').count()));
await m.locator('#cropChips button').first().click();
check('고들빼기 결과 카드', (await m.locator('.res-card .res-name').innerText()) === '고들빼기');
check('고들빼기 마감선·4단계 역산', await m.locator('.steps .step').count() === 4 && /\d+월 \d+일/.test(await m.locator('.deadline-box .big').innerText()), await m.locator('.deadline-box .big').innerText());
check('고들빼기 정산 차트·마감선 근거', (await m.locator('#chartCard svg.chart').count()) === 1 && (await m.locator('#chartCard').innerText()).includes('정산 가격') && (await m.locator('.deadline-box').innerText()).includes('순별 평균가격'));
check('고들빼기 방향·근거 블록', (await m.locator('.dir-box').innerText()).includes('앞으로의 방향') && (await m.locator('.reason-box').innerText()).includes('평균 경락가가 가장 높은 구간'));
await m.screenshot({ path: path.join(OUT, 'mobile-360-godeulppagi.png'), fullPage: true });
await m.locator('#cropSearch').fill('고수');
check('검색 "고수" 결과 1개', await m.locator('#cropChips button').count() === 1, String(await m.locator('#cropChips button').count()));
await m.locator('#cropChips button').first().click();
check('고수 결과 카드', (await m.locator('.res-card .res-name').innerText()) === '고수');
check('고수는 농업기술길잡이 출처 표시', (await m.locator('.res-card').innerText()).includes('농업기술길잡이'));
check('고수 정산 차트·마감선 근거', (await m.locator('#chartCard svg.chart').count()) === 1 && (await m.locator('.deadline-box').innerText()).includes('순별 평균가격'));
check('고수 안내문에 단절 문구 없음', !(await m.locator('.res-card').innerText()).includes('아직 연결되지 않아'));
check('고수 방향·근거 블록', (await m.locator('.dir-box').innerText()).includes('앞으로의 방향') && (await m.locator('.reason-box').innerText()).includes('원/kg'));
await m.locator('.dir-box').screenshot({ path: path.join(OUT, 'mobile-360-dir-cilantro.png') });
await m.screenshot({ path: path.join(OUT, 'mobile-360-cilantro.png'), fullPage: true });

// 초성 검색
await m.locator('#cropSearch').fill('ㄱㄷㅃㄱ');
{
  const nCh = await m.locator('#cropChips button').count();
  const firstTx = nCh ? (await m.locator('#cropChips button').first().innerText()).trim() : '';
  check('초성 검색 ㄱㄷㅃㄱ → 고들빼기', nCh === 1 && firstTx === '고들빼기', `${nCh} / ${firstTx}`);
}
await m.locator('#cropSearch').fill('');

// 분류 칩(특용/산채)
await m.locator('#grpChips button[data-grp="특용/산채"]').click();
{
  const cntTx = await m.locator('#chipCount').innerText();
  const nCh = await m.locator('#cropChips button').count();
  check('특용/산채 칩 선택 시 목록·종수 갱신', /\d+종 \/ 전체 \d+종/.test(cntTx) && nCh > 20, `${cntTx} · ${nCh}개`);
}
await m.locator('#grpChips button[data-grp="전체"]').click();

// 직접 계산(목록에 없는 작물)
await m.locator('#customFold summary').click();
await m.locator('#ccName').fill('세발나물(직접)');
await m.locator('#ccGrow').fill('45');
await m.locator('#ccHarv').fill('20');
await m.locator('#ccDl').fill('2027-03-15');
await m.locator('#btnCustomCalc').click();
check('직접 계산 결과 표시', (await m.locator('#customResult').innerText()).includes('수확·판매 종료'), (await m.locator('#customResult').innerText()).slice(0, 60));
await m.screenshot({ path: path.join(OUT, 'mobile-360-custom-calc.png'), fullPage: true });
await m.locator('#cropChips button[data-crop="zucchini"]').click();

// 직접 보정 열기 → 적용
await m.locator('details.fold').nth(1).locator('summary').click();
await m.locator('#cGrow').fill('45');
await m.locator('#cHarv').fill('30');
await m.locator('#btnCustApply').click();
check('직접 보정 적용 문구', (await m.locator('.res-card').innerText()).includes('생육일수 45일(직접 입력'));
await m.locator('#btnCustReset').click();

// 날짜로 찾기
await m.locator('#tabs button[data-tab="date"]').click();
check('날짜 입력 기본값', /^\d{4}-\d{2}-\d{2}$/.test(await m.locator('#dateInput').inputValue()), await m.locator('#dateInput').inputValue());
await m.locator('#dateInput').fill('2026-12-20');
await m.locator('#dateInput').dispatchEvent('change');
const nCand = await m.locator('#candList .cand').count();
check('2026-12-20 후보 목록 표시', nCand >= 3, String(nCand));
{
  const firstTx = await m.locator('#candList .cand').first().innerText();
  const crN = await m.locator('#candList .cand').first().locator('.c-reasons .cr').count();
  check('날짜 후보 카드에 추천 근거 줄(적기·수확기 시세·마감선)', crN === 3 && firstTx.includes('적기') && firstTx.includes('수확기 시세') && firstTx.includes('마감선') && /원\/kg/.test(firstTx) && firstTx.includes('평균'), `cr=${crN}`);
  await m.locator('#candList .cand').first().screenshot({ path: path.join(OUT, 'mobile-360-date-cand.png') });
}
await m.screenshot({ path: path.join(OUT, 'mobile-360-date.png'), fullPage: true });
// 가온에서 후보 늘어남
await m.locator('#segHeat button[data-v="heated"]').click();
const nCandH = await m.locator('#candList .cand').count();
check('가온 전환 시 후보 증가', nCandH > nCand, `${nCand} → ${nCandH}`);
await m.screenshot({ path: path.join(OUT, 'mobile-360-date-heated.png'), fullPage: true });
await m.locator('#segHeat button[data-v="unheated"]').click();

// 후보 클릭 → 작물로 이동
await m.locator('#candList .cand').first().click();
check('후보 클릭 시 작물로 찾기로 이동', await m.locator('#panel-crop').isVisible() && (await m.locator('.res-card .res-name').innerText()).length > 0, await m.locator('.res-card .res-name').innerText());

// 타임라인: 주키니 계획 담기 → 이어 심기
await m.locator('#cropChips button[data-crop="zucchini"]').click();
await m.locator('#btnAddTl').click();
check('타임라인 1작기 담김', await m.locator('#tlList .tl-item').count() >= 1, String(await m.locator('#tlList .tl-item').count()));
check('타임라인 SVG', await m.locator('#tlChart svg.tl').count() === 1);
const nextN = await m.locator('#nextList .cand').count();
check('이어 심기 후보 표시', nextN >= 1, String(nextN));
if (nextN) await m.locator('#nextList .cand').first().click();
check('이어 심기 추가 후 2작기', await m.locator('#tlList .tl-item').count() >= 2 || await m.locator('#tlList .tl-item.fallow').count() >= 1, String(await m.locator('#tlList .tl-item').count()));
await m.screenshot({ path: path.join(OUT, 'mobile-360-timeline.png'), fullPage: true });
await m.locator('#tlChart').screenshot({ path: path.join(OUT, 'mobile-360-timeline-chart.png') });

// 320px 좁은 화면 가로 넘침 확인
await m.setViewportSize({ width: 320, height: 720 });
const over320 = await m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
check('320px 가로 넘침 없음', over320 <= 1, 'overflow ' + over320);
await m.setViewportSize({ width: 360, height: 760 });

// ---------- 데스크톱 1280 ----------
const dctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR' });
const d = await dctx.newPage();
d.on('pageerror', e => errs.push('d pageerror: ' + e.message));
await d.goto(URL, { waitUntil: 'networkidle' });
await d.screenshot({ path: path.join(OUT, 'desktop-1280-crop.png'), fullPage: true });
await d.locator('#tabs button[data-tab="date"]').click();
await d.locator('#dateInput').fill('2026-12-20');
await d.locator('#dateInput').dispatchEvent('change');
await d.screenshot({ path: path.join(OUT, 'desktop-1280-date.png'), fullPage: true });
await d.locator('#tabs button[data-tab="timeline"]').click();
await d.screenshot({ path: path.join(OUT, 'desktop-1280-timeline.png'), fullPage: true });
const overD = await d.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
check('데스크톱 가로 넘침 없음', overD <= 1, 'overflow ' + overD);
check('JS 오류 없음', errs.length === 0, errs.slice(0, 3).join(' | '));

fs.writeFileSync(path.join(OUT, '_verify-results.json'), JSON.stringify({ results, errs }, null, 1));
console.log('---');
console.log('passed', results.filter(r => r.ok).length, '/', results.length, 'errs', errs.length);
console.log('shots in', OUT, fs.readdirSync(OUT).join(', '));
await browser.close();
server.close();
