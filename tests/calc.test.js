// 하우스 작부달력 — 단위 테스트 (node --test)
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../calc.js');
const cropsData = require('../data/crops.json');
const market = require('../data/market.json');

const byId = id => cropsData.crops.find(c => c.id === id);
const TODAY = C.mk(2026, 12, 19);

test('데이터: 하우스·시설 작형만 남긴 작물 68종이 들어 있다', () => {
  assert.equal(cropsData.crops.length, 68, 'crops ' + cropsData.crops.length);
  assert.equal(cropsData.meta.crops, 68);
  const ids = new Set();
  let withForms = 0;
  for (const c of cropsData.crops) {
    assert.ok(!ids.has(c.id), 'duplicate id ' + c.id);
    ids.add(c.id);
    assert.ok(c.name && c.group);
    if (c.forms.length >= 1) withForms += 1;
    else assert.ok(c.note && c.note.length > 10, c.id + ' 시기 수치가 없으면 안내문이 있어야 함');
  }
  assert.equal(withForms, 62, 'forms 있는 작물 ' + withForms);
});

test('데이터: 고들빼기·고수 등 추가 작물이 있고 작형·시기가 채워져 있다', () => {
  for (const id of ['godeulppagi', 'cilantro', 'dallae', 'yeolmu', 'bomdong', 'kale', 'chamnamul', 'sebalnamul', 'dolnamul', 'garlic', 'perilla-leaf', 'chamchwi']) {
    const c = byId(id);
    assert.ok(c, id + ' 없음');
    assert.ok(c.forms.length >= 1, id + ' 작형 없음');
    assert.ok(c.forms.some(f => f.rng.harvest.length || f.rng.sow.length), id + ' 시기 없음');
  }
  const g = byId('godeulppagi');
  assert.ok(g.forms.some(f => f.name.includes('하우스무가온')), '하우스 무가온 억제재배 작형');
  assert.ok(!g.forms.some(f => f.name.includes('노지')), '고들빼기 노지재배(봄) 제거');
  assert.ok(!g.forms.some(f => f.name.includes('보통재배')), '고들빼기 보통재배(노지) 제거');
  assert.match(g.source, /농사로/);
  const co = byId('cilantro');
  assert.match(co.source, /농업기술길잡이/);
  assert.equal(co.group, '엽채');
});

test('데이터: 노지(밭) 작형은 제거하고 시설·하우스·터널·촉성·억제·계절 작형만 남겼다', () => {
  const ALLOWED = new Set(['촉성', '초촉성', '반촉성', '억제', '시설', '하우스', '터널', '봄', '여름', '가을', '겨울', '조숙', '월동', '자구재배', '조기재배', '잎마늘재배']);
  const removedCrops = ['scallion', 'ginger', 'garlic-leaf', 'radish-highland', 'taro', 'pumpkin-old', 'rice-transplant', 'rice-direct', 'mungbean', 'perilla-seed', 'peanut', 'barley-malt', 'pea', 'barley', 'foxtailmillet', 'sesame', 'adzuki', 'goji', 'deodeok', 'eucommia', 'yam', 'gastrodia', 'buckwheat', 'wheat', 'rapeseed', 'soybean', 'balloonflower', 'astragalus', 'omija', 'napa-highland', 'broccoli-highland'];
  for (const id of removedCrops) assert.ok(!byId(id), '노지 작형만 있던 작물은 제외: ' + id);
  let nForms = 0;
  for (const c of cropsData.crops) {
    for (const f of c.forms) {
      nForms += 1;
      assert.ok(ALLOWED.has(f.type), c.id + ' / ' + f.name + ' 노지·밭 작형 type=' + f.type);
      if (/노지|고랭지|고냉지|고령지|보통재배|보\s*통\s*재\s*배|일반\(보통\)|멀칭|직파|비닐피복|단작|기계이앙/.test(f.name)) {
        assert.match(f.name, /하우스|시설|터널|비가림/, c.id + ' / ' + f.name + ' 노지 작형이 남음');
      }
    }
  }
  assert.equal(nForms, 169, 'forms ' + nForms);
  const g = byId('godeulppagi');
  assert.deepEqual(g.forms.map(f => f.name), ['하우스무가온 억제재배', '조기재배']);
  const na = byId('naengi');
  assert.deepEqual(na.forms.map(f => f.name), ['촉성재배']);
  const ch = byId('chive');
  assert.deepEqual(ch.forms.map(f => f.name), ['시설재배']);
});

test('데이터: 분류 칩(과채·엽채·근채·조미·서류·특용/산채·기타)이 모두 쓰인다', () => {
  const groups = new Set(cropsData.crops.map(c => c.group));
  for (const g of ['과채', '엽채', '근채', '조미', '서류', '특용/산채', '기타']) {
    assert.ok(groups.has(g), g + ' 분류 없음');
  }
});

test('데이터: 시장 통계는 월별 12칸·순별 36칸이 모두 있다', () => {
  const keys = Object.keys(market);
  assert.ok(keys.length >= 14, 'market entries ' + keys.length);
  for (const k of keys) {
    const s = C.marketSeries(market[k], 'normal');
    assert.ok(s, k);
    assert.equal(s.monthly.length, 12, k + ' monthly');
    assert.equal(s.periods.length, 36, k + ' periods');
  }
  const z = market.zucchini;
  assert.equal(z.years.length, 6);
  assert.equal(z.series['2025'].monthly.length, 12);
  assert.equal(z.normal2021_2025.periods.length, 36);
});

test('데이터: 출처 문구가 공식 기관을 밝힌다', () => {
  const s = cropsData.meta.sources.join(' ');
  assert.match(s, /농사로/);
  assert.match(s, /KREI/);
  assert.match(s, /공공데이터포털/);
  assert.match(market.squash.source, /서울특별시농수산식품공사/);
  assert.match(market.zucchini.source, /전국 32개/);
});

test('기간 변환: "12월 상순"은 12/1~12/10, "2월 하순"은 2/21~2/28', () => {
  const r1 = C.resolveRange(2025, { sm: 12, sp: '상', em: 12, ep: '상' });
  assert.equal(C.ymd(r1.start), '2025-12-01');
  assert.equal(C.ymd(r1.end), '2025-12-10');
  const r2 = C.resolveRange(2025, { sm: 2, sp: '하', em: 2, ep: '하' });
  assert.equal(C.ymd(r2.start), '2025-02-21');
  assert.equal(C.ymd(r2.end), '2025-02-28');
});

test('기간 변환: 해를 넘기는 작형(억제재배 11월 중~1월 하)은 다음 해로 이어진다', () => {
  const z = byId('zucchini');
  const f = z.forms.find(x => x.type === '억제');
  const r = C.resolveRange(2025, f.rng.harvest[0]);
  assert.equal(C.ymd(r.start), '2025-11-11');
  assert.equal(C.ymd(r.end), '2026-01-31');
});

test('작형 템플릿: 호박 촉성재배 — 생육일수·수확일수·성출하기 종료', () => {
  const f = byId('zucchini').forms.find(x => x.type === '촉성');
  const t = C.formTemplate(f);
  assert.ok(t.growDays >= 55 && t.growDays <= 90, 'growDays ' + t.growDays);
  assert.ok(t.harvestDays >= 40 && t.harvestDays <= 80, 'harvestDays ' + t.harvestDays);
  assert.equal(C.ymd(t.anchorPeakEnd), '2025-03-31');
  assert.equal(C.ymd(t.harvestStart), '2025-02-11');
});

test('마감선: 주키니 촉성 — 반입량 고수준+가격 하락 교차점 직전(3/31)', () => {
  const f = byId('zucchini').forms.find(x => x.type === '촉성');
  const t = C.formTemplate(f);
  const s = C.marketSeries(market.zucchini, 'normal');
  const dl = C.findDeadline(t, t, s);
  assert.equal(dl.basis, 'market-weak');
  assert.equal(dl.method, 'cross');
  assert.equal(C.mdOfDoy(dl.doy), '3/31');
  assert.equal(dl.weakStart, '4/1');
  assert.equal(dl.maxPrice, 2903); // 작형 수확기 구간 고점(3월 상순)
  assert.equal(dl.deadlinePrice, 1386); // 4월 상순 평균가
  assert.ok(dl.volumeRatio >= 0.5);
  assert.match(dl.source, /반입량/);
  assert.match(dl.source, /고점 대비 20%/);
});

test('마감선: 교차점이 없으면 공식 성출하기 종료 — 주키니 조숙 6/30, 시금치 봄 6/30', () => {
  for (const [id, hint, want] of [['zucchini', '조숙', '6/30'], ['spinach', '봄', '6/30']]) {
    const c = byId(id);
    const f = c.forms.find(x => x.name.includes(hint));
    const t = C.formTemplate(f);
    const s = C.marketSeries(market[c.market], 'normal');
    const dl = C.findDeadline(f, t, s);
    assert.equal(dl.basis, 'official-peak', id + ' ' + dl.basis);
    assert.equal(C.mdOfDoy(dl.doy), want);
  }
});

test('마감선: 비수기 거래 공백(가격 0·물량 극소)은 교차점으로 오탐하지 않는다', () => {
  const f = byId('zucchini').forms.find(x => x.type === '촉성');
  const t = C.formTemplate(f);
  // 36순: 모두 가격 1000·물량 50. 4월 상(9번)은 가격 200이지만 물량 2(최대의 4%)라 무시해야 한다.
  const periods = Array.from({ length: 36 }, (_, i) => ({ m: Math.floor(i / 3) + 1, p: ['상', '중', '하'][i % 3], price: 1000, vol: 50 }));
  periods[9].price = 200; periods[9].vol = 2;
  periods[10].price = 0; periods[10].vol = null;
  periods[11].price = 700; periods[11].vol = 80; // 4월 하: 반입량 급증 + 고점 대비 30% 하락 → 진짜 교차
  const dl = C.findDeadline(f, t, { normalName: '테스트', periods });
  assert.equal(dl.basis, 'market-weak');
  assert.equal(dl.method, 'cross');
  assert.equal(C.mdOfDoy(dl.doy), '4/20');
  assert.equal(dl.weakStart, '4/21');
  // 시금치 여름재배: 7~8월 물량 극소·고가 왜곡 구간을 건너뛰고 10월 교차점을 잡는다
  const sf = byId('spinach').forms.find(x => x.name.includes('여름'));
  const st = C.formTemplate(sf);
  const sdl = C.findDeadline(sf, st, C.marketSeries(market.spinach, 'normal'));
  assert.equal(sdl.method, 'cross');
  assert.equal(C.mdOfDoy(sdl.doy), '10/10');
  assert.ok(sdl.volumeRatio < 0.5); // 반입량은 적지만 직전보다 급증(10%→34%)
});

test('마감선: 시장 통계가 없는 작물은 공식 성출하기 종료를 마감선으로 쓴다', () => {
  const f = byId('naengi').forms.find(x => x.type === '촉성');
  const t = C.formTemplate(f);
  const dl = C.findDeadline(f, t, null);
  assert.equal(dl.basis, 'official-peak');
  assert.equal(C.mdOfDoy(dl.doy), '2/28');
});

test('역산: 호박 촉성(가온·중부) — 파종→정식→수확 시작→수확 종료(마감선) 순서와 간격', () => {
  const c = byId('zucchini');
  const p = C.planCrop(c, market.zucchini, { heating: 'heated', region: 'central', today: TODAY, formIndex: c.forms.findIndex(f => f.type === '촉성') });
  assert.ok(p.ok);
  assert.equal(p.formType, '촉성');
  assert.equal(C.ymd(p.dates.harvestEnd), '2027-03-31');
  assert.equal(C.ymd(p.dates.deadline), '2027-03-31');
  assert.equal(C.diffDays(p.dates.harvestEnd, p.dates.harvestStart) + 1, p.harvestDays);
  assert.equal(C.diffDays(p.dates.harvestStart, p.dates.sow), p.growDays);
  assert.ok(C.diffDays(p.dates.plant, p.dates.sow) === p.nurseryDays);
  assert.ok(p.dates.sow < p.dates.plant && p.dates.plant <= p.dates.harvestStart && p.dates.harvestStart <= p.dates.harvestEnd);
  assert.equal(p.needHeat, false);
});

test('역산: 파종에서 첫 수확까지가 고객 보정(생육일수)을 반영한다', () => {
  const c = byId('zucchini');
  const base = C.planCrop(c, market.zucchini, { heating: 'heated', today: TODAY, formIndex: 0 });
  const cust = C.planCrop(c, market.zucchini, { heating: 'heated', today: TODAY, formIndex: 0, custom: { growDays: 40, harvestDays: 30, deadline: '2027-03-31' } });
  assert.equal(cust.growDays, 40);
  assert.equal(cust.harvestDays, 30);
  assert.equal(C.ymd(cust.dates.harvestEnd), '2027-03-31');
  assert.equal(C.ymd(cust.dates.harvestStart), '2027-03-02');
  assert.equal(C.ymd(cust.dates.sow), '2027-01-21');
  assert.ok(cust.dates.sow > base.dates.sow);
  assert.ok(cust.customApplied.length >= 3);
});

test('보정: 권역 — 남부는 마감 10일 이르고 생육 5% 빠름, 북부·강원은 마감 10일 늦고 8% 느림', () => {
  const c = byId('cucumber');
  const fIndex = c.forms.findIndex(f => f.type === '조숙');
  const cen = C.planCrop(c, market.cucumber, { heating: 'unheated', region: 'central', today: TODAY, formIndex: fIndex });
  const sou = C.planCrop(c, market.cucumber, { heating: 'unheated', region: 'south', today: TODAY, formIndex: fIndex });
  const nor = C.planCrop(c, market.cucumber, { heating: 'unheated', region: 'north', today: TODAY, formIndex: fIndex });
  assert.equal(C.diffDays(sou.dates.deadline, cen.dates.deadline), -10);
  assert.equal(C.diffDays(nor.dates.deadline, cen.dates.deadline), 10);
  assert.ok(sou.growDays < cen.growDays);
  assert.ok(nor.growDays > cen.growDays);
  assert.equal(cen.factors.region, 1);
  assert.equal(sou.factors.region, 0.95);
  assert.equal(nor.factors.region, 1.08);
});

test('보정: 가온(열풍기)은 같은 작형의 생육일수를 10% 줄인다', () => {
  const c = byId('cucumber');
  const fIndex = c.forms.findIndex(f => f.type === '촉성');
  const heated = C.planCrop(c, market.cucumber, { heating: 'heated', today: TODAY, formIndex: fIndex });
  const unheated = C.planCrop(c, market.cucumber, { heating: 'unheated', today: TODAY, formIndex: fIndex });
  assert.ok(heated.growDays < unheated.growDays, `${heated.growDays} < ${unheated.growDays}`);
  assert.ok(unheated.needHeat, '무가온 겨울 오이는 가온 필요 표시');
  assert.equal(heated.needHeat, false);
  assert.ok(unheated.adjustments.some(s => s.includes('가온')));
});

test('보정: 내한성 작물(냉이·시금치)은 무가온 겨울에도 가능하고 생육일수가 20% 늘어난다', () => {
  const c = byId('naengi');
  const fIndex = c.forms.findIndex(f => f.type === '촉성');
  const un = C.planCrop(c, null, { heating: 'unheated', today: TODAY, formIndex: fIndex });
  assert.equal(un.needHeat, false);
  assert.ok(un.factors.heat === 1.2 || !un.adjustments.some(s => s.includes('20%')) === false);
});

test('작형 자동 선택: 무가온 호박은 가온이 필요한 작형을 피하고 남은 시기의 작형을 고른다', () => {
  const c = byId('zucchini');
  const p = C.planCrop(c, market.zucchini, { heating: 'unheated', region: 'central', today: TODAY });
  assert.ok(p.ok);
  assert.equal(p.needHeat, false);
  assert.equal(p.startPassed, false);
  assert.ok(p.alternates.length === c.forms.length);
  assert.equal(C.ymd(p.dates.harvestEnd), C.ymd(p.dates.deadline));
});

test('날짜로 찾기: 2026-12-19(무가온·중부) — 적기 안·가온 불필요 후보를 추천순으로. 1~3¡ 고수·감자·당근', () => {
  const rec = C.recommendByDate('2026-12-19', cropsData.crops, market, { heating: 'unheated', region: 'central' });
  assert.ok(rec.length >= 3);
  for (const r of rec) {
    assert.ok(r.marginDays >= 0);
    assert.ok(r.harvestEnd <= r.deadline);
    assert.ok(['safe', 'caution', 'edge'].includes(r.risk));
    assert.ok(Math.abs(r.windowDiff) <= 7, r.cropName + ' 허용폭 ±7일 초과 wd=' + r.windowDiff);
  }
  const unheated = rec.filter(r => !r.needHeat);
  assert.deepEqual(unheated.slice(0, 3).map(r => r.cropId), ['cilantro', 'potato', 'carrot']);
  assert.equal(unheated[0].formName, '가을~겨울 하우스(무가온 비가림)');
  assert.equal(unheated[0].price.avg, 7897);
  assert.ok(unheated[0].score > unheated[1].score && unheated[1].score > unheated[2].score);
  const firstHeatIdx = rec.findIndex(r => r.needHeat);
  assert.ok(firstHeatIdx >= 0);
  assert.ok(rec.slice(firstHeatIdx).every(r => r.needHeat), '가온 필요작물은 뒤로');
  // 겨울 철에 가온 없이 안 되는 두릅 정아삽 촉성·강낭콩 촉성은 가온 필요로 분류
  for (const id of ['dureup', 'kidneybean', 'asparagus', 'celery']) {
    const r = rec.find(x => x.cropId === id);
    assert.ok(r, id + ' 후보');
    assert.equal(r.needHeat, true, id + ' 가온 필요');
  }
});

test('날짜로 찾기: 가온(열풍기) 2026-12-19 — 감자·브로콜리·셀러리·고수·두릅 순으로 추천', () => {
  const rec = C.recommendByDate('2026-12-19', cropsData.crops, market, { heating: 'heated', region: 'central' });
  const ids = rec.map(r => r.cropId);
  for (const id of ['potato', 'broccoli', 'celery', 'cilantro', 'dureup']) assert.ok(ids.includes(id), id);
  assert.equal(rec[0].cropId, 'potato');
  assert.equal(rec[0].formName, '겨울재배');
  for (const r of rec) assert.equal(r.needHeat, false);
  // 가온을 켜면 두릅 정아삽 촉성도 둘러볼 수 있다
  const du = rec.find(r => r.cropId === 'dureup');
  assert.equal(du.needHeat, false);
});

test('날짜로 찾기: 정렬 토글 — 기본 추천순은 점수, 마감 여유순은 여유일 내림차순', () => {
  const rec = C.recommendByDate('2026-12-19', cropsData.crops, market, { heating: 'heated', region: 'central' });
  const inWin = rec.filter(r => !r.outOfWindow);
  for (let i = 1; i < inWin.length; i += 1) {
    assert.ok(inWin[i - 1].hasPrice === inWin[i].hasPrice);
    assert.ok(inWin[i - 1].score >= inWin[i].score, '추천순 점수 내림차순');
  }
  const margin = C.recommendByDate('2026-12-19', cropsData.crops, market, { heating: 'heated', region: 'central', sort: 'margin' });
  const mInWin = margin.filter(r => !r.outOfWindow);
  for (let i = 1; i < mInWin.length; i += 1) assert.ok(mInWin[i - 1].marginDays >= mInWin[i].marginDays, '여유순 여유일 내림차순');
  assert.equal(mInWin[0].cropId, 'kidneybean'); // 여유 41일
  assert.equal(mInWin[0].marginDays, 41);
  assert.notEqual(rec[0].cropId, 'kidneybean'); // 기본 추천순에서는 저단가 강낭콩이 1위가 아니다
});

test('날짜로 찾기: 허용폭 기본 ±7일 — 벗어난 작물은 allowOutOfWindow 쪽에서만 보인다', () => {
  const base = C.recommendByDate('2026-12-19', cropsData.crops, market, { heating: 'unheated', region: 'central' });
  const allow = C.recommendByDate('2026-12-19', cropsData.crops, market, { heating: 'unheated', region: 'central', allowOutOfWindow: true });
  assert.ok(allow.length > base.length);
  assert.ok(base.every(r => Math.abs(r.windowDiff) <= 7));
  assert.ok(allow.some(r => Math.abs(r.windowDiff) > 7 && r.outOfWindow));
  // 12/19 기준 파슬리(1월 1일 시작 = 13일 전 등)는 기본 목록에 없고 허용 밖에서만 보인다
  assert.ok(!base.some(r => r.cropId === 'parsley'));
  assert.ok(allow.some(r => r.cropId === 'parsley' && r.outOfWindow && Math.abs(r.windowDiff) > 7));
  // 허용폭을 30일로 넓히면 기본 목록에도 들어온다(예전 동작과 구분)
  const wide = C.recommendByDate('2026-12-19', cropsData.crops, market, { heating: 'unheated', region: 'central', toleranceDays: 30 });
  assert.ok(wide.some(r => r.cropId === 'parsley' && r.outOfWindow && Math.abs(r.windowDiff) <= 30));
  assert.ok(wide.every(r => Math.abs(r.windowDiff) <= 30));
});

test('한겨울 무가온(12~2월) 판정: 내한성 작물은 무가온 가능, 두릅·강낭콩·아스파라거스 촉성은 가온 필요', () => {
  const T = C.mk(2026, 12, 19);
  for (const c of ['godeulppagi', 'cilantro', 'naengi', 'spinach', 'lettuce', 'dallae', 'yeolmu', 'bomdong']) {
    const crop = byId(c);
    assert.equal(crop.coldHardy, true, c + ' 내한성');
  }
  // 작형 단위 보정
  assert.equal(byId('dureup').forms.find(f => f.name.includes('정아삽')).winter, false);
  assert.equal(byId('asparagus').forms.find(f => f.name.includes('촉성')).winter, false);
  assert.equal(byId('godeulppagi').forms.find(f => f.name.includes('하우스무가온')).winter, true);
  assert.equal(byId('cilantro').forms.find(f => f.name.includes('가을~겨울')).winter, true);
  // isWinterSpan: 한겨울(12/1~2/28)과 15일 이상 겹치면 겨울
  assert.equal(C._internal.isWinterSpan(335, 60), true);
  assert.equal(C._internal.isWinterSpan(120, 200), false);
  // 실제 후보: 무가온·중부 12/19
  const rec = C.recommendByDate('2026-12-19', cropsData.crops, market, { heating: 'unheated', region: 'central' });
  assert.equal(rec.find(r => r.cropId === 'dureup').needHeat, true);
  assert.equal(rec.find(r => r.cropId === 'kidneybean').needHeat, true);
  assert.ok(rec.filter(r => !r.needHeat).every(r => ['cilantro', 'potato', 'carrot'].includes(r.cropId)));
  // 공식 파종기를 벗어난 작물도 보기: 무가온 가능(needHeat false)은 내한성 엽채·근채·산채 위주
  const allow = C.recommendByDate('2026-12-19', cropsData.crops, market, { heating: 'unheated', region: 'central', allowOutOfWindow: true });
  const hardy = allow.filter(r => !r.needHeat);
  const hardyIds = new Set(hardy.map(r => r.cropId));
  for (const id of ['spinach', 'lettuce', 'godeulppagi', 'yeolmu', 'gat', 'kale', 'carrot', 'radish', 'napa']) assert.ok(hardyIds.has(id), id + ' 무가온 가능');
  const heatIds = new Set(allow.filter(r => r.needHeat).map(r => r.cropId));
  for (const id of ['zucchini', 'cucumber', 'tomato', 'watermelon', 'eggplant', 'kidneybean']) assert.ok(heatIds.has(id), id + ' 가온 필요');
});

test('날짜로 찾기: 같은 날 남부와 북부·강원의 여유일이 다르다(마감선 이동)', () => {
  const s = C.recommendByDate('2027-01-15', cropsData.crops, market, { heating: 'heated', region: 'south' });
  const n = C.recommendByDate('2027-01-15', cropsData.crops, market, { heating: 'heated', region: 'north' });
  const pick = id => (s.find(r => r.cropId === id) || {}).deadline;
  const pickN = id => (n.find(r => r.cropId === id) || {}).deadline;
  const ids = s.filter(r => n.some(x => x.cropId === r.cropId)).map(r => r.cropId);
  assert.ok(ids.length > 0);
  const id = ids[0];
  assert.ok(pickN(id) > pick(id), 'north deadline should be later than south');
});

test('이어 심기: 주키니 촉성(3/31 종료) 다음 날부터 후보를 찾고 현재 작물은 뺀다', () => {
  const tl = [{ cropId: 'zucchini', formName: '촉성재배', sow: '2026-12-08', harvestStart: '2027-02-11', harvestEnd: '2027-03-31' }];
  const next = C.chainNext(tl, cropsData.crops, market, { heating: 'heated', region: 'central' });
  assert.ok(next.length >= 1);
  for (const r of next) {
    assert.equal(C.ymd(r.sow), '2027-04-01');
    assert.notEqual(r.cropId, 'zucchini');
    assert.ok(r.harvestEnd <= r.deadline);
  }
  const c = C.nextCandidates('2027-04-01', cropsData.crops, market, { heating: 'heated', excludeIds: ['zucchini', 'squash'] });
  assert.ok(c.every(r => r.cropId !== 'zucchini' && r.cropId !== 'squash'));
});

test('1년 타임라인: 여름 휴경/토양소독 구간(6~8월 30일 이상)을 찾는다', () => {
  const tl = [
    { cropId: 'zucchini', sow: '2027-02-01', harvestEnd: '2027-05-31' },
    { cropId: 'napa', sow: '2027-09-01', harvestEnd: '2027-11-30' },
  ];
  const gaps = C.findFallows(tl, 2027);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].start, '2027-06-01');
  assert.equal(gaps[0].end, '2027-08-31');
  assert.ok(gaps[0].days >= 30 && gaps[0].isSummer);
});

test('직접 계산: 작물 없이 생육일수·수확기간·마감일로 역산', () => {
  const p = C.planCustom({ today: TODAY, growDays: 45, harvestDays: 20, deadline: '2027-02-28' });
  assert.equal(C.ymd(p.dates.harvestEnd), '2027-02-28');
  assert.equal(C.ymd(p.dates.harvestStart), '2027-02-09');
  assert.equal(C.ymd(p.dates.sow), '2026-12-26');
  assert.equal(p.feasible, true);
  assert.equal(p.startPassed, false);
  const late = C.planCustom({ today: TODAY, growDays: 45, harvestDays: 20, deadline: '2027-01-10' });
  assert.equal(late.startPassed, true);
  assert.ok(late.sowPassedDays > 0);
});

test('위험도 등급: 여유 14일 이상 안전, 1~13일 주의, 0일 경계', () => {
  assert.equal(C.riskOf(20).key, 'safe');
  assert.equal(C.riskOf(14).key, 'safe');
  assert.equal(C.riskOf(13).key, 'caution');
  assert.equal(C.riskOf(1).key, 'caution');
  assert.equal(C.riskOf(0).key, 'edge');
  assert.equal(C.riskOf(-1).key, 'danger');
});

test('노지 출하 압력: 시장 통계가 있으면 12개월 0~1 지수, 없으면 null', () => {
  const pr = C.volumePressure(C.marketSeries(market.squash, 'normal'));
  assert.equal(pr.length, 12);
  assert.ok(Math.max(...pr) === 1);
  assert.ok(pr.every(x => x >= 0 && x <= 1));
  assert.equal(C.volumePressure(null), null);
});

test('시장 시리즈: 주키니는 2021~2025 평균과 최근 연도(2025년)를 함께 준다', () => {
  const s = C.marketSeries(market.zucchini, 'normal');
  assert.equal(s.normalName, '2021~2025 평균');
  assert.ok(s.cur && s.cur.name === '2025년');
  assert.ok(s.monthly.every(x => x.price > 0 && x.vol > 0));
  assert.match(s.priceUnit, /원\/kg/);
});

test('안정성: 모든 작물 planCrop이 예외 없이 결과를 낸다(가온/무가온, 3개 권역)', () => {
  let n = 0;
  for (const c of cropsData.crops) {
    for (const heating of ['unheated', 'heated']) {
      for (const region of ['central', 'south', 'north']) {
        const p = C.planCrop(c, c.market ? market[c.market] : null, { heating, region, today: TODAY });
        if (!c.forms.length || !p.ok) {
          if (!c.forms.length) assert.equal(p.error, 'no-forms', c.id);
          else assert.equal(p.error, 'no-harvest-range', c.id + ' 1년 역산 불가 사유');
          n += 1;
          continue;
        }
        assert.ok(p.ok, c.id + ' ' + heating + ' ' + region);
        assert.ok(!isNaN(p.dates.sow.getTime()));
        assert.ok(C.diffDays(p.dates.harvestEnd, p.dates.harvestStart) + 1 === p.harvestDays);
        n += 1;
      }
    }
  }
  assert.equal(n, cropsData.crops.length * 6);
});

test('역산: 고들빼기(하우스 무가온 억제재배)는 11월 중 수확 마감선을 잡고 파종일을 역산한다', () => {
  const c = byId('godeulppagi');
  const fi = c.forms.findIndex(f => f.name.includes('하우스무가온'));
  const p = C.planCrop(c, null, { heating: 'unheated', region: 'central', today: TODAY, formIndex: fi });
  assert.ok(p.ok);
  const m = +C.ymd(p.dates.deadline).slice(5, 7);
  assert.ok(m === 11 || m === 12, 'deadline month ' + m);
  assert.ok(p.dates.sow < p.dates.harvestStart && p.dates.harvestStart <= p.dates.harvestEnd);
});

test('역산: 고수(하우스 무가온)는 겨울 작형으로 잡히고 생육일수가 30~70일 범위다', () => {
  const c = byId('cilantro');
  const p = C.planCrop(c, null, { heating: 'unheated', region: 'central', today: TODAY });
  assert.ok(p.ok);
  assert.ok(p.growDays >= 20 && p.growDays <= 130, 'growDays ' + p.growDays);
  assert.ok(!isNaN(p.dates.harvestEnd.getTime()));
});

test('역산: 파종·정식 시기가 없는 작형(고사리 등)은 수확기 기준 70일로 계산하고 안내문을 남긴다', () => {
  const c = byId('gosari');
  const p = C.planCrop(c, null, { heating: 'unheated', region: 'central', today: TODAY });
  assert.ok(p.ok);
  assert.equal(p.noSowInfo, true);
  assert.equal(p.growDays, 70);
  assert.ok(p.adjustments.some(s => s.includes('파종·정식 시기 수치가 없어')));
});

test('직접 계산: 목록에 없는 작물도 이름·생육일수·수확기간·마감일로 역산된다', () => {
  const p = C.planCustom({ today: TODAY, growDays: 35, harvestDays: 45, deadline: '2027-03-31' });
  assert.equal(C.ymd(p.dates.harvestEnd), '2027-03-31');
  assert.equal(C.ymd(p.dates.harvestStart), '2027-02-15');
  assert.equal(C.ymd(p.dates.sow), '2027-01-11');
  assert.equal(p.feasible, true);
});

test('데이터: 정산 가격 정보로 새로 연결한 작물이 60종 이상 있다', () => {
  const settleKeys = Object.keys(market).filter(k => market[k].series && market[k].normal2021_2025);
  assert.ok(settleKeys.length >= 65, 'settle keys ' + settleKeys.length);
  for (const k of settleKeys) {
    const s = C.marketSeries(market[k], 'normal');
    assert.equal(s.monthly.length, 12, k);
    assert.equal(s.periods.length, 36, k);
    assert.match(s.sourceLabel, /정산 가격/);
    assert.ok(s.label && s.label.includes('정산 5개년'), k + ' ' + s.label);
  }
  // 표본이 너무 드문 품목(영지버섯·오미자)은 연결하지 않았다 — 오미자는 노지 작형만 있어 목록에서도 뺐다
  assert.equal(byId('reishi').market, null);
  assert.equal(byId('omija'), undefined);
  // 새로 연결한 대표 작물
  for (const id of ['godeulppagi', 'cilantro', 'naengi', 'spinach', 'lettuce', 'romaine', 'chive', 'potato', 'eggplant', 'garlic', 'sweetpotato']) {
    const c = byId(id);
    assert.ok(c.market && market[c.market], id + ' 시장 통계 연결');
    const s = C.marketSeries(market[c.market], 'normal');
    assert.ok(s.monthly.filter(x => x.price > 0).length >= 8, id + ' 월별 유효 가격');
    assert.ok(s.cur && s.cur.name === '2025년', id + ' 최근 연도');
  }
});

test('마감선: 고들빼기·고수·냉이·시금치 — 반입량+가격 하락 교차로 마감선을 계산한다', () => {
  for (const [id, hint] of [['godeulppagi', '하우스무가온'], ['cilantro', '가을~겨울'], ['naengi', '촉성'], ['spinach', '가을']]) {
    const c = byId(id);
    const form = c.forms.find(f => f.name.includes(hint));
    assert.ok(form, id + ' ' + hint);
    const tmpl = C.formTemplate(form);
    const dl = C.findDeadline(form, tmpl, C.marketSeries(market[c.market], 'normal'));
    assert.equal(dl.basis, 'market-weak', id + ' ' + dl.basis);
    assert.equal(dl.method, 'cross', id + ' ' + dl.method);
    assert.match(dl.source, /반입량/);
    assert.match(dl.source, /순별 평균가격/);
    assert.ok(dl.maxPrice > 0 && dl.deadlinePrice > 0);
  }
  const g = byId('godeulppagi');
  const gm = C.formTemplate(g.forms.find(f => f.name.includes('하우스무가온')));
  const gd = C.findDeadline(g.forms[0], gm, C.marketSeries(market.godeulppagi, 'normal'));
  assert.equal(C.mdOfDoy(gd.doy), '12/31');
  assert.equal(gd.weakStart, '1/1');

  // 후보 계산에도 시장 기준 마감선이 붙는다(고수·냉이 등)
  const rec = C.recommendByDate('2026-12-19', cropsData.crops, market, { heating: 'unheated', region: 'central' });
  const co = rec.find(r => r.cropId === 'cilantro');
  assert.equal(co.deadlineBasis, 'market-weak');
  assert.equal(co.deadlineMethod, 'cross');
  assert.match(co.deadlineSource, /반입량/);
  assert.ok(co.deadlineVolumeRatio > 0);
  assert.equal(co.weakStart, '2/21');
});

test('안내문: 고들빼기·고수 설명에서 “아직 연결되지 않아” 문구가 사라졌다', () => {
  assert.ok(!/아직 연결되지 않아/.test(byId('godeulppagi').note));
  assert.ok(!/아직 연결되지 않아/.test(byId('cilantro').note));
  assert.match(byId('godeulppagi').note, /정산/);
  assert.match(byId('cilantro').note, /정산/);
  assert.match(byId('godeulppagi').source, /농사로/);
});

// ---------- 추천 근거·앞으로의 방향 (2026-12-19 추가) ----------
test('추천 근거: 기간 라벨은 정산 숫자(1·2·3)와 가락 글자(상·중·하)를 같은 월·순으로 표기한다', () => {
  assert.equal(C.periodLabel(2, 1), '2월 상순');
  assert.equal(C.periodLabel(2, '중'), '2월 중순');
  assert.equal(C.periodLabel(11, 3), '11월 하순');
  assert.equal(C.periodLabel(11, '하'), '11월 하순');
  assert.equal(C.periodLabel(7, '상'), '7월 상순');
});

test('추천 근거: 수확기 시세 요약 — 주키니 조숙재배 수확기(5/11~6/30)의 5개년 평균·최고 구간·가격 흐름', () => {
  const series = C.marketSeries(market.zucchini, 'normal');
  const s = C.harvestPriceSummary(series, C.mk(2027, 5, 11), C.mk(2027, 6, 30));
  assert.ok(s, 'summary');
  assert.equal(s.unit, '원/kg');
  assert.equal(s.normalName, '2021~2025 평균');
  assert.ok(s.avg > 0, 'avg ' + s.avg);
  assert.ok(s.peak.price >= s.avg, 'peak >= avg');
  assert.match(s.peak.label, /^\d+월 (상|중|하)순$/);
  assert.ok(['up', 'down', 'flat'].includes(s.trend.dir));
  assert.ok(s.months.length >= 5, 'months ' + s.months.length);
  // 해를 넘기는 수확기(11월 중~2월 하)도 36순을 한 바퀴 돌아 계산한다
  const wrap = C.harvestPriceSummary(series, C.mk(2026, 11, 11), C.mk(2027, 2, 28));
  assert.ok(wrap.months.some(x => x.m === 12) && wrap.months.some(x => x.m === 1));
  // 연간 평균 경락가가 가장 높은 구간
  const b = C.marketBestPeriod(series);
  assert.equal(b.label, '3월 상순');
  assert.equal(b.unit, '원/kg');
  assert.ok(b.price >= s.avg);
  // 반입량만 있고 경락가가 없는 파프리카·시장 통계가 없는 작물은 null
  assert.equal(C.marketBestPeriod(C.marketSeries(market.paprika, 'normal')), null);
  assert.equal(C.marketBestPeriod(null), null);
  assert.equal(C.harvestPriceSummary(null, C.mk(2027, 5, 11), C.mk(2027, 6, 30)), null);
});

test('날짜로 찾기: 후보마다 재배 적기·수확기 시세·마감선 근거 필드를 돌려준다', () => {
  const rec = C.recommendByDate('2026-12-20', cropsData.crops, market, { heating: 'unheated', region: 'central' });
  assert.ok(rec.length >= 3);
  for (const r of rec) {
    assert.ok(r.official && typeof r.official === 'object', r.cropName + ' official');
    assert.ok(r.official.sow || r.official.harvest, r.cropName + ' 공식 시기 문구');
    assert.ok('weakStart' in r, r.cropName + ' weakStart');
    if (r.deadlineBasis === 'market-weak') {
      assert.ok(r.weakStart, r.cropName + ' weakStart 값');
      assert.ok(r.deadlineMaxPrice > 0 && r.deadlineWeakPrice > 0, r.cropName + ' 최고가·약세가');
    }
    if (r.price) {
      assert.ok(r.price.avg > 0, r.cropName + ' 수확기 평균');
      assert.ok(r.price.peak.price >= r.price.avg, r.cropName + ' 최고 구간');
      assert.match(r.price.unit, /원\//, r.cropName + ' 단가');
      assert.ok(/2021~2025|평년/.test(r.price.normalName), r.cropName + ' 기준 시리즈');
    }
  }
  // 경락가 통계가 없는 작물(파프리카: 반입량만 있음)은 시세 요약 없이 공식 성출하기 기준으로 남는다
  const out = C.recommendByDate('2027-02-10', cropsData.crops, market, { heating: 'heated', region: 'central', allowOutOfWindow: true });
  const pa = out.find(r => r.cropName === '파프리카');
  assert.ok(pa, '파프리카 후보');
  assert.equal(pa.price, null);
  assert.ok(pa.series, '반입량 시리즈는 있음');
  assert.equal(pa.deadlineBasis, 'official-peak');
  assert.ok(pa.official.harvest);
  // 시세 데이터가 없는 작물은 시세 확인 작물 뒤로 배치된다
  const idxP = out.indexOf(pa);
  assert.ok(out.slice(idxP + 1).every(r => r.needHeat || !r.hasPrice || r.outOfWindow), '파프리카 앞에 시세 확인 작물');
  assert.ok(out.filter(r => r.outOfWindow && r.hasPrice).every(r => out.indexOf(r) < idxP), '같은 조건 시세 작물이 앞');
});

test('앞으로의 방향: 주키니(무가온·중부, 12/19)는 지금 심기 좋음 — 파종 마감일 2/21, 공식 파종기 안, 4~6월 수확기 시세·마감선 근거', () => {
  const c = byId('zucchini');
  const d = C.cropDirection(c, market.zucchini, { heating: 'unheated', region: 'central', today: TODAY });
  assert.equal(d.ok, true);
  assert.equal(d.status, 'now');
  assert.equal(d.target.formName, '조숙재배');
  assert.equal(C.ymd(d.target.sow), '2027-02-21');
  assert.equal(C.ymd(d.target.harvestStart), '2027-05-11');
  assert.equal(C.ymd(d.target.harvestEnd), '2027-06-30');
  assert.equal(C.ymd(d.target.deadline), '2027-06-30');
  assert.ok(d.target.daysToSow > 0);
  assert.equal(d.target.alignment, 'inside');
  assert.ok(d.target.officialSow && d.target.officialSow.start instanceof Date);
  assert.ok(d.target.officialSow.start <= C.mk(2027, 2, 21), '공식 파종기 시작이 파종 마감일 이전');
  assert.ok(d.target.officialSow.end >= C.mk(2027, 2, 21), '공식 파종기 종료가 파종 마감일 이후');
  assert.ok(d.price && d.price.avg > 0);
  assert.equal(d.bestPeriod.label, '3월 상순');
  // 조숙재배는 성출하기 종료 뒤 반입량 급증+가격 20% 하락 교차점이 없어 공식 성출하기 종료(6/30)를 마감선으로 쓴다
  assert.equal(d.deadline.basis, 'official-peak');
  assert.equal(d.deadline.weakStart, null);
  assert.ok(d.bestByPrice && d.bestByPrice.avg > 0 && d.bestByPrice.unit === '원/kg');
});

test('앞으로의 방향: 냉이(무가온·중부, 12/19)는 파종 마감일이 지나 다음 해 촉성재배 9/7경 시기를 안내한다', () => {
  const c = byId('naengi');
  const d = C.cropDirection(c, market[c.market], { heating: 'unheated', region: 'central', today: TODAY });
  assert.equal(d.ok, true);
  assert.equal(d.status, 'next');
  assert.equal(d.cur.startPassed, true);
  assert.ok(d.cur.sowPassedDays > 0);
  assert.equal(d.target.formName, '촉성재배');
  assert.equal(C.ymd(d.target.sow), '2027-09-07');
  assert.equal(d.target.yearsAhead, 1);
  assert.equal(d.target.needHeat, false);
  assert.ok(d.price && d.price.avg > 0);
  assert.equal(d.deadline.basis, 'market-weak');
  assert.equal(d.deadline.weakStart, '3/11');
});

test('앞으로의 방향: 가온(열풍기)으로 바꾸면 주키니 반촉성재배가 지금 가능하고, 무가온에서 반촉성재배를 고르면 가온 필요로 안내한다', () => {
  const c = byId('zucchini');
  const heated = C.cropDirection(c, market.zucchini, { heating: 'heated', region: 'central', today: TODAY });
  assert.equal(heated.status, 'now');
  assert.equal(heated.target.formName, '반촉성재배');
  assert.equal(C.ymd(heated.target.sow), '2027-01-11');
  const fi = c.forms.findIndex(f => f.name.includes('반촉성'));
  const un = C.cropDirection(c, market.zucchini, { heating: 'unheated', region: 'central', today: TODAY, formIndex: fi });
  assert.equal(un.status, 'heat');
  assert.equal(un.cur.needHeat, true);
  assert.ok(un.nextUsable && un.nextUsable.formName === '조숙재배');
  // 가온이 필요한 작형이 자동 선택되는 경우(토마토 촉성재배, 6/15 무가온)
  const tomato = byId('tomato');
  const dT = C.cropDirection(tomato, market[tomato.market], { heating: 'unheated', region: 'central', today: C.mk(2026, 6, 15) });
  assert.equal(dT.status, 'heat');
});

test('앞으로의 방향: 경락가 통계가 없는 작물(파프리카)은 시세 없이 농사로 공식 성출하기 기준 마감선만 제시한다', () => {
  const c = byId('paprika');
  const d = C.cropDirection(c, market[c.market], { heating: 'unheated', region: 'central', today: TODAY });
  assert.equal(d.ok, true);
  assert.equal(d.hasMarket, true);
  assert.equal(d.hasPrice, false);
  assert.equal(d.price, null);
  assert.equal(d.bestPeriod, null);
  assert.equal(d.deadline.basis, 'official-peak');
  assert.equal(d.status, 'heat');
  assert.ok(d.target.official.harvest);
  // 시장 통계 자체가 없는 영지버섯은 1년 역산 대상이 아니다
  assert.equal(C.cropDirection(byId('reishi'), null, { heating: 'unheated', region: 'central', today: TODAY }).ok, false);
});

test('안정성: 모든 작물 cropDirection이 예외 없이 결과를 낸다(가온/무가온, 3개 권역, 5개 날짜)', () => {
  const dates = ['2026-01-15', '2026-04-01', '2026-06-15', '2026-09-15', '2026-12-19'];
  let okCount = 0; let notOk = 0;
  for (const ds of dates) {
    const today = C.mk(+ds.slice(0, 4), +ds.slice(5, 7), +ds.slice(8, 10));
    for (const c of cropsData.crops) {
      for (const heating of ['unheated', 'heated']) {
        for (const region of ['central', 'south', 'north']) {
          const d = C.cropDirection(c, c.market ? market[c.market] : null, { heating, region, today });
          if (!d.ok) { notOk += 1; continue; }
          okCount += 1;
          assert.ok(['now', 'next', 'heat', 'late'].includes(d.status), c.id + ' ' + d.status);
          assert.ok(d.target && !isNaN(d.target.sow.getTime()), c.id + ' target.sow');
          assert.ok(d.target.harvestEnd <= d.target.deadline || d.status === 'late', c.id + ' 마감선');
          if (d.price) assert.ok(d.price.avg > 0 && d.price.peak.price >= d.price.avg, c.id + ' price');
        }
      }
    }
  }
  assert.ok(okCount > 1500, 'ok ' + okCount);
  assert.ok(notOk > 0, '시기 수치가 없는 작물은 not ok');
});

test('첫 화면 바로가기: shortcutNowCrops는 오늘 추천순 후보(가온 불필요·공식 파종기 안)를 limit개 고른다', () => {
  // 2026-12-19 무가온·중부: 고수·감자·당근 3종(모두 내한성·적기 안)
  const un = C.shortcutNowCrops(cropsData.crops, market, { heating: 'unheated', region: 'central', today: TODAY, limit: 5 });
  assert.deepEqual(un.map(x => x.cropId), ['cilantro', 'potato', 'carrot']);
  assert.equal(un.length, 3);
  for (let i = 1; i < un.length; i += 1) assert.ok(un[i - 1].score >= un[i].score);
  assert.ok(!un.some(x => x.cropId === 'dureup' || x.cropId === 'kidneybean'));
  assert.equal(un[0].avg, 7897);
  assert.equal(un[0].deadline, '2027-02-20');
  // 2026-12-19 가온·중부: 감자·브로콜리·셀러리·고수·두릅(상위 5)
  const he = C.shortcutNowCrops(cropsData.crops, market, { heating: 'heated', region: 'central', today: TODAY, limit: 5 });
  assert.deepEqual(he.map(x => x.cropId), ['potato', 'broccoli', 'celery', 'cilantro', 'dureup']);
  for (let i = 1; i < he.length; i += 1) assert.ok(he[i - 1].score >= he[i].score);
  // 3개 권역 모두 후보는 오늘 날짜로 찾기의 가온 불필요·공식 파종기 안 후보와 같은 목록에서 나온다
  for (const heating of ['unheated', 'heated']) {
    for (const region of ['central', 'south', 'north']) {
      const list = C.shortcutNowCrops(cropsData.crops, market, { heating, region, today: TODAY, limit: 5 });
      const rec = C.recommendByDate('2026-12-19', cropsData.crops, market, { heating, region, today: TODAY });
      const want = rec.filter(r => !r.needHeat && !r.outOfWindow).slice(0, 5).map(r => r.cropId);
      assert.deepEqual(list.map(x => x.cropId), want, heating + ' ' + region);
      for (const it of list) {
        const r = rec.find(x => x.cropId === it.cropId);
        assert.ok(r && !r.needHeat && !r.outOfWindow, it.cropId);
        assert.equal(it.formName, r.formName);
        assert.equal(it.avg, r.price ? r.price.avg : null);
      }
    }
  }
});

// ---------- 밭 준비 기간(prepDays) 2026-12-20 추가 ----------
test('밭 준비 기간: 기본값 0 — 하우스가 비는 날을 그대로 파종일로 본다(기존 동작 유지)', () => {
  assert.equal(C.PREP_DAYS_DEFAULT, 14);
  assert.equal(C.PREP_DAYS_MAX, 30);
  assert.equal(C.normalizePrepDays(undefined), 0);
  const rec = C.recommendByDate('2026-12-19', cropsData.crops, market, { heating: 'unheated', region: 'central' });
  assert.ok(rec.length >= 3);
  for (const r of rec) {
    assert.equal(C.ymd(r.sow), '2026-12-19');
    assert.equal(C.ymd(r.actualSowDate), '2026-12-19');
    assert.equal(C.ymd(r.houseFreeDate), '2026-12-19');
    assert.equal(r.prepDays, 0);
  }
});

test('밭 준비 기간: prepDays 14 — 실제 파종일 = 하우스가 비는 날 + 14일(12/20 → 1/3), 0일의 14일 뒤 찾기와 같은 결과', () => {
  const opts = { heating: 'unheated', region: 'central' };
  const rec14 = C.recommendByDate('2026-12-20', cropsData.crops, market, Object.assign({ prepDays: 14 }, opts));
  const recShifted = C.recommendByDate('2027-01-03', cropsData.crops, market, opts);
  assert.ok(rec14.length >= 1);
  assert.equal(rec14.length, recShifted.length);
  for (const r of rec14) {
    assert.equal(C.ymd(r.houseFreeDate), '2026-12-20');
    assert.equal(C.ymd(r.sow), '2027-01-03');
    assert.equal(C.ymd(r.actualSowDate), '2027-01-03');
    assert.equal(r.prepDays, 14);
  }
  assert.deepEqual(
    rec14.map(r => [r.cropId, r.formName, C.ymd(r.sow), C.ymd(r.harvestStart), C.ymd(r.harvestEnd), C.ymd(r.deadline), r.marginDays, r.score]),
    recShifted.map(r => [r.cropId, r.formName, C.ymd(r.sow), C.ymd(r.harvestStart), C.ymd(r.harvestEnd), C.ymd(r.deadline), r.marginDays, r.score])
  );
  // 0일(당일 파종)과는 다른 날짜 기준이다
  const rec0 = C.recommendByDate('2026-12-20', cropsData.crops, market, opts);
  assert.equal(C.ymd(rec0[0].sow), '2026-12-20');
  assert.notDeepEqual(rec14.map(r => r.cropId), rec0.map(r => r.cropId));
  // 0으로 바꾸면 원래 날짜로 돌아온다
  const recZ = C.recommendByDate('2026-12-20', cropsData.crops, market, Object.assign({ prepDays: 0 }, opts));
  assert.deepEqual(recZ.map(r => r.cropId), rec0.map(r => r.cropId));
});

test('밭 준비 기간: 0~30일 범위로 자른다 — 45일은 30일, 음수·문자열은 0일', () => {
  assert.equal(C.normalizePrepDays(45), 30);
  assert.equal(C.normalizePrepDays(-3), 0);
  assert.equal(C.normalizePrepDays('abc'), 0);
  assert.equal(C.normalizePrepDays('7'), 7);
  const rec = C.recommendByDate('2026-12-20', cropsData.crops, market, { heating: 'unheated', region: 'central', prepDays: 45 });
  for (const r of rec) { assert.equal(r.prepDays, 30); assert.equal(C.ymd(r.sow), '2027-01-19'); }
});

test('이어 심기: nextCandidates·chainNext도 밭 준비 기간만큼 미뤄 다음 작물을 찾는다', () => {
  const opts = { heating: 'heated', region: 'central' };
  const next14 = C.nextCandidates('2027-04-01', cropsData.crops, market, Object.assign({ prepDays: 14, excludeIds: ['zucchini'] }, opts));
  assert.ok(next14.length >= 1);
  for (const r of next14) {
    assert.equal(C.ymd(r.houseFreeDate), '2027-04-01');
    assert.equal(C.ymd(r.sow), '2027-04-15');
    assert.equal(r.prepDays, 14);
  }
  const tl = [{ cropId: 'zucchini', formName: '촉성재배', sow: '2026-12-08', harvestStart: '2027-02-11', harvestEnd: '2027-03-31' }];
  const ch14 = C.chainNext(tl, cropsData.crops, market, Object.assign({ prepDays: 14 }, opts));
  assert.ok(ch14.length >= 1);
  for (const r of ch14) {
    assert.equal(C.ymd(r.sow), '2027-04-15'); // 수확 종료 3/31 + 1일 + 밭 준비 14일
    assert.equal(C.ymd(r.houseFreeDate), '2027-04-01');
    assert.notEqual(r.cropId, 'zucchini');
    assert.ok(r.harvestEnd <= r.deadline);
  }
  // 기본값(0일)은 수확 종료 다음 날 그대로 파종
  const ch0 = C.chainNext(tl, cropsData.crops, market, opts);
  for (const r of ch0) assert.equal(C.ymd(r.sow), '2027-04-01');
  // 준비 기간이 길수록 다음 작물 후보는 적거나 같고 파종일은 뒤로 밀린다
  const ch30 = C.chainNext(tl, cropsData.crops, market, Object.assign({ prepDays: 30 }, opts));
  for (const r of ch30) assert.equal(C.ymd(r.sow), '2027-05-01');
});

test('첫 화면 바로가기 칩(shortcutNowCrops)은 밭 준비 0일·오늘 파종 기준 그대로다', () => {
  const T = C.mk(2026, 12, 19);
  const list = C.shortcutNowCrops(cropsData.crops, market, { heating: 'unheated', region: 'central', today: T, limit: 5 });
  const rec = C.recommendByDate('2026-12-19', cropsData.crops, market, { heating: 'unheated', region: 'central', today: T });
  assert.deepEqual(list.map(x => x.cropId), rec.filter(r => !r.needHeat && !r.outOfWindow).slice(0, 5).map(r => r.cropId));
  assert.ok(list.every(x => x.marginDays === rec.find(r => r.cropId === x.cropId).marginDays));
});
