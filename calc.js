/* 하우스 작부달력 — 역산·추천 엔진 (순수 JS, 외부 라이브러리 없음)
 *
 * 입력: data/crops.json (농사로 표준영농작업력), data/market.json (KREI OASIS · 공공데이터 정산가격)
 * 노출: 브라우저 window.CropCalc / Node module.exports
 *
 * 날짜 계산은 UTC 자정 기준 Date만 사용한다(한국 시간대와 무관하게 하루 단위).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CropCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY = 86400000;
  const DIM = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const YEAR0 = 2025; // 템플릿 기준 연도(평년, 윤년 아님)
  const PART_LABEL = { '': '', '상': '상순', '중': '중순', '하': '하순' };
  const REGION_LABEL = { central: '중부(논산 기준)', south: '남부', north: '북부·강원' };
  const HEAT_LABEL = { unheated: '무가온(보온)', heated: '가온(열풍기)' };

  // ---------- 날짜 유틸 ----------
  function mk(y, m, d) { return new Date(Date.UTC(y, m - 1, d)); }
  function addDays(dt, n) { return new Date(dt.getTime() + n * DAY); }
  function diffDays(a, b) { return Math.round((a.getTime() - b.getTime()) / DAY); }
  function ymd(dt) { return dt.toISOString().slice(0, 10); }
  function mdd(dt) { const s = dt.toISOString(); return (+s.slice(5, 7)) + '/' + (+s.slice(8, 10)); }
  function koDate(dt) { const s = dt.toISOString(); return (+s.slice(5, 7)) + '월 ' + (+s.slice(8, 10)) + '일'; }
  function koDateY(dt) { const s = dt.toISOString(); return s.slice(0, 4) + '년 ' + (+s.slice(5, 7)) + '월 ' + (+s.slice(8, 10)) + '일'; }
  function doy(dt) {
    const y = dt.getUTCFullYear();
    const start = Date.UTC(y, 0, 1);
    return Math.floor((dt.getTime() - start) / DAY) + 1;
  }
  function mdOfDoy(doyNum) { // 1..365 → 'M/D'
    let d = doyNum;
    if (d <= 0) d += 365; if (d > 365) d -= 365;
    let m = 1;
    while (d > DIM[m]) { d -= DIM[m]; m += 1; }
    return m + '/' + d;
  }
  function shiftYears(dt, k) { return addDays(dt, 365 * k); }

  // ---------- 기간(월·상/중/하순) → 날짜 ----------
  function partBounds(m, p) {
    if (p === '상') return [1, 10];
    if (p === '중') return [11, 20];
    if (p === '하') return [21, DIM[m]];
    return [1, DIM[m]];
  }
  function resolveRange(year, r) {
    if (!r) return null;
    const sb = partBounds(r.sm, r.sp || '');
    const eb = partBounds(r.em, r.ep || '');
    const wrap = !!r.wrap || r.em < r.sm;
    const start = mk(year, r.sm, sb[0]);
    const end = mk(wrap ? year + 1 : year, r.em, eb[1]);
    return { start, end };
  }
  function midOfRange(rr) {
    return addDays(rr.start, Math.round(diffDays(rr.end, rr.start) / 2));
  }
  function rangeText(r) {
    if (!r) return '';
    const fmt = (m, p) => m + '월' + (PART_LABEL[p] ? ' ' + PART_LABEL[p] : '');
    const a = fmt(r.sm, r.sp || ''); const b = fmt(r.em, r.ep || '');
    return a === b ? a : a + '~' + b;
  }
  /** 어느 기간(월·순)에 속하는지: doy → {m, p} (p: '상'|'중'|'하') */
  function periodOfDoy(dn) {
    let d = dn;
    while (d > 365) d -= 365; while (d <= 0) d += 365;
    let m = 1;
    while (d > DIM[m]) { d -= DIM[m]; m += 1; }
    const p = d <= 10 ? '상' : (d <= 20 ? '중' : '하');
    return { m, p, idx: (m - 1) * 3 + (p === '상' ? 0 : p === '중' ? 1 : 2) };
  }
  function doyOfPeriod(idx) { // 0..35 → 그 순의 첫날 doy
    const m = Math.floor(idx / 3) + 1; const p = ['상', '중', '하'][idx % 3];
    let dn = 0; for (let i = 1; i < m; i += 1) dn += DIM[i];
    return dn + (p === '상' ? 1 : p === '중' ? 11 : 21);
  }

  // ---------- 작형(form) 생육 파라미터 ----------
  /** 농사로 작형 표의 기간 → 생육 파라미터 (템플릿 YEAR0 기준) */
  function formTemplate(form) {
    const raw = k => (form.rng && form.rng[k] && form.rng[k][0]) ? resolveRange(YEAR0, form.rng[k][0]) : null;
    let sow = raw('sow'); let plant = raw('plant'); let harv = raw('harvest'); let peak = raw('peak');
    if (!harv) return null;
    const hs = harv.start;
    const shiftBack = rr => {
      if (!rr) return null;
      return diffDays(midOfRange(rr), hs) > 30 ? { start: shiftYears(rr.start, -1), end: shiftYears(rr.end, -1) } : rr;
    };
    sow = shiftBack(sow); plant = shiftBack(plant);
    if (sow && plant && diffDays(midOfRange(plant), midOfRange(sow)) < 0) {
      plant = { start: shiftYears(plant.start, 1), end: shiftYears(plant.end, 1) };
    }
    if (peak && diffDays(midOfRange(peak), hs) < -30) peak = { start: shiftYears(peak.start, 1), end: shiftYears(peak.end, 1) };
    const plantOnly = !sow && !!plant;
    // 파종·정식 시기 수치가 없는 작형(다년생 산채·약초 등 수확기만 표기)은 수확기 시작을 기준점으로 둔다.
    const noSowInfo = !sow && !plant;
    const base = plantOnly ? plant : (sow || plant || harv);
    const baseMid = midOfRange(base);

    let nurseryDays = 0;
    if (sow && plant) {
      const n = diffDays(midOfRange(plant), midOfRange(sow));
      nurseryDays = (n >= 5 && n <= 150) ? n : 0;
    }
    // 생육일수(파종 기준일 → 첫 수확): 시작·중간·끝 짝짓기 차이의 중앙값
    let growDays;
    if (noSowInfo) {
      growDays = 70; // 파종·정식 시기 자료 없음 — 기본 70일(직접 보정 안내 표시)
    } else if (sow) {
      const cand = [
        diffDays(hs, sow.start),
        diffDays(hs, midOfRange(sow)),
        diffDays(harv.end, sow.end),
      ].filter(x => x >= 15 && x <= 400).sort((a, b) => a - b);
      growDays = cand.length ? cand[Math.floor(cand.length / 2)] : 70;
    } else {
      const cand = [
        diffDays(hs, plant.start),
        diffDays(hs, midOfRange(plant)),
        diffDays(harv.end, plant.end),
      ].filter(x => x >= 15 && x <= 400).sort((a, b) => a - b);
      growDays = cand.length ? cand[Math.floor(cand.length / 2)] : 70;
    }
    const anchorPeakEnd = peak ? peak.end : harv.end;
    // 수확기간 = 첫 수확(공식 수확기 시작) → 성출하기 종료(마감 기준). 성출하기가 수확기 안에 있으면 그 구간을
    // '판매 가능 기간'으로 보고 길이를 잡는다. (없으면 공식 수확기 전체)
    let harvestDays = diffDays(harv.end, harv.start) + 1;
    if (peak) {
      const dPeak = diffDays(anchorPeakEnd, hs);
      if (dPeak >= 10 && diffDays(anchorPeakEnd, harv.end) <= 0) harvestDays = dPeak + 1;
    }
    harvestDays = Math.max(10, Math.min(270, harvestDays));
    return {
      form, nurseryDays, growDays: Math.round(growDays), harvestDays, noSowInfo,
      baseIsPlant: plantOnly, baseStart: base.start, baseEnd: base.end, baseMid,
      plantRange: plant, sowRange: sow, harvestRange: harv, peakRange: peak,
      anchorPeakEnd, harvestStart: hs, harvestEnd: harv.end,
    };
  }

  // ---------- 시장 데이터 → 월별/순별 지표 ----------
  /** market 항목에서 기준 시리즈(normal 우선)의 월별·순별 가격/물량을 꺼낸다 */
  function marketSeries(marketEntry, which) {
    if (!marketEntry) return null;
    const w = which || 'normal';
    if (marketEntry.doy) return null;
    if (marketEntry.series && marketEntry.normal2021_2025) {
      // 주키니(정산) 형식: series.{year}.monthly / .periods
      const nm = marketEntry.normal2021_2025;
      const monthly = nm.monthly.map(x => ({ m: x.m, vol: x.tons, price: x.wonPerKg }));
      const periods = nm.periods.map(x => ({ m: x.m, p: x.p, vol: x.tons, price: x.wonPerKg }));
      let cur = null;
      const yrs = marketEntry.years || [];
      const latest = yrs.filter(y => y !== '2026').slice(-1)[0] || yrs.slice(-1)[0];
      if (latest && marketEntry.series[latest]) {
        const s = marketEntry.series[latest];
        cur = { name: latest + '년', monthly: s.monthly.map(x => ({ m: x.m, vol: x.tons, price: x.wonPerKg })), periods: s.periods.map(x => ({ m: x.m, p: x.p, vol: x.tons, price: x.wonPerKg })) };
      }
      return { monthly, periods, cur, priceUnit: marketEntry.unit ? marketEntry.unit.price : '', volUnit: marketEntry.unit ? marketEntry.unit.volume : '', label: marketEntry.label || ((marketEntry.item || '') + ' 정산 5개년'), normalName: '2021~2025 평균', note: marketEntry.method || '', sourceLabel: '농림축산식품부 도매시장 정산 가격 정보(전국 32개 공영도매시장)' };
    }
    if (!marketEntry.series && marketEntry.normal2021_2025) return marketSeries(marketEntry);
    if (!marketEntry.price && !marketEntry.volume) return null;
    const p = marketEntry.price ? marketEntry.price[w] : null;
    const v = marketEntry.volume ? marketEntry.volume[w] : null;
    const monthly = []; const periods = [];
    for (let i = 0; i < 12; i += 1) {
      monthly.push({ m: i + 1, vol: v ? v.monthly[i] : null, price: p ? p.monthly[i] : null });
      for (let k = 0; k < 3; k += 1) {
        const idx = i * 3 + k;
        periods.push({ m: i + 1, p: ['상', '중', '하'][k], vol: v ? v.periods[idx] : null, price: p ? p.periods[idx] : null });
      }
    }
    let cur = null;
    const cw = w === 'normal' ? (p && p._cur ? p._cur : null) : null;
    const curP = marketEntry.price && marketEntry.price.cur; const curV = marketEntry.volume && marketEntry.volume.cur;
    if (curP || curV) {
      cur = {
        name: (curP && curP.name) || (curV && curV.name) || '최근',
        monthly: monthly.map((x, i) => ({ m: x.m, vol: curV ? curV.monthly[i] : null, price: curP ? curP.monthly[i] : null })),
        periods: periods.map((x, i) => ({ m: x.m, p: x.p, vol: curV ? curV.periods[i] : null, price: curP ? curP.periods[i] : null })),
      };
    }
    return {
      monthly, periods, cur,
      priceUnit: marketEntry.priceUnit || '', volUnit: marketEntry.volumeUnit || '',
      label: marketEntry.label || '', normalName: '평년(2021~2025 안정 3개년)',
      note: marketEntry.note || marketEntry.method || '',
      sourceLabel: 'KREI 농업관측센터 OASIS · 가락도매시장(서울특별시농수산식품공사)',
    };
  }

  /** 마감선: 노지 출하 압력(순별 반입량 증가·고수준)과 가격 하락(고점 대비)이 겹쳐 값이 꺾이는 지점.
   *  - 비수기 거래 공백(가격 0·물량 null/0·최대 물량의 10% 미만)은 유효 순에서 제외해 오탐을 막는다.
   *  - 고점은 작형의 공식 수확기 시작~성출하기 종료 구간의 유효 가격 최고값으로 고정한다(없으면 전체 유효 최고값).
   *  - 공식 성출하기 종료 다음 순부터 7순(약 70일) 안에서
   *     ① 반입량 압력(최대 물량의 50% 이상이거나 직전 유효 순보다 25% 이상 증가)과
   *     ② 가격 하락(고점 대비 20% 이상)이 겹치는 첫 순을 찾아 그 전날을 마감선으로 본다.
   *  - 반입량 통계가 없으면 유효 순 기준 ‘고점 대비 25% 아래 2순 연속’으로 대체한다.
   *  - 어느 경우에도 찾지 못하면 공식 성출하기(성출하기가 없으면 수확기) 종료.
   */
  function findDeadline(form, template, series) {
    const anchorDoy = doy(template.anchorPeakEnd);
    const peakLabel = template.peakRange ? '성출하기 종료' : '수확기 종료(성출하기 미표기)';
    const anchorRes = { doy: anchorDoy, basis: 'official-peak', source: '농사로 표준영농작업력 ' + peakLabel };
    if (!series) return anchorRes;
    const periods = series.periods;
    const prices = periods.map(x => x.price);
    const vols = periods.map(x => (x.vol != null && x.vol >= 0) ? x.vol : null);
    const validPriceAll = prices.filter(x => x != null && x > 0);
    if (validPriceAll.length < 12) return anchorRes;

    // 반입량이 있는 시리즈인지 판단하고, 물량 극소·표본 부족 구간을 유효 순에서 제외
    const volVals = vols.filter(x => x != null && x > 0);
    const hasVol = volVals.length >= 12;
    const maxVol = hasVol ? Math.max.apply(null, volVals) : 0;
    const volFloor = hasVol ? maxVol * 0.10 : 0;
    const valid = periods.map((x, i) => {
      const pr = prices[i];
      if (pr == null || !(pr > 0)) return false;
      if (hasVol) {
        const v = vols[i];
        if (v == null || !(v > 0) || v < volFloor) return false;
      }
      return true;
    });
    let validCount = 0;
    for (let i = 0; i < 36; i += 1) if (valid[i]) validCount += 1;
    if (validCount < 10) return anchorRes;

    const hsIdx = periodOfDoy(doy(template.harvestStart)).idx;
    const anIdx = periodOfDoy(anchorDoy).idx;
    // 고점: 공식 수확기 시작~성출하기 종료의 유효 가격 최고값
    const winSpan = (anIdx - hsIdx + 36) % 36;
    let peakPrice = 0;
    for (let k = 0; k <= winSpan; k += 1) {
      const i = (hsIdx + k) % 36;
      if (valid[i] && prices[i] > peakPrice) peakPrice = prices[i];
    }
    if (!(peakPrice > 0)) for (let i = 0; i < 36; i += 1) if (valid[i] && prices[i] > peakPrice) peakPrice = prices[i];
    const maxPrice = Math.round(peakPrice);
    const prevValid = idx => {
      for (let k = 1; k <= 6; k += 1) { const j = (idx - k + 36) % 36; if (valid[j]) return j; }
      return -1;
    };
    const HORIZON = 7; // 약 120일(다음 성수기 하락이 아닌, 이 작형 출하가 끝나는 첫 교차점까지만)

    // 1) 반입량 압력 + 가격 하락 교차 탐지 (고점은 작형 공식 수확기 구간의 최고가 고정)
    if (hasVol) {
      for (let step = 1; step <= HORIZON; step += 1) {
        const i = (anIdx + step) % 36;
        const startDoy = doyOfPeriod(i);
        if (!valid[i]) continue;
        const p = prices[i]; const v = vols[i];
        const ratio = p / peakPrice; // 고점 대비 가격
        const pj = prevValid(i);
        const prevV = pj >= 0 ? vols[pj] : null;
        const volHigh = v / maxVol >= 0.5; // 반입량 고수준
        const volRise = prevV != null && prevV > 0 && v >= prevV * 1.25 && v / maxVol >= 0.25; // 반입량 급증
        if ((volHigh || volRise) && ratio <= 0.80) {
          const dlDoy = startDoy - 1 <= 0 ? 365 : startDoy - 1;
          return {
            doy: dlDoy, basis: 'market-weak', method: 'cross',
            source: '‘' + series.normalName + '’ 순별 반입량이 늘고(노지 출하 압력) 순별 평균가격이 고점 대비 20% 이상 내려가는 교차점 직전',
            weakStart: mdOfDoy(startDoy), maxPrice,
            weakPrice: Math.round(p), deadlinePrice: Math.round(p),
            volumeRatio: Math.round((v / maxVol) * 100) / 100, volumeRise: volRise,
          };
        }
      }
    } else {
      // 2) 반입량 통계가 없을 때: 유효 순 기준 고점 대비 25% 아래 2순 연속
      const weak = i => valid[i] && prices[i] <= peakPrice * 0.75;
      for (let step = 1; step <= HORIZON; step += 1) {
        const i = (anIdx + step) % 36;
        const j = (i + 1) % 36;
        const startDoy = doyOfPeriod(i);
        if (weak(i) && weak(j)) {
          const dlDoy = startDoy - 1 <= 0 ? 365 : startDoy - 1;
          return {
            doy: dlDoy, basis: 'market-weak', method: 'weak2',
            source: '‘' + series.normalName + '’ 순별 평균가격이 고점 대비 25% 아래로 2순 연속 내려가는 구간 직전',
            weakStart: mdOfDoy(startDoy), maxPrice,
            weakPrice: Math.round(prices[i]), deadlinePrice: Math.round(prices[i]),
          };
        }
      }
    }
    return anchorRes;
  }
  function cyclicDiff(a, b) { // a가 b보다 뒤면 양수 (0..365 기준)
    let d = a - b; while (d <= -182) d += 365; while (d > 183) d -= 365; return d;
  }

  /** 시장 기준 월별 물량 급증(노지 출하 압력) 지수: 0~1 (각 월 vol / 최대월 vol) */
  function volumePressure(series) {
    if (!series) return null;
    const vols = series.monthly.map(x => x.vol || 0);
    const max = Math.max.apply(null, vols);
    if (!(max > 0)) return null;
    return vols.map(v => Math.round((v / max) * 100) / 100);
  }

  // ---------- 추천 근거: 평년 시세 요약 ----------
  function fmtNum(n) { return Math.round(n).toLocaleString('ko-KR'); }
  function periodPart(p) {
    if (p === 1 || p === '상' || p === '초') return '상';
    if (p === 2 || p === '중') return '중';
    if (p === 3 || p === '하') return '하';
    return '';
  }
  /** p가 숫자(정산 자료 1·2·3)든 글자(가락 OASIS 상·중·하)든 '2월 하순'으로 통일 */
  function periodLabel(m, p) { const k = periodPart(p); return m + '월 ' + (k ? k + '순' : ''); }
  function shortUnit(series) {
    if (!series) return '';
    return String(series.priceUnit || '').split('(')[0].trim();
  }
  function meanOf(arr) { return arr && arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null; }

  /** 평년 시리즈에서 순별 평균 경락가가 가장 높은 구간(월·순) */
  function marketBestPeriod(series) {
    if (!series) return null;
    const valid = [];
    for (let i = 0; i < series.periods.length; i += 1) {
      const x = series.periods[i];
      if (x.price != null && x.price > 0) valid.push(x);
    }
    if (valid.length < 12) return null; // 표본이 너무 드문 품목(반입량만 있거나 경락가 0건)은 제외
    let best = valid[0];
    for (const x of valid) if (x.price > best.price) best = x;
    return {
      m: best.m, p: best.p, label: periodLabel(best.m, best.p), price: Math.round(best.price),
      avg: Math.round(meanOf(valid.map(x => x.price))), validPeriods: valid.length,
      normalName: series.normalName, unit: shortUnit(series),
    };
  }

  /** 수확 예정 기간(시작~종료)의 평년 순별 평균 경락가 요약 — 수확기 평균·최고 구간·가격 흐름 */
  function harvestPriceSummary(series, startDate, endDate) {
    if (!series || !startDate || !endDate) return null;
    const prices = series.periods.map(x => x.price);
    const validAll = prices.filter(x => x != null && x > 0);
    if (validAll.length < 12) return null;
    const sIdx = periodOfDoy(doy(startDate)).idx;
    const eIdx = periodOfDoy(doy(endDate)).idx;
    const span = (eIdx - sIdx + 36) % 36;
    const list = [];
    for (let k = 0; k <= span; k += 1) {
      const i = (sIdx + k) % 36;
      const x = series.periods[i];
      if (x && x.price != null && x.price > 0) list.push({ idx: i, m: x.m, p: x.p, price: x.price, vol: x.vol });
    }
    if (!list.length) return null;
    const vals = list.map(x => x.price);
    let peak = list[0];
    for (const x of list) if (x.price > peak.price) peak = x;
    const half = Math.floor(list.length / 2);
    let trend = null;
    if (list.length >= 2 && half >= 1) {
      const a = meanOf(vals.slice(0, half));
      const b = meanOf(vals.slice(list.length - half));
      const pct = Math.round(((b - a) / a) * 100);
      trend = { dir: pct >= 8 ? 'up' : (pct <= -8 ? 'down' : 'flat'), pct, firstAvg: Math.round(a), lastAvg: Math.round(b) };
    }
    return {
      avg: Math.round(meanOf(vals)), min: Math.round(Math.min.apply(null, vals)), max: Math.round(Math.max.apply(null, vals)),
      peak: { m: peak.m, p: peak.p, label: periodLabel(peak.m, peak.p), price: Math.round(peak.price) },
      yearAvg: Math.round(meanOf(validAll)), trend,
      normalName: series.normalName, unit: shortUnit(series), count: list.length,
      months: list.map(x => ({ m: x.m, p: periodPart(x.p), price: Math.round(x.price) })),
    };
  }

  function nearestDoy(dn, ref) {
    let d = shiftToDoy(ref.getUTCFullYear(), dn);
    const dd = diffDays(d, ref);
    if (dd > 182) d = shiftYears(d, -1);
    else if (dd < -182) d = shiftYears(d, 1);
    return d;
  }
  /** 공식 파종기(농사로 표준영농작업력)의 시작·종료 날짜를 계산 파종일 근처 주기로 맞춘다 */
  function officialSowDates(tmpl, sowDate) {
    if (!tmpl) return null;
    const os = doy(tmpl.baseStart); const oe = doy(tmpl.baseEnd);
    const span = ((oe - os) + 365) % 365;
    const start = nearestDoy(os, sowDate);
    return { start, end: addDays(start, span) };
  }

  // ---------- 권역·가온 보정 ----------
  const REGION = {
    central: { grow: 1.00, deadlineDays: 0 },
    south: { grow: 0.95, deadlineDays: -10 }, // 남부는 노지 출하가 빨라 마감 10일 앞당김, 생육 5% 빠름
    north: { grow: 1.08, deadlineDays: +10 }, // 북부·강원은 노지 출하가 늦어 마감 10일 늦춤, 생육 8% 느림
  };
  // 한겨울(12월 1일~2월 28일, doy 335~59) 구간 길이
  const WINTER_START_DOY = 335; // 12/1
  const WINTER_END_DOY = 59;    // 2/28
  const WINTER_MIN_DAYS = 15;   // 작기 중 한겨울과 15일 이상 겹치면 겨울 재배로 본다
  /** 시작 doy에서 spanDays일(포함) 동안 한겨울(12~2월)과 겹치는 날 수 */
  function winterOverlapDays(startDoy, spanDays) {
    const s = ((Math.round(startDoy) - 1) % 365 + 365) % 365 + 1;
    const n = Math.max(0, Math.min(400, Math.round(spanDays)));
    let count = 0;
    for (let i = 0; i <= n; i += 1) {
      const d = ((s - 1 + i) % 365) + 1;
      if (d >= WINTER_START_DOY || d <= WINTER_END_DOY) count += 1;
    }
    return count;
  }
  /** 파종~수확 종료 구간이 한겨울(12~2월)과 15일 이상 겹치는가 (doy 인수) */
  function isWinterSpan(sowDoy, harvestEndDoy) {
    const s = ((Math.round(sowDoy) - 1) % 365 + 365) % 365 + 1;
    const e = ((Math.round(harvestEndDoy) - 1) % 365 + 365) % 365 + 1;
    const span = (e - s + 365) % 365;
    return winterOverlapDays(s, span) >= WINTER_MIN_DAYS;
  }
  /** 작형별 한겨울 무가온 가능 여부: form.winter(명시 보정) → 없으면 crop.coldHardy */
  function winterCapable(crop, form) {
    if (form && form.winter === false) return false;
    if (form && form.winter === true) return true;
    return !!(crop && crop.coldHardy);
  }
  function adjustFactors(crop, template, opts) {
    const region = opts.region || 'central';
    const heating = opts.heating || 'unheated';
    const rg = REGION[region] || REGION.central;
    const form = template && template.form;
    // 작형 템플릿의 실제 작기 구간(파종·정식 기준 시작 ~ 수확 종료)으로 한겨울 겹침을 본다
    const spanStart = opts.spanStart != null ? opts.spanStart : doy(template.baseStart);
    const spanDays = opts.spanDays != null ? opts.spanDays : Math.max(0, diffDays(template.harvestEnd, template.baseStart));
    const winter = winterOverlapDays(spanStart, spanDays) >= WINTER_MIN_DAYS;
    const coldOk = winterCapable(crop, form);
    let heatFactor = 1;
    const notes = [];
    if (heating === 'heated') { heatFactor = 0.90; notes.push('가온(열풍기): 생육일수 10% 단축'); }
    else if (winter) {
      if (coldOk) { heatFactor = 1.20; notes.push('무가온 겨울 작형: 생육일수 20% 연장(저온)'); }
      else notes.push('무가온으로는 겨울(12~2월) 재배가 어렵습니다 — 가온(열풍기)이 필요합니다.');
    }
    if (region === 'south') notes.push('남부: 노지 출하가 빨라 마감선 10일 앞당김, 생육 5% 단축');
    if (region === 'north') notes.push('북부·강원: 노지 출하가 늦어 마감선 10일 늦춤, 생육 8% 연장');
    const needHeat = heating === 'unheated' && winter && !coldOk;
    return { heatFactor, regionFactor: rg.grow, deadlineShift: rg.deadlineDays, needHeat, winter, notes };
  }

  // ---------- 작형 선택 ----------
  const HEATED_ORDER = ['촉성', '초촉성', '반촉성', '겨울', '억제', '시설', '하우스', '조숙', '터널', '봄', '가을', '여름', '노지', '월동'];
  const UNHEATED_ORDER = ['억제', '겨울', '조숙', '시설', '하우스', '터널', '가을', '봄', '반촉성', '촉성', '여름', '노지', '월동'];
  function rankForms(crop, heating) {
    const order = heating === 'heated' ? HEATED_ORDER : UNHEATED_ORDER;
    return crop.forms.map((f, i) => ({ f, i, r: order.indexOf(f.type) })).sort((a, b) => (a.r < 0 ? 99 : a.r) - (b.r < 0 ? 99 : b.r) || a.i - b.i).map(x => x.f);
  }

  // ---------- 핵심: 작물 → 역산 계획 ----------
  /** planCrop(crop, marketEntry, opts) → 계획 객체
   * opts: {heating:'unheated'|'heated', region:'central'|'south'|'north', today:Date, formIndex?:number,
   *        custom?:{growDays?, harvestDays?, deadline?:'YYYY-MM-DD'}}
   */
  function planCrop(crop, marketEntry, opts) {
    opts = opts || {};
    const today = opts.today || new Date();
    const heating = opts.heating || 'unheated';
    const region = opts.region || 'central';
    const todayUTC = mk(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate());
    const series = marketSeries(marketEntry, 'normal');
    const ranked = rankForms(crop, heating);
    if (!ranked.length) return { ok: false, error: 'no-forms' };
    const tryOne = (form) => planForForm(crop, form, series, opts, todayUTC);
    let plan = null;
    if (typeof opts.formIndex === 'number' && crop.forms[opts.formIndex]) {
      plan = tryOne(crop.forms[opts.formIndex]); plan.formIndex = opts.formIndex;
    } else {
      const all = ranked.map((f) => { const p = tryOne(f); p.formIndex = crop.forms.indexOf(f); return p; });
      // 1순위: 파종 시기가 남은 것 & 마감선 안에 들어오는 것
      const good = all.filter(p => p.ok && p.feasible && !p.startPassed);
      const goodNoHeat = good.filter(p => !p.needHeat);
      plan = (goodNoHeat[0] || good[0] || all.find(p => p.ok && p.feasible) || all.find(p => p.ok) || all[0]);
      plan.alternates = all.map(p => p.ok ? ({ formIndex: p.formIndex, formName: p.formName, formType: p.formType,
        sow: ymd(p.dates.sow), harvestStart: ymd(p.dates.harvestStart), harvestEnd: ymd(p.dates.harvestEnd),
        deadline: ymd(p.dates.deadline), needHeat: p.needHeat, startPassed: p.startPassed, feasible: p.feasible,
        alignDays: p.alignDays, alignment: p.alignment })
        : ({ formIndex: p.formIndex, formName: p.formName, formType: p.formType, ok: false, error: p.error }));
    }
    return plan;
  }

  function planForForm(crop, form, series, opts, todayUTC) {
    const heating = opts.heating || 'unheated';
    const region = opts.region || 'central';
    const tmpl = formTemplate(form);
    if (!tmpl) return { ok: false, error: 'no-harvest-range', cropId: crop.id, cropName: crop.name, formName: form.name, formType: form.type };
    const dl = findDeadline(form, tmpl, series);
    const adj = adjustFactors(crop, tmpl, opts);
    if (tmpl.noSowInfo) adj.notes.push('농사로 자료에 파종·정식 시기 수치가 없어(다년생 등 수확기만 표기) 생육일수 70일 기본값으로 계산합니다 — 직접 보정에서 실제 생육일수를 넣으세요.');
    let deadlineTmpl = addDays(shiftToDoy(YEAR0, dl.doy), adj.deadlineShift);
    let growDays = tmpl.growDays; let harvestDays = tmpl.harvestDays; let nurseryDays = tmpl.nurseryDays;
    const customApplied = [];
    if (opts.custom && opts.custom.deadline) {
      const dd = new Date(opts.custom.deadline + 'T00:00:00Z');
      if (!isNaN(dd)) { deadlineTmpl = mk(YEAR0, dd.getUTCMonth() + 1, dd.getUTCDate()); customApplied.push('목표 출하 마감일 ' + opts.custom.deadline + '(직접 입력)'); }
    }
    const cg = opts.custom && opts.custom.growDays != null ? +opts.custom.growDays : null;
    const ch = opts.custom && opts.custom.harvestDays != null ? +opts.custom.harvestDays : null;
    if (cg != null) customApplied.push('생육일수 ' + cg + '일(직접 입력, 보정계수 미적용)');
    if (ch != null) customApplied.push('수확기간 ' + ch + '일(직접 입력)');
    growDays = cg != null ? Math.max(5, Math.round(cg)) : Math.max(5, Math.round(growDays * adj.heatFactor * adj.regionFactor));
    harvestDays = ch != null ? Math.max(1, Math.round(ch)) : harvestDays;
    nurseryDays = Math.round(nurseryDays * Math.min(adj.heatFactor, 1));
    const harvestEndT = deadlineTmpl;
    const harvestStartT = addDays(harvestEndT, -(Math.max(1, harvestDays) - 1));
    const sowT = addDays(harvestStartT, -growDays);
    const plantT = addDays(sowT, nurseryDays);
    // 실제 연도: 마감선이 오늘보다 15일 넘게 지났으면 다음 해로
    let k = 0;
    while (diffDays(shiftYears(deadlineTmpl, k), todayUTC) < -15) k += 1;
    const sh = dt => shiftYears(dt, k);
    const dates = {
      deadline: sh(deadlineTmpl), harvestEnd: sh(harvestEndT), harvestStart: sh(harvestStartT),
      plant: sh(plantT), sow: sh(sowT),
    };
    // 오늘 기준 템플릿으로 맞춘 것이므로, 파종일이 오늘보다 훨씬 이전이면(1년 이상) 다음 해로 한 번 더 밀지 않고 startPassed로 표시
    const baseD = doy(sowT);
    const offStart = doy(tmpl.baseStart); const offEnd = doy(tmpl.baseEnd);
    let alignment = 'inside'; let alignDays = 0;
    if (cyclicDiff(baseD, offStart) < 0) { alignment = 'early'; alignDays = -cyclicDiff(baseD, offStart); }
    else if (cyclicDiff(baseD, offEnd) > 0) { alignment = 'late'; alignDays = cyclicDiff(baseD, offEnd); }
    const feasible = dates.harvestEnd.getTime() >= todayUTC.getTime() - 15 * DAY;
    const plan = {
      ok: true, cropId: crop.id, cropName: crop.name, formName: form.name, formType: form.type,
      heating, region, coldHardy: !!crop.coldHardy,
      dates, growDays, harvestDays, nurseryDays,
      baseDays: { growDays: tmpl.growDays, harvestDays: tmpl.harvestDays, nurseryDays: tmpl.nurseryDays },
      deadlineBasis: dl.basis, deadlineMethod: dl.method || null, deadlineSource: dl.source, weakStart: dl.weakStart || null,
      deadlineMaxPrice: dl.maxPrice || null, deadlineWeakPrice: dl.weakPrice || null,
      deadlinePrice: dl.deadlinePrice || null, deadlineVolumeRatio: dl.volumeRatio != null ? dl.volumeRatio : null,
      adjustments: adj.notes, factors: { heat: adj.heatFactor, region: adj.regionFactor, deadlineShift: adj.deadlineShift },
      needHeat: adj.needHeat, alignment, alignDays, customApplied, feasible, noSowInfo: !!tmpl.noSowInfo,
      official: { name: form.name, sow: form.sow, plant: form.plant, harvest: form.harvest, peak: form.peak, rng: form.rng },
      series, pressure: volumePressure(series),
      daysLeftToDeadline: diffDays(dates.deadline, todayUTC),
      startPassed: diffDays(dates.sow, todayUTC) < 0,
      sowPassedDays: -diffDays(dates.sow, todayUTC),
    };
    return plan;
  }

  function shiftToDoy(year, dn) { return addDays(mk(year, 1, 1), dn - 1); }

  // ---------- 앞으로의 방향 + 추천 근거 (작물로 찾기) ----------
  /** cropDirection(crop, marketEntry, opts) → 오늘·조건(가온/무가온·권역) 기준 파종 방향과 근거
   * opts: planCrop과 같음 {heating, region, today, formIndex?, custom?}
   * status: 'now'(지금 심어 마감선 안에 마침) | 'next'(지금은 늦어 다음 작형·다음 해 시기) | 'heat'(가온 필요) | 'late'(다음 시기 없음)
   */
  function cropDirection(crop, marketEntry, opts) {
    opts = opts || {};
    const today = opts.today || new Date();
    const todayUTC = mk(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate());
    const heating = opts.heating || 'unheated';
    const region = opts.region || 'central';
    const series = marketSeries(marketEntry, 'normal');
    const plan = planCrop(crop, marketEntry, opts);
    if (!plan || !plan.ok) return { ok: false, error: plan ? plan.error : 'no-plan' };
    const all = rankForms(crop, heating)
      .map(f => { const p = planForForm(crop, f, series, opts, todayUTC); p.formIndex = crop.forms.indexOf(f); return p; })
      .filter(p => p.ok);
    // 다음 도래 주기: 계산된 파종 마감일이 이미 지났으면 같은 작형의 다음 해 주기를 본다
    const cycleOf = p => {
      let sow = p.dates.sow, hs = p.dates.harvestStart, he = p.dates.harvestEnd, dl = p.dates.deadline, y = 0;
      while (diffDays(sow, todayUTC) < 0 && y < 2) { sow = shiftYears(sow, 1); hs = shiftYears(hs, 1); he = shiftYears(he, 1); dl = shiftYears(dl, 1); y += 1; }
      return { sow, harvestStart: hs, harvestEnd: he, deadline: dl, yearsAhead: y };
    };
    const upcoming = all.map(p => ({ p, c: cycleOf(p) }))
      .sort((a, b) => ((a.p.needHeat ? 1 : 0) - (b.p.needHeat ? 1 : 0)) || (a.c.sow - b.c.sow));
    const cur = plan;
    const curCycle = cycleOf(cur);
    let status; let target = cur; let tCycle = curCycle;
    if (!cur.startPassed && cur.feasible && !cur.needHeat) status = 'now';
    else if (cur.needHeat && !cur.startPassed && cur.feasible) status = 'heat';
    else {
      const up = upcoming[0];
      if (up) { status = 'next'; target = up.p; tCycle = up.c; } else status = 'late';
    }
    const targetTmpl = formTemplate(crop.forms[target.formIndex]);
    const off = targetTmpl ? officialSowDates(targetTmpl, tCycle.sow) : null;
    const price = harvestPriceSummary(series, tCycle.harvestStart, tCycle.harvestEnd);
    const bestPeriod = marketBestPeriod(series);
    const dl = targetTmpl ? findDeadline(crop.forms[target.formIndex], targetTmpl, series) : null;
    const usableUp = upcoming.find(o => !o.p.needHeat) || null;
    // 지금 조건(무가온/가온)으로 가능한 작형 중 수확기 평균 경락가가 가장 유리한 작형
    let bestByPrice = null;
    {
      const cands = [];
      for (const o of upcoming) {
        if (o.p.needHeat && heating === 'unheated') continue;
        const c = harvestPriceSummary(series, o.c.harvestStart, o.c.harvestEnd);
        if (!c) continue;
        cands.push({ p: o.p, c: o.c, price: c });
      }
      if (cands.length >= 2) {
        cands.sort((a, b) => b.price.avg - a.price.avg || a.c.sow - b.c.sow);
        const b = cands[0];
        bestByPrice = {
          formIndex: b.p.formIndex, formName: b.p.formName, formType: b.p.formType,
          sow: b.c.sow, harvestStart: b.c.harvestStart, harvestEnd: b.c.harvestEnd, deadline: b.c.deadline,
          yearsAhead: b.c.yearsAhead, avg: b.price.avg, peak: b.price.peak, unit: b.price.unit,
          normalName: b.price.normalName, sameAsTarget: b.p.formIndex === target.formIndex,
        };
      }
    }
    return {
      ok: true, status, formIndex: cur.formIndex, formName: cur.formName, formType: cur.formType,
      today: todayUTC, heating, region,
      cur: {
        formIndex: cur.formIndex, formName: cur.formName, formType: cur.formType,
        startPassed: cur.startPassed, sowPassedDays: cur.sowPassedDays, needHeat: cur.needHeat, feasible: cur.feasible,
        alignment: cur.alignment, alignDays: cur.alignDays, daysLeftToDeadline: cur.daysLeftToDeadline,
        sow: cur.dates.sow, harvestStart: cur.dates.harvestStart, harvestEnd: cur.dates.harvestEnd, deadline: cur.dates.deadline,
      },
      target: {
        formIndex: target.formIndex, formName: target.formName, formType: target.formType,
        sow: tCycle.sow, harvestStart: tCycle.harvestStart, harvestEnd: tCycle.harvestEnd, deadline: tCycle.deadline,
        yearsAhead: tCycle.yearsAhead, needHeat: target.needHeat, startPassed: target.startPassed,
        alignment: target.alignment, alignDays: target.alignDays, growDays: target.growDays, harvestDays: target.harvestDays,
        deadlineBasis: dl ? dl.basis : target.deadlineBasis, deadlineMethod: dl ? (dl.method || null) : null,
        weakStart: dl ? (dl.weakStart || null) : null,
        maxPrice: dl && dl.maxPrice ? dl.maxPrice : null, weakPrice: dl && dl.weakPrice ? dl.weakPrice : null,
        deadlinePrice: dl && dl.deadlinePrice ? dl.deadlinePrice : null,
        volumeRatio: dl && dl.volumeRatio != null ? dl.volumeRatio : null,
        daysToSow: diffDays(tCycle.sow, todayUTC),
        officialSow: off ? { start: off.start, end: off.end } : null,
        official: target.official, adjustments: target.adjustments || [],
      },
      price, bestPeriod, bestByPrice,
      hasMarket: !!series, hasPrice: !!bestPeriod,
      nextUsable: usableUp ? {
        formIndex: usableUp.p.formIndex, formName: usableUp.p.formName,
        sow: usableUp.c.sow, harvestStart: usableUp.c.harvestStart, harvestEnd: usableUp.c.harvestEnd,
        deadline: usableUp.c.deadline, yearsAhead: usableUp.c.yearsAhead,
      } : null,
      deadline: dl ? { basis: dl.basis, method: dl.method || null, doy: dl.doy, source: dl.source, weakStart: dl.weakStart || null, maxPrice: dl.maxPrice || null, weakPrice: dl.weakPrice || null, deadlinePrice: dl.deadlinePrice || null, volumeRatio: dl.volumeRatio != null ? dl.volumeRatio : null } : null,
    };
  }

  // ---------- 날짜로 찾기 ----------
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  // 밭 준비 기간(하우스가 비는 날부터 전 작물 정리·토양 살균·가스 빼기·지온 잡기): 화면 기본 14일, 조절 0~30일
  const PREP_DAYS_DEFAULT = 14;
  const PREP_DAYS_MAX = 30;
  /** opts.prepDays → 0~30 정수 (없거나 잘못된 값이면 기본 0 — 기존 날짜로 찾기 동작 유지) */
  function normalizePrepDays(v) {
    const n = Math.round(+v || 0);
    if (!isFinite(n) || n < 0) return 0;
    return Math.min(PREP_DAYS_MAX, n);
  }
  /** 시세 요약의 단가(원/kg 등) → kg당 가격. 무게(Kg) 표기가 없으면(원/20개 등) null */
  function pricePerKgOf(price) {
    if (!price || !(price.avg > 0)) return null;
    const u = String(price.unit || '');
    const m = u.match(/(\d+(?:\.\d+)?)\s*kg/i);
    if (m && +m[1] > 0) return price.avg / +m[1];
    if (/kg/i.test(u)) return price.avg; // 원/kg, 원/Kg
    return null;
  }
  /** 한 후보의 추천 점수 — 시세(수확기 평균가 수준 + 연평균 대비 우위)·적기 적합도·안전 여유 */
  function scoreRecommendation(cand, tol) {
    const p = cand.price;
    let priceScore = 0; let perKg = null; let advPct = null;
    if (p && p.avg > 0) {
      perKg = pricePerKgOf(p);
      const level = perKg != null
        ? clamp((Math.log10(perKg) - Math.log10(800)) / (Math.log10(12000) - Math.log10(800)), 0, 1)
        : 0.5; // 개·상자 단위처럼 kg 환산 무게를 모르는 품목은 중간값
      const yearAvg = (p.yearAvg && p.yearAvg > 0) ? p.yearAvg : p.avg;
      advPct = ((p.avg - yearAvg) / yearAvg) * 100;
      const adv = clamp((advPct + 30) / 60, 0, 1);
      priceScore = 0.55 * level + 0.45 * adv;
    }
    const remain = cand.windowRemain == null ? 0.5 : cand.windowRemain;
    const fitScore = cand.windowDiff === 0
      ? 0.6 + 0.4 * remain
      : Math.max(0, 0.5 - Math.abs(cand.windowDiff) / (2 * tol + 2));
    const marginScore = clamp(cand.marginDays / 30, 0, 1);
    const score = 0.55 * priceScore + 0.25 * fitScore + 0.20 * marginScore;
    return {
      score: Math.round(score * 1000) / 1000, priceScore: Math.round(priceScore * 1000) / 1000,
      fitScore: Math.round(fitScore * 1000) / 1000, marginScore: Math.round(marginScore * 1000) / 1000,
      advPct: advPct == null ? null : Math.round(advPct * 10) / 10,
      perKg: perKg == null ? null : Math.round(perKg),
    };
  }
  /** 작형 하나를 고를 때: 추천순이면 점수 우선(같은 가온·적기 조건 안에서), 여유순이면 여유일 우선 */
  function betterCandidate(cand, best, sortMode) {
    if (cand.needHeat !== best.needHeat) return !cand.needHeat;
    if (cand.outOfWindow !== best.outOfWindow) return !cand.outOfWindow;
    if (sortMode === 'margin') return cand.marginDays > best.marginDays;
    if (cand.hasPrice !== best.hasPrice) return cand.hasPrice;
    if (cand.score !== best.score) return cand.score > best.score;
    return cand.marginDays > best.marginDays;
  }

  /** recommendByDate(dateStr, crops, market, opts) → 그 날 하우스가 비면 심을 수 있는 후보
   * opts: {heating, region, today, toleranceDays(기본 7), allowOutOfWindow(bool), sort:'recommend'(기본)|'margin',
   *        prepDays(기본 0, 0~30)}
   * prepDays > 0이면 하우스가 비는 날(dateStr)에 prepDays일을 더한 날(actualSowDate)을 실제 파종일로 보고 계산한다.
   * 기본 추천순: 가온 불필요 → 공식 파종기 안 → 시세 확인 작물 → 시세(수확기 평균가·연평균 대비 우위)·적기 적합도·안전 여유 점수
   * sort:'margin' 이면 예전처럼 마감선 여유일 내림차순.
   */
  function recommendByDate(dateStr, crops, market, opts) {
    opts = opts || {};
    const houseFree = new Date(dateStr + 'T00:00:00Z');
    if (isNaN(houseFree)) return [];
    const prepDays = normalizePrepDays(opts.prepDays);
    // 하우스가 비는 날 + 밭 준비 기간 = 실제 파종일
    const D0 = prepDays > 0 ? addDays(houseFree, prepDays) : houseFree;
    const heating = opts.heating || 'unheated';
    const region = opts.region || 'central';
    const tol = opts.toleranceDays == null ? 7 : opts.toleranceDays;
    const sortMode = opts.sort === 'margin' ? 'margin' : 'recommend';
    const out = [];
    const dDoy = doy(D0);
    for (const crop of crops) {
      const me = crop.market ? market[crop.market] : null;
      const series = marketSeries(me, 'normal');
      const forms = rankForms(crop, heating);
      let best = null;
      for (let fi = 0; fi < forms.length; fi += 1) {
        const form = forms[fi];
        const tmpl = formTemplate(form);
        if (!tmpl) continue;
        const offStart = doy(tmpl.baseStart); const offEnd = doy(tmpl.baseEnd);
        const span = ((offEnd - offStart) + 365) % 365;
        const rel = ((dDoy - offStart) + 365) % 365;
        let windowDiff = 0; // 0=공식 파종기 안, 음수=시작 전 N일, 양수=종료 후 N일
        const inOfficial = rel <= span;
        if (!inOfficial) {
          const before = rel - 365; // 시작 전(음수)
          const after = rel - span; // 종료 후(양수)
          windowDiff = (Math.abs(before) <= Math.abs(after)) ? before : after;
          if (Math.abs(windowDiff) > tol && !opts.allowOutOfWindow) continue;
        }
        const dl = findDeadline(form, tmpl, series);
        const rg = REGION[region] || REGION.central;
        const heated = heating === 'heated';
        // 공식 수확기가 끝나는 날(가장 가까운 다음 도래)
        const hEndDoy = doy(tmpl.harvestRange.end);
        let officialHEnd = shiftToDoy(D0.getUTCFullYear(), hEndDoy);
        if (diffDays(officialHEnd, D0) < 0) officialHEnd = shiftYears(officialHEnd, 1);
        // 1차 추정 생육일수로 작기 구간을 잡아 한겨울(12~2월) 겹침을 판정
        const grow0 = Math.max(5, Math.round(tmpl.growDays * (heated ? 0.90 : 1) * rg.grow));
        let he0 = addDays(D0, grow0 + tmpl.harvestDays - 1);
        if (diffDays(officialHEnd, he0) < 0) he0 = officialHEnd;
        const spanDays0 = Math.max(0, diffDays(he0, D0));
        const winter = winterOverlapDays(dDoy, spanDays0) >= WINTER_MIN_DAYS;
        const coldOk = winterCapable(crop, form);
        let heatFactor = 1;
        const notes = [];
        if (heated) { heatFactor = 0.90; notes.push('가온(열풍기): 생육일수 10% 단축'); }
        else if (winter) {
          if (coldOk) { heatFactor = 1.20; notes.push('무가온 겨울 작형: 생육일수 20% 연장(저온)'); }
          else notes.push('무가온으로는 겨울(12~2월) 재배가 어렵습니다 — 가온(열풍기)이 필요합니다.');
        }
        if (region === 'south') notes.push('남부: 노지 출하가 빨라 마감선 10일 앞당김, 생육 5% 단축');
        if (region === 'north') notes.push('북부·강원: 노지 출하가 늦어 마감선 10일 늦춤, 생육 8% 연장');
        const needHeat = heating === 'unheated' && winter && !coldOk;
        const growDaysAdj = Math.max(5, Math.round(tmpl.growDays * heatFactor * rg.grow));
        const harvestStartT = addDays(D0, growDaysAdj);
        let harvestEndT = addDays(harvestStartT, tmpl.harvestDays - 1);
        if (diffDays(officialHEnd, harvestEndT) < 0) harvestEndT = officialHEnd; // 공식 수확기 끝을 넘기지 않음
        if (diffDays(harvestEndT, harvestStartT) < 0) continue; // 공식 수확기가 이미 지남
        // 마감선(가장 가까운 다음 도래) — 권역 보정(+10/−10일) 반영
        const dlDoyAdj = ((dl.doy - 1 + rg.deadlineDays) % 365 + 365) % 365 + 1;
        let deadlineReal = shiftToDoy(D0.getUTCFullYear(), dlDoyAdj);
        if (diffDays(deadlineReal, D0) < -15) deadlineReal = shiftYears(deadlineReal, 1);
        const margin = diffDays(deadlineReal, harvestEndT);
        if (margin < 0) continue;
        const risk = margin >= 14 ? 'safe' : (margin >= 1 ? 'caution' : 'edge');
        const price = harvestPriceSummary(series, harvestStartT, harvestEndT);
        const cand = {
          cropId: crop.id, cropName: crop.name, group: crop.group, formIndex: crop.forms.indexOf(form), formName: form.name, formType: form.type,
          sow: D0, prepDays, houseFreeDate: houseFree, actualSowDate: D0,
          harvestStart: harvestStartT, harvestEnd: harvestEndT, deadline: deadlineReal,
          marginDays: margin, risk, needHeat, outOfWindow: !inOfficial, windowDiff, withinTolerance: Math.abs(windowDiff) <= tol,
          windowRemain: inOfficial ? Math.max(0, span - rel) / Math.max(1, span) : null,
          growDays: growDaysAdj, harvestDays: tmpl.harvestDays,
          deadlineBasis: dl.basis, deadlineMethod: dl.method || null, deadlineSource: dl.source, weakStart: dl.weakStart || null,
          deadlineMaxPrice: dl.maxPrice || null, deadlineWeakPrice: dl.weakPrice || null,
          deadlinePrice: dl.deadlinePrice || null, deadlineVolumeRatio: dl.volumeRatio != null ? dl.volumeRatio : null,
          series, coldHardy: !!crop.coldHardy, winterCapable: coldOk, winter,
          notes,
          price,
          official: { sow: form.sow || '', plant: form.plant || '', harvest: form.harvest || '', peak: form.peak || '', nursery: form.nursery || '' },
        };
        const sc = scoreRecommendation(cand, tol);
        cand.score = sc.score; cand.priceScore = sc.priceScore; cand.fitScore = sc.fitScore; cand.marginScore = sc.marginScore;
        cand.priceAdvPct = sc.advPct; cand.pricePerKg = sc.perKg;
        cand.hasPrice = !!(price && price.avg > 0);
        if (!best || betterCandidate(cand, best, sortMode)) best = cand;
      }
      if (best) out.push(best);
    }
    out.sort((a, b) => {
      const heat = (a.needHeat ? 1 : 0) - (b.needHeat ? 1 : 0);
      if (heat) return heat;
      const oow = (a.outOfWindow ? 1 : 0) - (b.outOfWindow ? 1 : 0);
      if (oow) return oow;
      if (sortMode === 'margin') {
        if (b.marginDays !== a.marginDays) return b.marginDays - a.marginDays;
      } else {
        const hp = (a.hasPrice ? 0 : 1) - (b.hasPrice ? 0 : 1);
        if (hp) return hp;
        if (b.score !== a.score) return b.score - a.score;
      }
      return b.marginDays - a.marginDays || (b.price ? b.price.avg : 0) - (a.price ? a.price.avg : 0);
    });
    return out;
  }

  /** 이어 심기: 기준일(하우스가 비는 날) 이후 심을 수 있는 후보 — recommendByDate에서 현재 작물 제외
   * opts.prepDays > 0이면 afterDate(하우스가 비는 날) + prepDays를 실제 파종일로 계산한다. */
  function nextCandidates(afterDate, crops, market, opts) {
    const exclude = (opts && opts.excludeIds) || [];
    const dateStr = typeof afterDate === 'string' ? afterDate : ymd(afterDate);
    return recommendByDate(dateStr, crops, market, opts).filter(c => !exclude.includes(c.cropId));
  }

  /** 1년 타임라인 연결: 마지막 수확이 끝난 다음 날(하우스가 비는 날)부터 밭 준비 기간(prepDays) 뒤에
   *  이어 심기 후보 — 실제 파종일 = last.harvestEnd + 1일 + prepDays */
  function chainNext(timeline, crops, market, opts) {
    if (!timeline || !timeline.length) return [];
    const last = timeline[timeline.length - 1];
    const after = addDays(new Date(last.harvestEnd + 'T00:00:00Z'), 1); // 하우스가 비는 날
    const prepDays = normalizePrepDays(opts && opts.prepDays);
    return nextCandidates(after, crops, market, Object.assign({}, opts, { prepDays, excludeIds: timeline.map(t => t.cropId) }));
  }

  /** 여름 휴경/토양소독 구간 찾기: 타임라인의 빈 구간 중 6~8월에 30일 이상 비는 곳 */
  function findFallows(timeline, year) {
    if (!timeline || !timeline.length) return [];
    const sorted = timeline.slice().sort((a, b) => a.sow < b.sow ? -1 : 1);
    const gaps = [];
    const y = year || new Date(sorted[0].sow + 'T00:00:00Z').getUTCFullYear();
    const seasonStart = mk(y, 1, 1); const seasonEnd = mk(y + 1, 1, 1);
    const blocks = sorted.map(t => ({ start: new Date(t.sow + 'T00:00:00Z'), end: new Date(t.harvestEnd + 'T00:00:00Z') }));
    let cursor = blocks[0].start > seasonStart ? seasonStart : blocks[0].start;
    for (const b of blocks) {
      if (diffDays(b.start, cursor) >= 30) gaps.push({ start: cursor, end: addDays(b.start, -1) });
      if (diffDays(b.end, cursor) > 0) cursor = addDays(b.end, 1);
    }
    if (diffDays(seasonEnd, cursor) >= 30) gaps.push({ start: cursor, end: addDays(seasonEnd, -1) });
    return gaps.filter(g => {
      // 6~8월과 겹치는 구간
      const ys = g.start.getUTCFullYear();
      const jun = mk(ys, 6, 1); const sep = mk(ys, 9, 1);
      return diffDays(g.end, jun) >= 0 && diffDays(sep, g.start) >= 0;
    }).map(g => ({ start: ymd(g.start), end: ymd(g.end), isSummer: true, days: diffDays(g.end, g.start) + 1 }));
  }

  /** 직접 계산: 작물 없이 입력값만으로 역산 */
  function planCustom(opts) {
    opts = opts || {};
    const today = opts.today || new Date();
    const growDays = Math.max(1, Math.round(+opts.growDays || 60));
    const harvestDays = Math.max(1, Math.round(+opts.harvestDays || 30));
    const dl = new Date((opts.deadline || ymd(addDays(today, 90))) + 'T00:00:00Z');
    const harvestEnd = dl; const harvestStart = addDays(harvestEnd, -(harvestDays - 1));
    const sow = addDays(harvestStart, -growDays);
    const todayUTC = mk(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate());
    return {
      ok: true, custom: true, growDays, harvestDays, dates: { sow, plant: sow, harvestStart, harvestEnd, deadline: dl },
      feasible: diffDays(harvestEnd, todayUTC) >= 0, startPassed: diffDays(sow, todayUTC) < 0,
      sowPassedDays: -diffDays(sow, todayUTC), daysLeftToDeadline: diffDays(dl, todayUTC),
    };
  }

  /** 첫 화면 ‘지금 심기 좋은 작물’ 바로가기: 오늘 날짜·조건의 날짜로 찾기 추천(추천순) 중
   *  가온이 필요 없고 공식 파종기 안이며 마감선 안에 들어오는 후보를 limit개 고른다.
   * opts: {heating, region, today, limit(기본 5)} */
  function shortcutNowCrops(crops, market, opts) {
    opts = opts || {};
    const today = opts.today || new Date();
    const todayUTC = mk(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate());
    const heating = opts.heating || 'unheated';
    const region = opts.region || 'central';
    const limit = Math.max(1, opts.limit || 5);
    const rec = recommendByDate(ymd(todayUTC), crops, market, { heating, region, today: todayUTC, allowOutOfWindow: false });
    const out = [];
    for (const r of rec) {
      if (r.needHeat || r.outOfWindow) continue;
      out.push({
        cropId: r.cropId, cropName: r.cropName, formName: r.formName, formType: r.formType,
        marginDays: r.marginDays, risk: r.risk, score: r.score,
        avg: r.price ? r.price.avg : null, unit: r.price ? r.price.unit : '',
        normalName: r.price ? r.price.normalName : '', priceAdvPct: r.priceAdvPct,
        harvestStart: ymd(r.harvestStart), harvestEnd: ymd(r.harvestEnd), deadline: ymd(r.deadline),
      });
      if (out.length >= limit) break;
    }
    return out;
  }

  /** 안전 여유 등급 */
  function riskOf(marginDays) {
    if (marginDays >= 14) return { key: 'safe', label: '안전', desc: '마감선까지 ' + marginDays + '일 여유' };
    if (marginDays >= 1) return { key: 'caution', label: '주의', desc: '마감선까지 ' + marginDays + '일 (촉박)' };
    if (marginDays === 0) return { key: 'edge', label: '경계', desc: '공식 성출하기·수확기 종료와 맞닿음' };
    return { key: 'danger', label: '위험', desc: '노지 출하·가격 하락 구간과 겹침' };
  }

  return {
    DAY, YEAR0, PART_LABEL, REGION_LABEL, HEAT_LABEL, REGION, PREP_DAYS_DEFAULT, PREP_DAYS_MAX, normalizePrepDays,
    mk, addDays, diffDays, ymd, mdd, koDate, koDateY, doy, mdOfDoy, shiftYears,
    resolveRange, midOfRange, rangeText, periodOfDoy, doyOfPeriod,
    formTemplate, marketSeries, findDeadline, volumePressure, adjustFactors, rankForms,
    periodLabel, marketBestPeriod, harvestPriceSummary, officialSowDates, cropDirection,
    planCrop, recommendByDate, nextCandidates, chainNext, findFallows, planCustom, riskOf, shortcutNowCrops,
    _internal: { partBounds, cyclicDiff, isWinterSpan, winterOverlapDays, winterCapable, scoreRecommendation, pricePerKgOf, shiftToDoy, fmtNum },
  };
});
