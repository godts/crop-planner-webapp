// 운영 배포(plan.jacobtalktoyou.com) 실화면 검증 — 고들빼기·고수 검색·역산·직접 계산·타임라인
import { chromium } from '/workspace/.tools/verify/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';

const URL = process.argv[2] || 'https://plan.jacobtalktoyou.com/';
const OUT = '/workspace/downloads/crop-planner-live-2026-12-19';
fs.mkdirSync(OUT, { recursive: true });
const tag = (new globalThis.URL(URL)).host.startsWith('plan') ? 'plan' : 'pagesdev';

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' :: ' + detail : ''}`); };

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', e => errs.push('pageerror: ' + e.message));
p.on('console', msg => { if (msg.type() === 'error') errs.push('console: ' + msg.text()); });

await p.goto(URL + '?v=' + Date.now(), { waitUntil: 'networkidle' });

check('운영 주소 응답', (await p.title()).includes('하우스 작부달력'), await p.title());
const nChips = await p.locator('#cropChips button').count();
check('작물 칩 99종', nChips === 99, String(nChips));
check('전체 종수 안내', (await p.locator('#chipCount').innerText()).includes('99종'), await p.locator('#chipCount').innerText());
check('분류 칩 8개', await p.locator('#grpChips button').count() === 8);
check('고들빼기 칩 존재', await p.locator('#cropChips button[data-crop="godeulppagi"]').count() === 1);
check('고수 칩 존재', await p.locator('#cropChips button[data-crop="cilantro"]').count() === 1);
await p.screenshot({ path: path.join(OUT, `${tag}-mobile-360-top.png`) });
await p.screenshot({ path: path.join(OUT, `${tag}-mobile-360-full.png`), fullPage: true });

// 고들빼기
await p.locator('#cropSearch').fill('고들빼기');
check('검색 고들빼기 1건', await p.locator('#cropChips button').count() === 1);
await p.locator('#cropChips button').first().click();
const gName = await p.locator('.res-card .res-name').innerText();
const gDl = await p.locator('.deadline-box .big').innerText();
const gSteps = await p.locator('.steps .step b').allInnerTexts();
check('고들빼기 역산 카드', gName === '고들빼기' && /\d+월 \d+일/.test(gDl) && gSteps.length === 4, `${gName} / 마감 ${gDl} / ${gSteps.join(' → ')}`);
const gForm = await p.locator('.res-card .badge.form').innerText();
check('고들빼기 작형 표시', gForm.length > 0, gForm);
check('고들빼기 정산 차트·마감선 근거', (await p.locator('#chartCard svg.chart').count()) === 1 && (await p.locator('#chartCard').innerText()).includes('정산 가격') && (await p.locator('.deadline-box').innerText()).includes('순별 평균가격'), await p.locator('.deadline-box .why').innerText());
check('고들빼기 단절 문구 없음', !(await p.locator('.res-card').innerText()).includes('아직 연결되지 않아'));
{
  const dirTx = await p.locator('.dir-box').innerText();
  const reasonTx = await p.locator('.reason-box').innerText();
  check('고들빼기 앞으로의 방향·추천 근거 블록', dirTx.includes('앞으로의 방향') && dirTx.includes('지금 심기 좋음') && reasonTx.includes('평균 경락가가 가장 높은 구간') && reasonTx.includes('75%') && reasonTx.includes('원/kg'), dirTx.replace(/\n/g, ' ').slice(0, 70));
  await p.locator('.dir-box').screenshot({ path: path.join(OUT, `${tag}-mobile-360-dir-godeulppagi.png`) });
  await p.locator('.reason-box').screenshot({ path: path.join(OUT, `${tag}-mobile-360-reason-godeulppagi.png`) });
}
await p.locator('#chartCard').screenshot({ path: path.join(OUT, `${tag}-mobile-360-godeulppagi-chart.png`) });
await p.screenshot({ path: path.join(OUT, `${tag}-mobile-360-godeulppagi.png`), fullPage: true });

// 고수
await p.locator('#cropSearch').fill('고수');
check('검색 고수 1건', await p.locator('#cropChips button').count() === 1);
await p.locator('#cropChips button').first().click();
const cName = await p.locator('.res-card .res-name').innerText();
const cDl = await p.locator('.deadline-box .big').innerText();
check('고수 역산 카드', cName === '고수' && /\d+월 \d+일/.test(cDl), `${cName} / 마감 ${cDl}`);
check('고수 출처(농업기술길잡이) 표기', (await p.locator('.res-card').innerText()).includes('농업기술길잡이'));
check('고수 정산 차트·마감선 근거', (await p.locator('#chartCard svg.chart').count()) === 1 && (await p.locator('#chartCard').innerText()).includes('정산 가격') && (await p.locator('.deadline-box').innerText()).includes('순별 평균가격'), await p.locator('.deadline-box .why').innerText());
check('고수 앞으로의 방향·추천 근거 블록', (await p.locator('.dir-box').innerText()).includes('앞으로의 방향') && (await p.locator('.reason-box').innerText()).includes('원/kg'));
await p.locator('.dir-box').screenshot({ path: path.join(OUT, `${tag}-mobile-360-dir-cilantro.png`) });
await p.locator('#chartCard').screenshot({ path: path.join(OUT, `${tag}-mobile-360-cilantro-chart.png`) });
await p.screenshot({ path: path.join(OUT, `${tag}-mobile-360-cilantro.png`), fullPage: true });

// 냉이·시금치 등 새로 정산 통계가 붙은 작물 확인
for (const nm of ['냉이', '시금치', '상추', '쪽파', '감자']) {
  await p.locator('#cropSearch').fill(nm);
  const btns = p.locator('#cropChips button');
  const texts = await btns.allInnerTexts();
  const idx = texts.map(t => t.trim()).indexOf(nm);
  const one = idx >= 0;
  await btns.nth(idx >= 0 ? idx : 0).click();
  const nmTx = await p.locator('.res-card .res-name').innerText();
  const dlOk = /\d+월 \d+일/.test(await p.locator('.deadline-box .big').innerText());
  const chartOk = (await p.locator('#chartCard svg.chart').count()) === 1 && (await p.locator('#chartCard').innerText()).includes('정산 가격');
  const marketDeadline = (await p.locator('.deadline-box').innerText()).includes('순별 평균가격');
  check(`${nm} 카드·차트·마감선`, one && nmTx === nm && dlOk && chartOk && marketDeadline, `${nmTx} / ${await p.locator('.deadline-box .big').innerText()} / ${await p.locator('.deadline-box .why').innerText()}`);
  check(`${nm} 방향·근거 블록`, (await p.locator('.dir-box').count()) === 1 && (await p.locator('.reason-box').count()) === 1 && (await p.locator('.dir-box').innerText()).includes('앞으로의 방향'));
  if (nm === '냉이' || nm === '시금치') await p.locator('#chartCard').screenshot({ path: path.join(OUT, `${tag}-mobile-360-${nm}-chart.png`) });
}

// 초성 검색
await p.locator('#cropSearch').fill('ㄱㄷㅃㄱ');
check('초성 검색 ㄱㄷㅃㄱ', await p.locator('#cropChips button').count() === 1 && (await p.locator('#cropChips button').first().innerText()).trim() === '고들빼기');
await p.locator('#cropSearch').fill('');

// 직접 계산 → 타임라인
await p.locator('#customFold summary').click();
await p.locator('#ccName').fill('세발나물');
await p.locator('#ccGrow').fill('40');
await p.locator('#ccHarv').fill('25');
await p.locator('#ccDl').fill('2027-03-20');
await p.locator('#btnCustomCalc').click();
check('직접 계산 결과', (await p.locator('#customResult').innerText()).includes('수확·판매 종료'));
await p.locator('#btnCustomTl').click();
check('직접 계산 작물이 타임라인에 담김', (await p.locator('#tlList').innerText()).includes('세발나물'));
await p.screenshot({ path: path.join(OUT, `${tag}-mobile-360-timeline.png`), fullPage: true });

// 차트(주키니)
await p.locator('#tabs button[data-tab="crop"]').click();
await p.locator('#cropChips button[data-crop="zucchini"]').click();
check('차트 SVG', await p.locator('#chartCard svg.chart').count() === 1);
await p.locator('#chartCard').screenshot({ path: path.join(OUT, `${tag}-mobile-360-chart.png`) });

// 날짜로 찾기 — 후보마다 추천 근거 줄
await p.locator('#tabs button[data-tab="date"]').click();
await p.locator('#dateQuick button').nth(1).click();
const nLiveCand = await p.locator('#candList .cand').count();
if (nLiveCand > 0) {
  const firstTx = await p.locator('#candList .cand').first().innerText();
  const crN = await p.locator('#candList .cand').first().locator('.c-reasons .cr').count();
  check('날짜로 찾기 후보 카드 추천 근거(적기·수확기 시세·마감선)', crN === 3 && firstTx.includes('적기') && firstTx.includes('수확기 시세') && firstTx.includes('마감선') && firstTx.includes('평균'), `후보 ${nLiveCand}개 / cr=${crN}`);
  await p.locator('#candList .cand').first().screenshot({ path: path.join(OUT, `${tag}-mobile-360-date-cand.png`) });
  await p.screenshot({ path: path.join(OUT, `${tag}-mobile-360-date.png`), fullPage: true });
} else {
  check('날짜로 찾기 후보 카드 추천 근거(적기·수확기 시세·마감선)', false, '후보 없음');
}

check('JS 오류 없음', errs.length === 0, errs.slice(0, 3).join(' | '));

// 데스크톱
const dctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR' });
const d = await dctx.newPage();
await d.goto(URL + '?v=' + Date.now(), { waitUntil: 'networkidle' });
await d.locator('#cropSearch').fill('고들빼기');
await d.locator('#cropChips button').first().click();
await d.screenshot({ path: path.join(OUT, `${tag}-desktop-1280-godeulppagi.png`), fullPage: true });
const overD = await d.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
check('데스크톱 가로 넘침 없음', overD <= 1, 'overflow ' + overD);

fs.writeFileSync(path.join(OUT, `_verify-${tag}.json`), JSON.stringify({ url: URL, at: new Date().toISOString(), results, errs }, null, 1));
console.log('---');
console.log('passed', results.filter(r => r.ok).length, '/', results.length, 'errs', errs.length);
await browser.close();
