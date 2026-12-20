// 하우스 작부달력 — 운영(plan.jacobtalktoyou.com) 밭 준비 기간 실화면 점검·스크린샷(모바일 360px)
import { chromium } from '/workspace/.tools/verify/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';

const URL = process.argv[2] || 'https://plan.jacobtalktoyou.com/';
const OUT = '/workspace/downloads/crop-planner-prep-2026-12-20';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' :: ' + detail : ''}`); };

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', e => errs.push('pageerror: ' + e.message));
p.on('console', msg => { if (msg.type() === 'error') errs.push('console: ' + msg.text()); });
await p.goto(URL + '?v=' + Date.now(), { waitUntil: 'networkidle' });

const mdOf = iso => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// 운영 최신 코드 확인(캐시 버전)
{
  const sw = await p.evaluate(() => fetch('./sw.js?t=' + Date.now()).then(r => r.text()));
  check('운영 sw.js 캐시 버전 2026-12-20a', sw.includes('2026-12-20a'), (sw.match(/VERSION\s*=\s*"([^"]+)"/) || [])[1]);
}

// 날짜로 찾기: 밭 준비 14일
await p.locator('#tabs button[data-tab="date"]').click();
check('운영 밭 준비 기간 기본 14일', (await p.locator('#prepInput').inputValue()) === '14' && (await p.locator('#prepBox button[data-prep="14"]').getAttribute('class')).includes('on'));
await p.locator('#dateInput').fill('2026-12-20');
await p.locator('#dateInput').dispatchEvent('change');
{
  const prepTx = (await p.locator('#prepResult').innerText()).trim();
  check('운영 실제 파종 예정일: 12월 20일 + 밭 준비 14일 → 1월 3일 파종 기준', prepTx === '12월 20일 하우스 비움 + 밭 준비 14일 → 1월 3일 파종 기준', prepTx);
  const n = await p.locator('#candList .cand').count();
  const total = parseInt(await p.locator('#candCount').innerText(), 10);
  const names = await p.locator('#candList .c-name').allInnerTexts();
  check('운영 후보 상위 5개·엔진과 같은 순서(파슬리·브로콜리·당근…)', n === 5 && total === 14 && names[0].replace(/\s+/g, '').startsWith('파슬리') && names[1].replace(/\s+/g, '').startsWith('브로콜리'), `${total}개 / ${names.map(s => s.replace(/\s+/g, ' ').trim()).join(' | ')}`);
  const harv0 = await p.locator('#candList .cand').first().locator('.c-harv').innerText();
  check('운영 후보 카드가 1/3 파종 기준', harv0.startsWith('파종 1/3 · '), harv0);
  const badges = await p.locator('#candList .c-margin small').allInnerTexts();
  check('운영 후보 카드 라벨 마감 여유', badges.length === 5 && badges.every(s => s.trim() === '마감 여유'), badges.join(','));
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.screenshot({ path: path.join(OUT, 'live-plan-prep14-date-mobile360.png'), fullPage: true });
  await p.locator('#candList .cand').first().screenshot({ path: path.join(OUT, 'live-plan-prep14-date-card-mobile360.png') });
}

// 0일 전환 확인
await p.locator('#prepBox button[data-prep="0"]').click();
{
  const prepTx = (await p.locator('#prepResult').innerText()).trim();
  const first = (await p.locator('#candList .cand').first().locator('.c-name').innerText()).replace(/\s+/g, ' ').trim();
  const total = parseInt(await p.locator('#candCount').innerText(), 10);
  check('운영 0일 선택 → 12월 20일 바로 파종 기준·첫 후보 고수', prepTx.includes('밭 준비 없이(0일)') && prepTx.includes('12월 20일') && first.includes('고수') && total === 10, `${prepTx} / ${first} / ${total}개`);
}
await p.locator('#prepBox button[data-prep="14"]').click();

// 1년 타임라인: 밭 준비 14일 이어 심기
await p.locator('#tabs button[data-tab="timeline"]').click();
{
  check('운영 타임라인 밭 준비 기간 기본 14일', (await p.locator('#prepTlInput').inputValue()) === '14');
  const firstSmall = await p.locator('#tlList .tl-item:not(.prep):not(.fallow)').first().locator('.tx > small').innerText();
  const he = firstSmall.match(/수확 \S+ ~ (\d{4}-\d{2}-\d{2})/)[1];
  const expSow = addDays(he, 1 + 14);
  const fromTx = await p.locator('#nextFrom').innerText();
  check('운영 이어 심기 기준일: 수확 끝 다음 날 + 밭 준비 14일 → 파종 기준', fromTx.includes(`(${mdOf(addDays(he, 1))}) + 밭 준비 14일 → ${mdOf(expSow)} 파종 기준`), fromTx);
  const nHarv = await p.locator('#nextList .cand').first().locator('.c-harv').innerText();
  check('운영 이어 심기 후보가 수확 종료 + 1 + 14일 파종 기준', nHarv.startsWith(`파종 ${mdOf(expSow)} · `), `${nHarv} (수확 끝 ${he} → ${expSow})`);
  await p.locator('#nextList .cand').first().click();
  const crops = await p.locator('#tlList .tl-item:not(.prep):not(.fallow)').count();
  const prepItem = p.locator('#tlList .tl-item.prep');
  const prepTx = (await prepItem.count()) ? (await prepItem.first().innerText()).replace(/\n/g, ' ') : '';
  const item2Small = await p.locator('#tlList .tl-item:not(.prep):not(.fallow)').nth(1).locator('.tx > small').innerText();
  const sow2 = item2Small.match(/파종 (\d{4}-\d{2}-\d{2})/)[1];
  const gapDays = Math.round((new Date(sow2 + 'T00:00:00Z') - new Date(he + 'T00:00:00Z')) / 86400000) - 1;
  check('운영 타임라인 밭 준비 14일 일정 줄·공백 14일', crops === 2 && prepTx.includes('밭 준비 14일') && prepTx.includes('전 작물 정리 · 토양 살균 · 가스 빼기 · 지온 잡기') && gapDays === 14, `${prepTx.slice(0, 90)} / ${he} → ${sow2} 공백 ${gapDays}일`);
  const band = await p.locator('#tlChart svg.tl rect.tl-prep-band').count();
  check('운영 간트 차트 밭 준비 구간 표시', band >= 1, String(band));
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.screenshot({ path: path.join(OUT, 'live-plan-prep14-timeline-mobile360.png'), fullPage: true });
  await p.locator('#panel-timeline .card').first().screenshot({ path: path.join(OUT, 'live-plan-prep14-timeline-card-mobile360.png'), style: 'header.top{position:static !important}' });
  await p.locator('#tlChart').screenshot({ path: path.join(OUT, 'live-plan-prep14-timeline-chart-mobile360.png') });
}

await p.setViewportSize({ width: 320, height: 720 });
const over320 = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
check('운영 320px 가로 넘침 없음', over320 <= 1, 'overflow ' + over320);
check('운영 JS 오류 없음', errs.length === 0, errs.slice(0, 3).join(' | '));

fs.writeFileSync(path.join(OUT, '_verify-live-prep.json'), JSON.stringify({ url: URL, at: new Date().toISOString(), results, errs }, null, 1));
console.log('---');
console.log('passed', results.filter(r => r.ok).length, '/', results.length, 'errs', errs.length);
await browser.close();
process.exit(results.every(r => r.ok) ? 0 : 1);
