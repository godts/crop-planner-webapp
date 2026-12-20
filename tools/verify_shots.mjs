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
  check('작물 칩 68종(노지 작형만 있던 31종 제외)', nChips === 68, String(nChips));
  check('분류 칩 8개(전체 포함)', await m.locator('#grpChips button').count() === 8);
  const chipText = await m.locator('#chipCount').innerText();
  check('전체 종수 안내', /전체 \d+종/.test(chipText), chipText);
}
check('기본 선택 주키니호박 결과 카드', (await m.locator('.res-card .res-name').innerText()).includes('주키니호박'));
check('마감선 박스 표시', (await m.locator('.deadline-box .big').innerText()).match(/\d+월 \d+일/) !== null, await m.locator('.deadline-box .big').innerText());
check('4단계 역산 스텝', await m.locator('.steps .step').count() === 4);
check('차트 SVG(월별)', await m.locator('#chartCard svg.chart rect').count() > 5, String(await m.locator('#chartCard svg.chart rect').count()));
// 2026-12-19 추가: 작물로 찾기 상단 '앞으로의 방향 + 추천 근거'(기본 접힘·근거 보기 토글)
{
  const dirTx = await m.locator('.dir-box').innerText();
  check('주키니 앞으로의 방향 블록(지금 심기 좋음·파종 마감일)', dirTx.includes('앞으로의 방향') && dirTx.includes('지금 심기 좋음') && /\d+월 \d+일까지/.test(dirTx) && dirTx.includes('수확·판매를 마칠 수 있습니다'), dirTx.replace(/\n/g, ' ').slice(0, 80));
  const sumTx = await m.locator('.reason-box .reason-sum').innerText();
  const list = m.locator('#cropReasonList');
  check('추천 근거 기본 접힘 + 한 줄 요약(파종·평년 시세·마감)', await list.evaluate(el => el.hidden) && !(await list.isVisible()) && /평년 [\d,]+원\/kg/.test(sumTx) && /마감$/.test(sumTx.trim()), sumTx);
  check('근거 보기 토글 버튼(접힘 상태)', (await m.locator('#btnReasonToggle').innerText()).trim() === '근거 보기' && (await m.locator('#btnReasonToggle').getAttribute('aria-expanded')) === 'false');
  await m.locator('.reason-box').screenshot({ path: path.join(OUT, 'mobile-360-reason-collapsed.png') });
  await m.locator('#btnReasonToggle').click();
  const reasonTx = await m.locator('.reason-box').innerText();
  const nReason = await m.locator('.reason-box .reason-list li').count();
  check('근거 보기 → 추천 근거 블록 펼침(재배시기·시세·마감선·작형 비교)', await list.isVisible() && nReason >= 3 && reasonTx.includes('농사로 표준영농작업력') && reasonTx.includes('평균 경락가가 가장 높은 구간') && (reasonTx.includes('성출하기 종료') || reasonTx.includes('반입량')) && reasonTx.includes('원/kg') && (await m.locator('#btnReasonToggle').innerText()).trim() === '근거 접기', `li=${nReason}`);
  await m.locator('.reason-box').screenshot({ path: path.join(OUT, 'mobile-360-reason-open.png') });
  await m.locator('#btnReasonToggle').click();
  check('근거 다시 누르면 접힘', await list.evaluate(el => el.hidden) && (await m.locator('#btnReasonToggle').innerText()).trim() === '근거 보기');
  check('방향·근거가 마감선·4단계 스텝보다 위에 있다', await m.evaluate(() => {
    const d = document.querySelector('.dir-box'), r = document.querySelector('.reason-box'), dl = document.querySelector('.deadline-box');
    return !!(d && r && dl && (d.compareDocumentPosition(dl) & Node.DOCUMENT_POSITION_FOLLOWING) && (r.compareDocumentPosition(dl) & Node.DOCUMENT_POSITION_FOLLOWING));
  }));
  await m.locator('.dir-box').screenshot({ path: path.join(OUT, 'mobile-360-dir-zucchini.png') });
  await m.locator('.reason-box').screenshot({ path: path.join(OUT, 'mobile-360-reason-zucchini.png') });
}
// 첫 화면 바로가기 칩 — 지금 심기 좋은 작물 · 자주 찾는 작물 · 최근 찾은 작물
{
  const nNow = await m.locator('#quickNow button').count();
  const nowTx = await m.locator('#quickNow button').allInnerTexts();
  const nFreq = await m.locator('#quickFreq button').count();
  const freqTx = await m.locator('#quickFreq button').allInnerTexts();
  check('지금 심기 좋은 작물 바로가기 칩 — 12/19 한겨울 무가온 고수·감자·당근', nNow >= 1 && nNow <= 6 && nowTx.includes('고수') && nowTx.includes('감자') && nowTx.includes('당근') && !nowTx.includes('두릅') && !nowTx.includes('강낭콩'), nowTx.join(', '));
  check('자주 찾는 작물 고정 칩 6개(주키니호박·냉이·고들빼기·고수·시금치·상추)', nFreq === 6 && ['주키니호박', '냉이', '고들빼기', '고수', '시금치', '상추'].every(n => freqTx.includes(n)), freqTx.join(', '));
  check('최근 찾은 작물 행은 처음에는 숨김', await m.locator('#quickRecentRow').isHidden());
  await m.evaluate(() => window.scrollTo(0, 0));
  await m.screenshot({ path: path.join(OUT, 'mobile-360-quick-top.png') });
  // 지금 심기 좋은 칩 클릭 → 검색어 입력 + 선택 + 결과 카드로 스크롤
  const pickName = nowTx[0];
  await m.locator('#quickNow button').first().click();
  await m.waitForTimeout(700);
  check('지금 심기 칩 클릭 → 해당 작물 결과 표시', (await m.locator('.res-card .res-name').innerText()) === pickName, pickName);
  check('칩 클릭 시 검색어 입력', (await m.locator('#cropSearch').inputValue()) === pickName, await m.locator('#cropSearch').inputValue());
  {
    const scrollY = await m.evaluate(() => Math.round(window.scrollY));
    const top = await m.locator('#cropResult .res-card').evaluate(el => Math.round(el.getBoundingClientRect().top));
    check('칩 클릭 시 결과 카드로 스크롤', scrollY > 50 && top >= 0 && top < 420, `scrollY ${scrollY} · top ${top}`);
  }
  check('최근 찾은 작물 행 표시', await m.locator('#quickRecentRow').isVisible() && (await m.locator('#quickRecent').innerText()).includes(pickName), (await m.locator('#quickRecent').innerText()).replace(/\n/g, ' '));
  await m.screenshot({ path: path.join(OUT, 'mobile-360-quick-picked.png') });
  await m.locator('#cropSearch').fill('');
  await m.locator('#cropChips button[data-crop="zucchini"]').click();
  // 자주 찾는 칩 — 고들빼기 한 번에 선택
  await m.locator('#quickFreq button').filter({ hasText: /^고들빼기$/ }).click();
  await m.waitForTimeout(700);
  check('자주 찾는 칩(고들빼기) 클릭 → 결과 표시', (await m.locator('.res-card .res-name').innerText()) === '고들빼기');
  await m.locator('#cropSearch').fill('');
  await m.locator('#cropChips button[data-crop="zucchini"]').click();
  // 작물을 바꿔도 근거는 기본 접힘 유지
  check('다른 작물로 바뀌면 근거 기본 접힘', await m.locator('#cropReasonList').evaluate(el => el.hidden) && (await m.locator('#btnReasonToggle').innerText()).trim() === '근거 보기');
  await m.evaluate(() => window.scrollTo(0, 0));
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
  check('냉이 방향: 지금은 늦음 → 다음 시기(2027년 9월 7일경) 안내', dirTx.includes('지금은 늦음') && dirTx.includes('촉성재배') && dirTx.includes('2027년 9월 7일'), dirTx.replace(/\n/g, ' ').slice(0, 90));
  await m.locator('.dir-box').screenshot({ path: path.join(OUT, 'mobile-360-dir-naengi.png') });
}
// 시장 통계가 없고 시기 수치도 없는 작물(영지버섯)은 직접 계산 안내로 이어진다
await m.locator('#cropSearch').fill('영지버섯');
await m.locator('#cropChips button').filter({ hasText: /^영지버섯$/ }).first().click();
check('영지버섯 안내 카드', (await m.locator('#cropResult').innerText()).includes('영지버섯') && (await m.locator('#cropResult').innerText()).includes('직접 계산'));
// 노지 작형만 있던 작물(쪽파·밀)은 데이터에서 빠졌다
await m.locator('#cropSearch').fill('쪽파');
check('쪽파 검색 결과 없음(노지 작형만 있어 제외)', await m.locator('#cropChips button').count() === 0);
await m.locator('#cropSearch').fill('');
await m.locator('#cropChips button[data-crop="zucchini"]').click();

// 고들빼기·고수 검색 + 역산
await m.locator('#cropSearch').fill('고들빼기');
check('검색 "고들빼기" 결과 1개', await m.locator('#cropChips button').count() === 1, String(await m.locator('#cropChips button').count()));
await m.locator('#cropChips button').first().click();
check('고들빼기 결과 카드', (await m.locator('.res-card .res-name').innerText()) === '고들빼기');
check('고들빼기 마감선·4단계 역산', await m.locator('.steps .step').count() === 4 && /\d+월 \d+일/.test(await m.locator('.deadline-box .big').innerText()), await m.locator('.deadline-box .big').innerText());
check('고들빼기 정산 차트·마감선 근거', (await m.locator('#chartCard svg.chart').count()) === 1 && (await m.locator('#chartCard').innerText()).includes('정산 가격') && /순별 평균가격|성출하기/.test(await m.locator('.deadline-box').innerText()), await m.locator('.deadline-box .why').innerText());
check('고들빼기 노지 작형 없음', !(await m.locator('.res-card').innerText()).includes('노지재배'));
await m.locator('#btnReasonToggle').click();
check('고들빼기 방향·근거 블록', (await m.locator('.dir-box').innerText()).includes('앞으로의 방향') && (await m.locator('.reason-box').innerText()).includes('평균 경락가가 가장 높은 구간'));
await m.screenshot({ path: path.join(OUT, 'mobile-360-godeulppagi.png'), fullPage: true });
await m.locator('#cropSearch').fill('고수');
check('검색 "고수" 결과 1개', await m.locator('#cropChips button').count() === 1, String(await m.locator('#cropChips button').count()));
await m.locator('#cropChips button').first().click();
check('고수 결과 카드', (await m.locator('.res-card .res-name').innerText()) === '고수');
check('고수는 농업기술길잡이 출처 표시', (await m.locator('.res-card').innerText()).includes('농업기술길잡이'));
check('고수 정산 차트·마감선 근거', (await m.locator('#chartCard svg.chart').count()) === 1 && /순별 평균가격|성출하기/.test(await m.locator('.deadline-box').innerText()), await m.locator('.deadline-box .why').innerText());
check('고수 안내문에 단절 문구 없음', !(await m.locator('.res-card').innerText()).includes('아직 연결되지 않아'));
await m.locator('#btnReasonToggle').click();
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
  check('특용/산채 칩 선택 시 목록·종수 갱신', /\d+종 \/ 전체 \d+종/.test(cntTx) && nCh >= 10, `${cntTx} · ${nCh}개`);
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
// 2026-12-20 추가: 기존 날짜로 찾기 점검은 밭 준비 0일 기준으로 하고, 기본 14일은 별도 점검(verify_prep.mjs)
check('밭 준비 기간 기본 14일', (await m.locator('#prepInput').inputValue()) === '14' && (await m.locator('#prepBox button[data-prep="14"]').getAttribute('class')).includes('on'));
await m.locator('#prepBox button[data-prep="0"]').click();
await m.locator('#dateInput').fill('2026-12-20');
await m.locator('#dateInput').dispatchEvent('change');
const totalCand = parseInt(await m.locator('#candCount').innerText(), 10);
const nCand = await m.locator('#candList .cand').count();
check('2026-12-20 후보 목록 표시 — 기본 상위 5개만', totalCand > 5 && nCand === 5, `전체 ${totalCand} · 표시 ${nCand}`);
check('날짜 후보 기본은 추천순(시세·적기) — 첫 후보는 고수', (await m.locator('#candList .cand').first().locator('.c-name').innerText()).includes('고수'), await m.locator('#candList .cand').first().locator('.c-name').innerText());
await m.locator('#dateSort button[data-v="margin"]').click();
check('마감 여유순 토글 → 정렬 기준 전환', (await m.locator('#dateSort button[data-v="margin"]').getAttribute('class')).includes('on') && (await m.locator('#candList .cand').count()) === 5, await m.locator('#candList .cand').first().locator('.c-name').innerText());
await m.locator('#dateSort button[data-v="recommend"]').click();
check('더 보기 버튼에 남은 개수', (await m.locator('#btnCandMore').innerText()).trim() === `더 보기 (${totalCand - 5}개)`, await m.locator('#btnCandMore').innerText());
{
  const card = m.locator('#candList .cand').first();
  const sumTx = await card.locator('.c-sum').innerText();
  const rs = card.locator('.c-reasons');
  const crN = await rs.locator('.cr').count();
  check('날짜 후보 카드 한 줄 요약(적기·평년 시세·마감)', /적기|공식 시기/.test(sumTx) && /평년 [\d,]+원\/kg/.test(sumTx) && /마감$/.test(sumTx.trim()), sumTx);
  check('날짜 후보 근거 기본 접힘', await rs.evaluate(el => el.hidden) && !(await rs.isVisible()));
  await card.screenshot({ path: path.join(OUT, 'mobile-360-date-cand-collapsed.png') });
  await card.locator('.c-toggle').click();
  const firstTx = await card.innerText();
  check('근거 보기 → 후보 카드 3줄 근거(적기·수확기 시세·마감선) 펼침', !(await rs.evaluate(el => el.hidden)) && crN === 3 && firstTx.includes('적기') && firstTx.includes('수확기 시세') && firstTx.includes('마감선') && /원\/kg/.test(firstTx) && firstTx.includes('평균') && (await card.locator('.c-toggle').innerText()).trim() === '근거 접기', `cr=${crN}`);
  check('근거 토글이 후보 선택으로 넘어가지 않음', await m.locator('#panel-date').isVisible());
  await card.screenshot({ path: path.join(OUT, 'mobile-360-date-cand.png') });
  await card.locator('.c-toggle').click();
  check('후보 카드 근거 다시 접힘', await rs.evaluate(el => el.hidden) && (await card.locator('.c-toggle').innerText()).trim() === '근거 보기');
}
await m.screenshot({ path: path.join(OUT, 'mobile-360-date.png'), fullPage: true });
// 더 보기 → 전체 펼침, 날짜·조건을 바꾸면 초기화
await m.locator('#btnCandMore').click();
const nCandAll = await m.locator('#candList .cand').count();
check('더 보기 → 전체 후보 펼침·접기 버튼', nCandAll === totalCand && (await m.locator('#btnCandMore').innerText()).trim() === '접기', `${nCand} → ${nCandAll}/${totalCand}`);
await m.screenshot({ path: path.join(OUT, 'mobile-360-date-more.png'), fullPage: true });
await m.locator('#btnCandMore').click();
check('접기 → 다시 5개', await m.locator('#candList .cand').count() === 5, String(await m.locator('#candList .cand').count()));
await m.locator('#btnCandMore').click();
await m.locator('#dateInput').fill('2026-12-21');
await m.locator('#dateInput').dispatchEvent('change');
{
  const total2 = parseInt(await m.locator('#candCount').innerText(), 10);
  check('날짜를 바꾸면 더 보기 상태 초기화(기본 5개)', await m.locator('#candList .cand').count() === Math.min(5, total2), `전체 ${total2}`);
}
await m.locator('#dateInput').fill('2026-12-20');
await m.locator('#dateInput').dispatchEvent('change');
// 가온에서 후보 늘어남
await m.locator('#segHeat button[data-v="heated"]').click();
const totalCandH = parseInt(await m.locator('#candCount').innerText(), 10);
const nCandH = await m.locator('#candList .cand').count();
check('가온 전환 시 후보 증가', totalCandH > totalCand, `${totalCand} → ${totalCandH}`);
check('조건을 바꾸면 더 보기 상태 초기화(기본 5개)', nCandH === Math.min(5, totalCandH), `표시 ${nCandH}/${totalCandH}`);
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
if (await m.locator('#btnNextMore').count()) {
  const label = (await m.locator('#btnNextMore').innerText()).trim();
  await m.locator('#btnNextMore').click();
  const nAll = await m.locator('#nextList .cand').count();
  check('이어 심기 후보도 더 보기 → 펼침·접기', nAll > nextN && /^더 보기 \(\d+개\)$/.test(label), `${nextN} → ${nAll} · ${label}`);
  await m.locator('#btnNextMore').click();
  check('이어 심기 접기 → 다시 5개', await m.locator('#nextList .cand').count() === nextN);
}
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
