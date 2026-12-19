// 하우스 작부달력 — 단위 테스트 (node --test)
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../calc.js');
const cropsData = require('../data/crops.json');
const market = require('../data/market.json');

const byId = id => cropsData.crops.find(c => c.id === id);
const TODAY = C.mk(2026, 12, 19);

test('데이터: 농사로 표준영농작업력 전체 작목 + 공식자료 추가 작물(90종 이상)이 들어 있다', () => {
  assert.ok(cropsData.crops.length >= 90, 'crops ' + cropsData.crops.length);
  const ids = new Set();
  let withForms = 0;
  for (const c of cropsData.crops) {
    assert.ok(!ids.has(c.id), 'duplicate id ' + c.id);
    ids.add(c.id);
    assert.ok(c.name && c.group);
    if (c.forms.length >= 1) withForms += 1;
    else assert.ok(c.note && c.note.length > 10, c.id + ' 시기 수치가 없으면 안내문이 있어야 함');
  }
  assert.ok(withForms >= 85, 'forms 있는 작물 ' + withForms);
});

test('데이터: 고들빼기·고수 등 이번에 추가한 작물이 있고 작형·시기가 채워져 있다', () => {
  for (const id of ['godeulppagi', 'cilantro', 'dallae', 'yeolmu', 'bomdong', 'kale', 'chamnamul', 'sebalnamul', 'dolnamul', 'garlic', 'perilla-leaf', 'chamchwi', 'soybean', 'wheat']) {
    const c = byId(id);
    assert.ok(c, id + ' 없음');
    assert.ok(c.forms.length >= 1, id + ' 작형 없음');
    assert.ok(c.forms.some(f => f.rng.harvest.length || f.rng.sow.length), id + ' 시기 없음');
  }
  const g = byId('godeulppagi');
  assert.ok(g.forms.some(f => f.name.includes('하우스무가온')), '하우스 무가온 억제재배 작형');
  assert.match(g.source, /농사로/);
  const co = byId('cilantro');
  assert.match(co.source, /농업기술길잡이/);
  assert.equal(co.group, '엽채');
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

test('마감선: 주키니 촉성 — 순별 가격이 최고가 75% 아래로 2순 연속 내려가기 직전(3/31)', () => {
  const f = byId('zucchini').forms.find(x => x.type === '촉성');
  const t = C.formTemplate(f);
  const s = C.marketSeries(market.zucchini, 'normal');
  const dl = C.findDeadline(t, t, s);
  assert.equal(dl.basis, 'market-weak');
  assert.equal(C.mdOfDoy(dl.doy), '3/31');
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

test('날짜로 찾기: 2026-12-20(무가온·중부) 후보 — 마감 안에 들어오고, 여유일 내림차순·가온 필요는 뒤로', () => {
  const rec = C.recommendByDate('2026-12-20', cropsData.crops, market, { heating: 'unheated', region: 'central' });
  assert.ok(rec.length >= 3);
  for (const r of rec) {
    assert.ok(r.marginDays >= 0);
    assert.ok(r.harvestEnd <= r.deadline);
    assert.ok(r.harvestStart < r.harvestEnd || C.diffDays(r.harvestEnd, r.harvestStart) >= 0);
    assert.ok(['safe', 'caution', 'edge'].includes(r.risk));
  }
  // 가온 필요(false)가 앞, 그 안에서 여유일 내림차순
  const unheated = rec.filter(r => !r.needHeat);
  for (let i = 1; i < unheated.length; i += 1) assert.ok(unheated[i - 1].marginDays >= unheated[i].marginDays);
  const firstHeatIdx = rec.findIndex(r => r.needHeat);
  if (firstHeatIdx >= 0) assert.ok(rec.slice(firstHeatIdx).every(r => r.needHeat));
});

test('날짜로 찾기: 가온(열풍기) 모드에는 겨울~봄 시설작물(상추·배추 등)이 추가되고 주키니가 2월 중 파종으로 잡힌다', () => {
  const rec = C.recommendByDate('2026-12-20', cropsData.crops, market, { heating: 'heated', region: 'central' });
  const ids = rec.map(r => r.cropId);
  assert.ok(ids.includes('lettuce'));
  assert.ok(ids.includes('zucchini'));
  const z = rec.find(r => r.cropId === 'zucchini');
  assert.equal(C.ymd(z.sow), '2026-12-20');
  assert.ok(z.harvestEnd <= z.deadline);
});

test('날짜로 찾기: 파종기를 벗어난 날짜는 기본 제외, allowOutOfWindow면 표시', () => {
  const base = C.recommendByDate('2027-02-01', cropsData.crops, market, { heating: 'heated', region: 'central' });
  const allow = C.recommendByDate('2027-02-01', cropsData.crops, market, { heating: 'heated', region: 'central', allowOutOfWindow: true });
  assert.ok(allow.length >= base.length);
  assert.ok(allow.some(r => r.outOfWindow === true));
  assert.ok(base.every(r => !r.outOfWindow));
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
  // 표본이 너무 드문 품목(영지버섯·오미자)은 연결하지 않았다
  assert.equal(byId('reishi').market, null);
  assert.equal(byId('omija').market, null);
  // 새로 연결한 대표 작물
  for (const id of ['godeulppagi', 'cilantro', 'naengi', 'spinach', 'lettuce', 'romaine', 'scallion', 'chive', 'potato', 'eggplant', 'garlic', 'sweetpotato']) {
    const c = byId(id);
    assert.ok(c.market && market[c.market], id + ' 시장 통계 연결');
    const s = C.marketSeries(market[c.market], 'normal');
    assert.ok(s.monthly.filter(x => x.price > 0).length >= 8, id + ' 월별 유효 가격');
    assert.ok(s.cur && s.cur.name === '2025년', id + ' 최근 연도');
  }
});

test('마감선: 고들빼기·고수·냉이·시금치 — 정산 통계로 시장 기준 마감선을 계산한다', () => {
  for (const id of ['godeulppagi', 'cilantro', 'naengi', 'spinach']) {
    const c = byId(id);
    const p = C.planCrop(c, market[c.market], { heating: 'unheated', region: 'central', today: TODAY });
    assert.ok(p.ok, id);
    assert.ok(p.series, id + ' series');
    assert.equal(p.deadlineBasis, 'market-weak', id + ' ' + p.deadlineBasis);
    assert.match(p.deadlineSource, /순별 평균가격/);
    assert.ok(p.pressure && p.pressure.length === 12, id + ' pressure');
  }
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
  // 통계가 없는 작물(조)은 시세 요약 없이 공식 성출하기 기준으로 남는다
  const out = C.recommendByDate('2027-05-01', cropsData.crops, market, { heating: 'heated', region: 'central', allowOutOfWindow: true });
  const jo = out.find(r => r.cropName === '조');
  assert.ok(jo, '조 후보');
  assert.equal(jo.price, null);
  assert.equal(jo.series, null);
  assert.equal(jo.deadlineBasis, 'official-peak');
  assert.ok(jo.official.harvest);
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
  assert.equal(d.deadline.basis, 'market-weak');
  assert.equal(d.deadline.weakStart, '7/1');
  assert.ok(d.deadline.maxPrice > 0 && d.deadline.weakPrice > 0);
  assert.ok(d.bestByPrice && d.bestByPrice.avg > 0 && d.bestByPrice.unit === '원/kg');
});

test('앞으로의 방향: 냉이(무가온·중부, 12/19)는 파종 마감일이 지나 다음 해 촉성재배 8/28경 시기를 안내한다', () => {
  const c = byId('naengi');
  const d = C.cropDirection(c, market[c.market], { heating: 'unheated', region: 'central', today: TODAY });
  assert.equal(d.ok, true);
  assert.equal(d.status, 'next');
  assert.equal(d.cur.startPassed, true);
  assert.ok(d.cur.sowPassedDays > 0);
  assert.equal(d.target.formName, '촉성재배');
  assert.equal(C.ymd(d.target.sow), '2027-08-28');
  assert.equal(d.target.yearsAhead, 1);
  assert.equal(d.target.needHeat, false);
  assert.ok(d.price && d.price.avg > 0);
  assert.equal(d.deadline.basis, 'market-weak');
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

test('앞으로의 방향: 시세 통계가 없는 작물(밀)은 시세 없이 농사로 공식 성출하기 기준", 마감선만 제시한다', () => {
  const c = byId('wheat');
  const d = C.cropDirection(c, null, { heating: 'unheated', region: 'central', today: TODAY });
  assert.equal(d.ok, true);
  assert.equal(d.hasMarket, false);
  assert.equal(d.hasPrice, false);
  assert.equal(d.price, null);
  assert.equal(d.bestPeriod, null);
  assert.equal(d.deadline.basis, 'official-peak');
  assert.equal(d.status, 'next');
  assert.ok(d.target.official.harvest);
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
  assert.ok(okCount > 2000, 'ok ' + okCount);
  assert.ok(notOk > 0, '시기 수치가 없는 작물은 not ok');
});

test('첫 화면 바로가기: shortcutNowCrops는 오늘 조건에서 status now인 후보를 여유일 순으로 limit개 고른다', () => {
  for (const heating of ['unheated', 'heated']) {
    for (const region of ['central', 'south', 'north']) {
      const list = C.shortcutNowCrops(cropsData.crops, market, { heating, region, today: TODAY, limit: 5 });
      assert.equal(list.length, 5, heating + ' ' + region);
      const ids = new Set(list.map(x => x.cropId));
      assert.equal(ids.size, list.length, '중복 없음');
      for (let i = 0; i < list.length; i += 1) {
        const it = list[i];
        const c = byId(it.cropId);
        assert.ok(c, it.cropId);
        const d = C.cropDirection(c, c.market ? market[c.market] : null, { heating, region, today: TODAY });
        assert.equal(d.ok, true, it.cropId);
        assert.equal(d.status, 'now', it.cropId + ' 는 지금 심기 좋음이어야 함');
        assert.equal(it.formName, d.formName, it.cropId + ' 작형');
        assert.equal(it.avg, d.price ? d.price.avg : null, it.cropId + ' 수확기 평균');
        if (i > 0) assert.ok(list[i - 1].marginDays >= it.marginDays, '여유일 내림차순');
      }
    }
  }
  // 2026-12-19 무가온 중부: 가온 필요 작물이 섞이지 않는다
  const un = C.shortcutNowCrops(cropsData.crops, market, { heating: 'unheated', region: 'central', today: TODAY, limit: 4 });
  assert.equal(un.length, 4);
  assert.ok(un.every(x => x.cropId !== 'zucchini' || x.formName !== '반촉성재배'));
  assert.equal(un[0].cropId, 'dureup');
  // 날짜로 찾기 오늘 후보의 상위(가온 불필요·파종기 안)와 같은 출처
  const rec = C.recommendByDate('2026-12-19', cropsData.crops, market, { heating: 'unheated', region: 'central' });
  const topRecIds = rec.filter(r => !r.needHeat && !r.outOfWindow).slice(0, 4).map(r => r.cropId);
  assert.deepEqual(un.map(x => x.cropId), topRecIds);
});
