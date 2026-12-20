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
check('작물 칩 68종(노선 작형만 있던 31종 제외)', nChips === 68, String(nChips));
check('전체 종수 안내', (await p.locator('#chipCount').innerText()).includes('68종'), await p.locator('#chipCount').innerText());
check('푸터 종수도 동적 표기(68종)', (await p.locator('#cropTotalFoot').innerText()).trim() === '68종', await p.locator('#cropTotalFoot').innerText());
check('분류 칩 8개', await p.locator('#grpChips button').count() === 8);
check('고들빼기 칩 존재', await p.locator('#cropChips button[data-crop="godeulppagi"]').count() === 1);
check('고수 칩 존재', await p.locator('#cropChips button[data-crop="cilantro"]').count() === 1);
await p.screenshot({ path: path.join(OUT, `${tag}-mobile-360-top.png`) });
await p.screenshot({ path: path.join(OUT, `${tag}-mobile-360-full.png`), fullPage: true });

// 첫 화면 바로가기 칩 (2026-12-19 추가)
{
  const nNow = await p.locator('#quickNow button').count();
  const nowTx = await p.locator('#quickNow button').allInnerTexts();
  const nFreq = await p.locator('#quickFreq button').count();
  const freqTx = await p.locator('#quickFreq button').allInnerTexts();
  check('운영 지금 심기 좋은 작물 칩 — 12/19 한겨울 무가온 고수·감자·당근', nNow >= 1 && nNow <= 6 && nowTx.includes('고수') && nowTx.includes('감자') && nowTx.includes('당근') && !nowTx.includes('두릅') && !nowTx.includes('강낭콩'), nowTx.join(', '));
  check('운영 자주 찾는 작물 칩 6개', nFreq === 6 && ['주키니호박', '냉이', '고들빼기', '고수', '시금치', '상추'].every(n => freqTx.includes(n)), freqTx.join(', '));
  check('운영 최근 찾은 작물 행은 처음에는 숨김', await p.locator('#quickRecentRow').isHidden());
  await p.locator('#quickFreq button').filter({ hasText: /^고들빼기$/ }).click();
  await p.waitForTimeout(700);
  const scrollY = await p.evaluate(() => Math.round(window.scrollY));
  const top = await p.locator('#cropResult .res-card').evaluate(el => Math.round(el.getBoundingClientRect().top));
  check('운영 자주 찾는 칩(고들빼기) 클릭 → 검색어·결과·스크롤', (await p.locator('.res-card .res-name').innerText()) === '고들빼기' && (await p.locator('#cropSearch').inputValue()) === '고들빼기' && scrollY > 50 && top >= 0 && top < 420, `scrollY ${scrollY} · top ${top}`);
  check('운영 최근 찾은 작물 행 표시', await p.locator('#quickRecentRow').isVisible() && (await p.locator('#quickRecent').innerText()).includes('고들빼기'));
  await p.screenshot({ path: path.join(OUT, `${tag}-mobile-360-quick-picked.png`) });
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.screenshot({ path: path.join(OUT, `${tag}-mobile-360-quick-top.png`) });
  await p.locator('#cropSearch').fill('');
  await p.locator('#cropChips button[data-crop="zucchini"]').click();
}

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
check('고들빼기 정산 차트·마감선 근거', (await p.locator('#chartCard svg.chart').count()) === 1 && (await p.locator('#chartCard').innerText()).includes('정산 가격') && /순별 평균가격|성출하기/.test(await p.locator('.deadline-box').innerText()), await p.locator('.deadline-box .why').innerText());
check('고들빼기 단절 문구 없음', !(await p.locator('.res-card').innerText()).includes('아직 연결되지 않아'));
{
  const dirTx = await p.locator('.dir-box').innerText();
  const sumTx = await p.locator('.reason-box .reason-sum').innerText();
  const rlist = p.locator('#cropReasonList');
  check('고들빼기 추천 근거 기본 접힘 + 한 줄 요약', await rlist.evaluate(el => el.hidden) && !(await rlist.isVisible()) && /평년 [\d,]+원\/kg/.test(sumTx) && /마감$/.test(sumTx.trim()) && (await p.locator('#btnReasonToggle').innerText()).trim() === '근거 보기', sumTx);
  await p.locator('.reason-box').screenshot({ path: path.join(OUT, `${tag}-mobile-360-reason-collapsed.png`) });
  await p.locator('#btnReasonToggle').click();
  const reasonTx = await p.locator('.reason-box').innerText();
  check('고들빼기 앞으로의 방향·추천 근거 블록(근거 보기 펼침)', dirTx.includes('앞으로의 방향') && dirTx.includes('지금 심기 좋음') && (await rlist.isVisible()) && reasonTx.includes('평균 경락가가 가장 높은 구간') && (reasonTx.includes('성출하기 종료') || reasonTx.includes('반입량')) && reasonTx.includes('원/kg') && (await p.locator('#btnReasonToggle').innerText()).trim() === '근거 접기', dirTx.replace(/\n/g, ' ').slice(0, 70));
  await p.locator('.dir-box').screenshot({ path: path.join(OUT, `${tag}-mobile-360-dir-godeulppagi.png`) });
  await p.locator('.reason-box').screenshot({ path: path.join(OUT, `${tag}-mobile-360-reason-open.png`) });
  await p.locator('#btnReasonToggle').click();
  check('고들빼기 근거 다시 접힘', await rlist.evaluate(el => el.hidden));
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
check('고수 정산 차트·마감선 근거', (await p.locator('#chartCard svg.chart').count()) === 1 && (await p.locator('#chartCard').innerText()).includes('정산 가격') && /순별 평균가격|성출하기/.test(await p.locator('.deadline-box').innerText()), await p.locator('.deadline-box .why').innerText());
await p.locator('#btnReasonToggle').click();
check('고수 앞으로의 방향·추천 근거 블록(근거 보기 펼침)', (await p.locator('.dir-box').innerText()).includes('앞으로의 방향') && (await p.locator('.reason-box').innerText()).includes('원/kg'));
await p.locator('.dir-box').screenshot({ path: path.join(OUT, `${tag}-mobile-360-dir-cilantro.png`) });
await p.locator('#chartCard').screenshot({ path: path.join(OUT, `${tag}-mobile-360-cilantro-chart.png`) });
await p.screenshot({ path: path.join(OUT, `${tag}-mobile-360-cilantro.png`), fullPage: true });

// 냉이·시금치 등 새로 정산 통계가 붙은 작물 확인
for (const nm of ['냉이', '시금치', '상추', '열무', '감자']) {
  await p.locator('#cropSearch').fill(nm);
  const btns = p.locator('#cropChips button');
  const texts = await btns.allInnerTexts();
  const idx = texts.map(t => t.trim()).indexOf(nm);
  const one = idx >= 0;
  await btns.nth(idx >= 0 ? idx : 0).click();
  const nmTx = await p.locator('.res-card .res-name').innerText();
  const dlOk = /\d+월 \d+일/.test(await p.locator('.deadline-box .big').innerText());
  const chartOk = (await p.locator('#chartCard svg.chart').count()) === 1 && (await p.locator('#chartCard').innerText()).includes('정산 가격');
  const marketDeadline = /순별 평균가격|성출하기/.test(await p.locator('.deadline-box').innerText());
  check(`${nm} 카드·차트·마감선`, one && nmTx === nm && dlOk && chartOk && marketDeadline, `${nmTx} / ${await p.locator('.deadline-box .big').innerText()} / ${await p.locator('.deadline-box .why').innerText()}`);
  check(`${nm} 방향·근거 블록`, (await p.locator('.dir-box').count()) === 1 && (await p.locator('.reason-box').count()) === 1 && (await p.locator('.dir-box').innerText()).includes('앞으로의 방향') && (await p.locator('#cropReasonList').evaluate(el => el.hidden)) && /평년|시세/.test(await p.locator('.reason-box .reason-sum').innerText()), await p.locator('.reason-box .reason-sum').innerText());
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

// 날짜로 찾기 — 후보는 기본 5개 + 더 보기, 카드마다 한 줄 요약 + 근거 보기 토글
await p.locator('#tabs button[data-tab="date"]').click();
check('운영 밭 준비 기간 기본 14일 컨트롤·실제 파종일 표시', (await p.locator('#prepInput').inputValue()) === '14' && (await p.locator('#prepBox button[data-prep="14"]').getAttribute('class')).includes('on') && /하우스 비움 \+ 밭 준비 14일 → .+ 파종 기준/.test((await p.locator('#prepResult').innerText()).trim()), await p.locator('#prepResult').innerText());
await p.locator('#prepBox button[data-prep="0"]').click(); // 기존 점검은 밭 준비 0일 기준
await p.locator('#dateQuick button').nth(1).click();
const totalLive = parseInt(await p.locator('#candCount').innerText(), 10);
const nLiveCand = await p.locator('#candList .cand').count();
check('날짜로 찾기 후보 기본 5개만 표시', totalLive > 5 && nLiveCand === 5, `전체 ${totalLive} · 표시 ${nLiveCand}`);
check('운영 날짜 후보 기본 추천순 — 첫 후보 고수', (await p.locator('#candList .cand').first().locator('.c-name').innerText()).includes('고수'), await p.locator('#candList .cand').first().locator('.c-name').innerText());
check('운영 정렬 토글(추천순·마감 여유순) 표시', await p.locator('#dateSort button').count() === 2);
await p.locator('#dateSort button[data-v="margin"]').click();
check('운영 마감 여유순 전환', (await p.locator('#dateSort button[data-v="margin"]').getAttribute('class')).includes('on') && (await p.locator('#candList .cand').count()) === 5);
await p.locator('#dateSort button[data-v="recommend"]').click();
check('더 보기 버튼에 남은 개수', (await p.locator('#btnCandMore').innerText()).trim() === `더 보기 (${totalLive - 5}개)`, await p.locator('#btnCandMore').innerText());
if (nLiveCand > 0) {
  const card = p.locator('#candList .cand').first();
  const sumTx = await card.locator('.c-sum').innerText();
  const rs = card.locator('.c-reasons');
  const crN = await rs.locator('.cr').count();
  check('날짜 후보 카드 한 줄 요약(적기·평년 시세·마감)', /적기|공식 시기/.test(sumTx) && /평년 [\d,]+원\/kg/.test(sumTx) && /마감$/.test(sumTx.trim()), sumTx);
  check('날짜 후보 근거 기본 접힘', await rs.evaluate(el => el.hidden) && !(await rs.isVisible()));
  await card.screenshot({ path: path.join(OUT, `${tag}-mobile-360-date-cand-collapsed.png`) });
  await card.locator('.c-toggle').click();
  const firstTx = await card.innerText();
  check('근거 보기 → 날짜 후보 카드 추천 근거(적기·수확기 시세·마감선)', !(await rs.evaluate(el => el.hidden)) && crN === 3 && firstTx.includes('적기') && firstTx.includes('수확기 시세') && firstTx.includes('마감선') && firstTx.includes('평균') && (await card.locator('.c-toggle').innerText()).trim() === '근거 접기', `후보 ${totalLive}개 / cr=${crN}`);
  await card.screenshot({ path: path.join(OUT, `${tag}-mobile-360-date-cand.png`) });
  await card.locator('.c-toggle').click();
  check('날짜 후보 근거 다시 접힘', await rs.evaluate(el => el.hidden));
  await p.screenshot({ path: path.join(OUT, `${tag}-mobile-360-date5.png`), fullPage: true });
  await p.locator('#btnCandMore').click();
  const nAll = await p.locator('#candList .cand').count();
  check('더 보기 → 전체 후보 펼침', nAll === totalLive && (await p.locator('#btnCandMore').innerText()).trim() === '접기', `${nLiveCand} → ${nAll}/${totalLive}`);
  await p.screenshot({ path: path.join(OUT, `${tag}-mobile-360-date-more.png`), fullPage: true });
  await p.locator('#btnCandMore').click();
  check('접기 → 다시 5개', await p.locator('#candList .cand').count() === 5);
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
