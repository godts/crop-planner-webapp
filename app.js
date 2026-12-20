/* 하우스 작부달력 — 화면 (외부 라이브러리 없음) */
(function () {
  'use strict';
  const CC = window.CropCalc;
  const DATA = window.APP_DATA;
  const crops = DATA.crops;
  const market = DATA.market;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const nowLocal = new Date();
  const TODAY = CC.mk(nowLocal.getFullYear(), nowLocal.getMonth() + 1, nowLocal.getDate());
  const TODAY_ISO = CC.ymd(TODAY);
  const cropById = id => crops.find(c => c.id === id);

  const state = {
    tab: 'crop', heating: 'unheated', region: 'central',
    cropId: 'zucchini', formIndex: null, custom: null,
    grp: '전체', q: '',
    date: CC.ymd(CC.addDays(TODAY, 1)), allowOut: false, dateSort: 'recommend',
    prepDays: CC.PREP_DAYS_DEFAULT, // 밭 준비 기간(일) — 화면 기본 14일, 0~30일
    dateShowAll: false, dateSig: '',
    timeline: [], seriesWhich: 'normal', gran: 'month',
    lastCands: [],
    nextShowAll: false, nextSig: '',
    recentCrops: [], nowCache: { sig: '', list: [] },
  };
  // 날짜로 찾기·이어 심기 후보는 기본 5개만 보이고 ‘더 보기’로 펼친다
  const CAND_PAGE = 5;
  // 첫 화면 ‘자주 찾는 작물’ 고정 칩
  const FREQ_CROPS = ['zucchini', 'naengi', 'godeulppagi', 'cilantro', 'spinach', 'lettuce'];

  const GROUPS = ['전체', '과채', '엽채', '근채', '조미', '서류', '특용/산채', '기타'];
  // 한글 초성 검색용(예: ㄱㄷㅃㄱ → 고들빼기)
  const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  function chosung(s) {
    let out = '';
    for (const ch of String(s || '')) {
      const c = ch.charCodeAt(0);
      if (c >= 0xAC00 && c <= 0xD7A3) out += CHO[Math.floor((c - 0xAC00) / 588)];
      else out += ch;
    }
    return out;
  }
  const squashStr = s => String(s || '').replace(/\s+/g, '');
  function matchCrop(c, q) {
    if (!q) return true;
    const t = squashStr(q);
    if (squashStr(c.name).includes(t)) return true;
    if (chosung(c.name).includes(t)) return true;
    if ((c.note || '').includes(q)) return true;
    if (c.id.includes(t)) return true;
    return (c.forms || []).some(f => squashStr(f.name).includes(t) || chosung(f.name).includes(t));
  }
  const TL_COLORS = ['#2b7a4b', '#d99a1f', '#3b6fd4', '#c0504d', '#7a5bc7', '#2a9aa8', '#b5651d', '#5e8d3a'];

  // ---------- 헤더 조건 ----------
  function bindCond() {
    $('#segHeat').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      state.heating = b.dataset.v; state.custom = null; refreshCond(); renderAll();
    });
    $('#segRegion').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      state.region = b.dataset.v; refreshCond(); renderAll();
    });
    $('#tabs').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      state.tab = b.dataset.tab;
      if (state.tab === 'timeline' && state.timeline.length === 0) seedTimelineFromCurrent();
      refreshTabs(); renderAll();
    });
  }
  function refreshCond() {
    $$('#segHeat button').forEach(b => b.classList.toggle('on', b.dataset.v === state.heating));
    $$('#segRegion button').forEach(b => b.classList.toggle('on', b.dataset.v === state.region));
  }
  function refreshTabs() {
    $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === state.tab));
    ['crop', 'date', 'timeline'].forEach(t => { $('#panel-' + t).hidden = (state.tab !== t); });
  }

  // ---------- 공통: 후보 목록 HTML ----------
  function won(n) { return Math.round(n).toLocaleString('ko-KR'); }
  function normalShort(name) {
    const s = String(name || '');
    if (/2021~2025\s*평균/.test(s)) return '2021~2025년';
    return s || '평년';
  }
  function trendPhrase(tr, long) {
    if (!tr) return '';
    if (tr.dir === 'up') return long ? `수확기 후반으로 갈수록 +${tr.pct}% 상승` : `수확기 후반 ↗${tr.pct}%`;
    if (tr.dir === 'down') return long ? `수확기 후반으로 갈수록 ${tr.pct}% 하락` : `수확기 후반 ↘${tr.pct}%`;
    return long ? '수확기 가격은 평탄' : '수확기 가격 평탄';
  }
  /** 날짜로 찾기 카드 안 추천 근거 줄: 적기 · 수확기 시세 · 마감선 근거 */
  function candidateReasonHtml(r) {
    const rows = [];
    const off = r.official || {};
    const offTx = off.sow || off.plant || off.nursery || '';
    let fit;
    if (r.outOfWindow) fit = `공식 파종기 ${r.windowDiff > 0 ? '종료 ' + r.windowDiff + '일 후' : '시작 ' + (-r.windowDiff) + '일 전'}${r.withinTolerance ? ' (허용 ±7일 이내)' : ' (벗어남)'} (${offTx})`;
    else if (r.windowDiff === 0) fit = `공식 파종기 안 (${offTx})`;
    else if (r.windowDiff < 0) fit = `공식 파종기 시작 ${-r.windowDiff}일 전 (${offTx})`;
    else fit = `공식 파종기 종료 ${r.windowDiff}일 후 (${offTx})`;
    const winterNote = r.needHeat ? ' · 가온 필요'
      : ((r.winterCapable && r.winter) ? ' · 내한성 있어 무가온 겨울 가능' : '');
    rows.push(`<span class="cr"><b>적기</b>${esc(fit + winterNote)}</span>`);
    if (r.price) {
      const p = r.price;
      rows.push(`<span class="cr"><b>수확기 시세</b>${esc(p.normalName)} 평균 <b>${won(p.avg)}${esc(p.unit)}</b>${r.priceAdvPct != null ? ` (연평균 대비 ${r.priceAdvPct > 0 ? '+' : ''}${esc(String(r.priceAdvPct))}%)` : ''} · 최고 ${esc(p.peak.label)} ${won(p.peak.price)}${esc(p.unit)}${p.trend ? ' · ' + esc(trendPhrase(p.trend, false)) : ''}</span>`);
    } else {
      rows.push(`<span class="cr"><b>수확기 시세</b>${r.series ? '경락가 통계 부족' : '도매시장 통계 없음'} — 공식 성출하기 기준</span>`);
    }
    if (r.deadlineBasis === 'market-weak' && r.weakStart) {
      rows.push(`<span class="cr"><b>마감선</b>${esc(r.weakStart)}부터 ${esc(r.deadlineSource || '평년 순별 반입량이 늘고 순별 평균가격이 고점 대비 내려가는 지점 직전')}</span>`);
    } else {
      rows.push(`<span class="cr"><b>마감선</b>${r.series && r.deadlineBasis === 'official-peak' ? '뚜렷한 반입량 급증·가격 하락 교차점이 없어 ' : ''}농사로 공식 성출하기 종료 기준</span>`);
    }
    return `<span class="c-reasons" hidden>${rows.join('')}</span>`;
  }
  /** 날짜 후보 카드 한 줄 요약: 적기 · 평년 시세 · 마감선 */
  function candidateSummary(r) {
    const parts = [];
    if (r.outOfWindow) parts.push(`공식 시기 ${r.windowDiff > 0 ? '+' : ''}${r.windowDiff}일`);
    else if (r.windowDiff === 0) parts.push('적기');
    else if (r.windowDiff < 0) parts.push(`적기 ${-r.windowDiff}일 전`);
    else parts.push(`적기 ${r.windowDiff}일 후`);
    if (r.price) parts.push(`평년 ${won(r.price.avg)}${r.price.unit}${r.priceAdvPct != null ? ` (연평균 대비 ${r.priceAdvPct > 0 ? '+' : ''}${r.priceAdvPct}%)` : ''}`);
    else parts.push(r.series ? '시세 통계 부족' : '시세 없음');
    parts.push(`${CC.mdd(r.deadline)} 마감`);
    return parts.join(' · ');
  }

  function candidateHtml(r, idx, source) {
    const risk = CC.riskOf(r.marginDays);
    const badges = [];
    badges.push(`<span class="badge ${risk.key}">${esc(risk.label)}</span>`);
    if (r.needHeat) badges.push('<span class="badge heat">가온 필요</span>');
    if (r.outOfWindow) badges.push(`<span class="badge heat">공식 시기 ${r.windowDiff > 0 ? '+' : ''}${r.windowDiff}일</span>`);
    const marginText = r.marginDays >= 0 ? `D+${r.marginDays}` : 'D' + r.marginDays;
    const sowTx = r.prepDays ? `파종 ${CC.mdd(r.sow)} · ` : '';
    return `<div class="cand" data-cand="${idx}" data-src="${source}">
      <button type="button" class="c-pick" aria-label="${esc(r.cropName)} ${esc(r.formName)} 작물로 찾기 결과 보기">
        <span>
          <span class="c-name">${esc(r.cropName)}<small>${esc(r.formName)}</small></span>
          <span class="c-harv">${sowTx}예상 수확 ${CC.mdd(r.harvestStart)} ~ ${CC.mdd(r.harvestEnd)} · 마감선 ${CC.koDate(r.deadline)}</span>
          <span class="c-meta">${badges.join('')}</span>
        </span>
        <span class="c-right">
          <span class="c-margin">${marginText}<small>마감 여유</small></span>
        </span>
      </button>
      <span class="c-sumrow">
        <span class="c-sum">${esc(candidateSummary(r))}</span>
        <button type="button" class="c-toggle" aria-expanded="false">근거 보기</button>
      </span>
      ${candidateReasonHtml(r)}
    </div>`;
  }
  /** 후보 카드 ‘근거 보기/접기’ 토글 (기본 접힘) */
  function bindCandToggles(root) {
    root.querySelectorAll('.cand .c-toggle').forEach(tg => {
      tg.addEventListener('click', e => {
        e.stopPropagation();
        const card = tg.closest('.cand');
        const rs = card ? card.querySelector('.c-reasons') : null;
        if (!rs) return;
        const open = rs.hidden;
        rs.hidden = !open;
        tg.textContent = open ? '근거 접기' : '근거 보기';
        tg.setAttribute('aria-expanded', open ? 'true' : 'false');
        card.classList.toggle('open', open);
      });
    });
  }
  /** 후보 카드 클릭 → 작물로 찾기 결과로 이동 */
  function bindCandPick(root, onPick) {
    root.querySelectorAll('.cand').forEach(el => {
      el.addEventListener('click', e => {
        if (e.target.closest('.c-toggle')) return;
        onPick(el);
      });
    });
  }

  // ---------- 작물로 찾기 ----------
  function renderCropChips() {
    const grpBox = $('#grpChips');
    const countOf = g => g === '전체' ? crops.length : crops.filter(c => c.group === g).length;
    grpBox.innerHTML = GROUPS.map(g => `<button type="button" data-grp="${g}" class="${g === state.grp ? 'on' : ''}" title="${countOf(g)}종">${g}<span class="gc">${countOf(g)}</span></button>`).join('');
    const q = state.q.trim();
    const list = crops.filter(c => (state.grp === '전체' || c.group === state.grp) && matchCrop(c, q));
    const box = $('#cropChips');
    const cnt = $('#chipCount');
    if (cnt) cnt.textContent = q || state.grp !== '전체' ? `${list.length}종 / 전체 ${crops.length}종` : `전체 ${crops.length}종`;
    if (!list.length) { box.innerHTML = '<div class="empty">검색 결과가 없습니다. 아래 ‘목록에 없는 작물 직접 계산’에 생육일수·수확기간·마감일을 넣어 역산할 수도 있어요.</div>'; return; }
    box.innerHTML = list.map(c => `<button type="button" data-crop="${c.id}" class="${c.id === state.cropId ? 'on' : ''}${(c.forms || []).length ? '' : ' muted'}" title="${esc(c.group)}${(c.forms || []).length ? '' : ' · 시기 수치 없음'}${c.market ? ' · 도매시장 통계 있음' : ''}">${esc(c.name)}</button>`).join('');
  }

  // ---------- 첫 화면 바로가기 칩 ----------
  function loadRecent() {
    try {
      const arr = JSON.parse(localStorage.getItem('cpRecentCrops') || '[]');
      if (Array.isArray(arr)) state.recentCrops = arr.filter(id => cropById(id)).slice(0, 3);
    } catch (e) { state.recentCrops = []; }
  }
  function rememberCrop(id) {
    if (!cropById(id)) return;
    state.recentCrops = [id].concat(state.recentCrops.filter(x => x !== id)).slice(0, 3);
    try { localStorage.setItem('cpRecentCrops', JSON.stringify(state.recentCrops)); } catch (e) {}
  }
  function nowCropsList() {
    const sig = `${TODAY_ISO}|${state.heating}|${state.region}`;
    if (state.nowCache.sig !== sig) {
      state.nowCache = {
        sig,
        list: CC.shortcutNowCrops(crops, market, { heating: state.heating, region: state.region, today: TODAY, limit: 5 }),
      };
    }
    return state.nowCache.list;
  }
  /** 작물로 찾기 맨 위: 지금 심기 좋은 작물 · 자주 찾는 작물 · 최근 찾은 작물 */
  function renderQuickChips() {
    const box = $('#quickBox');
    if (!box) return;
    const cond = $('#quickNowCond');
    if (cond) cond.textContent = `${CC.HEAT_LABEL[state.heating]} · ${CC.REGION_LABEL[state.region]}`;
    const nowEl = $('#quickNow');
    if (nowEl) {
      const list = nowCropsList();
      nowEl.innerHTML = list.length
        ? list.map(x => `<button type="button" data-quick="${x.cropId}" class="${x.cropId === state.cropId ? 'on' : ''}" title="${esc(x.formName)} · 마감 여유 ${x.marginDays}일${x.avg != null ? ` · 평년 ${won(x.avg)}${esc(x.unit)}` : ''}">${esc(x.cropName)}</button>`).join('')
        : '<span class="quick-empty">지금 조건에서 바로 심을 후보가 없습니다.</span>';
    }
    const freqEl = $('#quickFreq');
    if (freqEl) {
      freqEl.innerHTML = FREQ_CROPS.map(cropById).filter(Boolean)
        .map(c => `<button type="button" data-quick="${c.id}" class="${c.id === state.cropId ? 'on' : ''}" title="${esc(c.group)}">${esc(c.name)}</button>`).join('');
    }
    const recRow = $('#quickRecentRow');
    const recEl = $('#quickRecent');
    if (recRow && recEl) {
      const recList = state.recentCrops.map(cropById).filter(Boolean);
      recRow.hidden = recList.length === 0;
      recEl.innerHTML = recList.map(c => `<button type="button" data-quick="${c.id}" class="${c.id === state.cropId ? 'on' : ''}">${esc(c.name)}</button>`).join('');
    }
  }
  /** 바로가기 칩: 검색어를 채우고 그 작물 결과를 바로 연 뒤 결과 카드로 스크롤 */
  function quickSelectCrop(id) {
    const crop = cropById(id);
    if (!crop) return;
    state.tab = 'crop';
    state.cropId = id; state.formIndex = null; state.custom = null;
    state.q = crop.name; state.grp = '전체';
    const inp = $('#cropSearch');
    if (inp) inp.value = crop.name;
    rememberCrop(id);
    refreshTabs(); renderCropPanel();
    const card = $('#cropResult .res-card') || $('#cropResult');
    if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function planOpts() {
    const opts = { heating: state.heating, region: state.region, today: TODAY };
    if (state.formIndex != null) opts.formIndex = state.formIndex;
    if (state.custom) opts.custom = state.custom;
    return opts;
  }
  function planForState(crop) {
    return CC.planCrop(crop, crop.market ? market[crop.market] : null, planOpts());
  }

  /** 작물로 찾기 상단: 앞으로의 방향 블록 */
  function buildDirectionHtml(d) {
    if (!d || !d.ok) return '';
    const F = dt => CC.koDate(dt);
    const t = d.target; const cur = d.cur;
    let tag = ''; let cls = ''; let main = ''; let sub = '';
    if (d.status === 'now') {
      tag = '지금 심기 좋음'; cls = 'now';
      const days = CC.diffDays(cur.sow, TODAY);
      main = `지금(또는 ${F(cur.sow)}까지) 심으면 첫 수확을 ${F(cur.harvestStart)}경부터 시작해 노지 출하 마감선(${F(cur.deadline)}) 전에 수확·판매를 마칠 수 있습니다.`;
      const offTx = t.official.sow || t.official.plant || '';
      if (cur.alignment === 'inside') sub = `농사로 공식 파종기(${offTx}) 안이고, 계산상 파종 마감일까지 ${days}일 여유가 있습니다.`;
      else if (cur.alignment === 'early') sub = `마감선 안에 끝내려면 공식 파종기(${offTx})보다 ${cur.alignDays}일 앞당겨 심어야 합니다. 파종 마감일까지 ${days}일 여유.`;
      else sub = `공식 파종기(${offTx})는 지났지만, 계산상 파종 마감일까지 ${days}일 남아 있습니다.`;
    } else if (d.status === 'next') {
      tag = '지금은 늦음 · 다음 시기'; cls = 'next';
      const yr = t.yearsAhead > 0 ? `${t.sow.getUTCFullYear()}년 ` : '';
      const F2 = dt => (t.yearsAhead > 0 ? `${dt.getUTCFullYear()}년 ` : '') + F(dt);
      const why = cur.startPassed ? `${esc(cur.formName)} 파종 마감일이 ${cur.sowPassedDays}일 지났습니다. ` : '';
      main = `${why}다음에 가장 먼저 돌아오는 <b>${esc(t.formName)}</b> 파종 시기(${yr}${F(t.sow)}경)에 맞추는 방향이 좋습니다.`;
      sub = `그때 심으면 첫 수확 ${F2(t.harvestStart)}경~${F2(t.harvestEnd)}, 마감선 ${F2(t.deadline)} 안에 수확·판매를 마칩니다.`;
      if (t.officialSow) sub += ` 공식 파종기는 ${F(t.officialSow.start)}경~${F(t.officialSow.end)}경.`;
      if (t.needHeat && d.heating === 'unheated') sub += ' 이 작형은 무가온으로는 어려워 가온(열풍기)이 필요합니다.';
    } else if (d.status === 'heat') {
      tag = '가온 필요'; cls = 'heat';
      main = `선택한 ${esc(cur.formName)}은 무가온으로 겨울을 나기 어려워 지금 시기에는 가온(열풍기)이 필요합니다.`;
      sub = `가온으로 바꾸면 지금(또는 ${F(cur.sow)}까지) 파종해 ${F(cur.harvestStart)}~${F(cur.harvestEnd)} 수확, 마감선 ${F(cur.deadline)} 안에 마칠 수 있습니다.`;
      const nu = d.nextUsable;
      if (nu && nu.formIndex !== cur.formIndex) {
        const y2 = nu.yearsAhead > 0 ? `${nu.sow.getUTCFullYear()}년 ` : '';
        sub += ` 무가온에서는 ${esc(nu.formName)} ${y2}${F(nu.sow)}경 파종이 다음 시기입니다.`;
      }
    } else {
      tag = '파종 시기 확인 필요'; cls = 'late';
      main = '지금 조건에서 1년 안에 수확을 마칠 수 있는 파종 시기를 찾지 못했습니다. ‘직접 보정’에서 생육일수를 확인하세요.';
    }
    let best = '';
    if (d.bestByPrice) {
      const b = d.bestByPrice;
      const yb = b.yearsAhead > 0 ? `${b.sow.getUTCFullYear()}년 ` : '';
      if (b.sameAsTarget) {
        best = `현재 조건에서 시세까지 보면 ${esc(b.formName)}이(가) 가장 유리합니다 — 수확기 평균 ${won(b.avg)}${esc(b.unit)}.`;
      } else {
        best = `앞으로 돌아오는 작형 중 시세로는 <b>${esc(b.formName)}</b>(${yb}${F(b.sow)}경 파종 · 수확기 평균 ${won(b.avg)}${esc(b.unit)})이(가) 더 유리합니다.`;
      }
    }
    return `<div class="dir-box ${cls}">
      <div class="dir-head"><span class="dir-tag ${cls}">${esc(tag)}</span><b>앞으로의 방향</b></div>
      <p class="dir-main">${main}</p>
      ${sub ? `<p class="dir-sub">${sub}</p>` : ''}
      ${best ? `<p class="dir-best">${best}</p>` : ''}
    </div>`;
  }

  /** 작물로 찾기 추천 근거 한 줄 요약: 재배시기 · 평년 시세 · 마감선 */
  function cropReasonSummary(d) {
    const t = d.target;
    const off = t.official || {};
    const parts = [];
    if (off.sow) parts.push(`씨뿌림 ${off.sow}`);
    else if (off.plant) parts.push(`아주심기 ${off.plant}`);
    else if (off.harvest) parts.push(`수확기 ${off.harvest}`);
    if (d.price) parts.push(`평년 ${won(d.price.avg)}${d.price.unit}`);
    else parts.push(d.hasMarket ? '시세 통계 부족' : '시세 없음');
    const yq = t.yearsAhead > 0 ? `${t.deadline.getUTCFullYear()}년 ` : '';
    parts.push(`${yq}${CC.mdd(t.deadline)} 마감`);
    return parts.join(' · ');
  }

  /** 작물로 찾기 상단: 추천 근거 블록 — 한 줄 요약은 항상, 상세 근거는 ‘근거 보기’로 펼침 */
  function buildReasonHtml(d) {
    if (!d || !d.ok) return '';
    const t = d.target;
    const rows = [];
    const off = t.official || {};
    const adj = (t.adjustments || []).filter(s => !/파종·정식 시기 수치가 없어/.test(s));
    const schedParts = [];
    if (off.sow) schedParts.push(`씨뿌림 ${off.sow}`);
    if (off.plant) schedParts.push(`아주심기 ${off.plant}`);
    if (off.harvest) schedParts.push(`수확기 ${off.harvest}`);
    if (off.peak) schedParts.push(`성출하기 ${off.peak}`);
    rows.push({
      k: '재배시기',
      v: `농사로 표준영농작업력 ‘${esc(t.formName)}’ — ${esc(schedParts.join(' · ') || '-')}. 조건 보정: ${esc(CC.HEAT_LABEL[d.heating])} · ${esc(CC.REGION_LABEL[d.region])} — ${esc(adj.length ? adj.join(' · ') : '추가 보정 없음')}`,
    });
    if (d.price) {
      const p = d.price;
      const tr = trendPhrase(p.trend, true);
      let best = '';
      if (d.bestPeriod) best = `평균 경락가가 가장 높은 구간은 <b>${esc(d.bestPeriod.label)} ${won(d.bestPeriod.price)}${esc(d.bestPeriod.unit)}</b>. `;
      rows.push({
        k: '시세',
        v: `${esc(d.bestPeriod ? d.bestPeriod.normalName : p.normalName)} 기준 — ${best}이 작형 수확기(${CC.mdd(t.harvestStart)}~${CC.mdd(t.harvestEnd)}) 평균은 <b>${won(p.avg)}${esc(p.unit)}</b>${p.peak ? ` · 최고 ${esc(p.peak.label)} ${won(p.peak.price)}${esc(p.unit)}` : ''}${tr ? ` · ${esc(tr)}` : ''}.`,
      });
    } else {
      const noMk = crops.filter(c => !c.market || !market[c.market] || !(CC.marketSeries(market[c.market], 'normal') || {}).priceUnit).length;
      rows.push({ k: '시세', v: d.hasMarket ? '이 작물은 도매시장 반입량 통계만 있고 경락가 통계가 없어 시세 근거를 쓰지 않았습니다.' : `공개 도매시장 경락가 통계가 없는 작물(${crops.length}종 중 ${noMk}종)이라 시세 근거를 쓰지 않았습니다.` });
    }
    const dl = d.deadline || {};
    const TD = dt => (t.yearsAhead > 0 ? `${dt.getUTCFullYear()}년 ` : '') + CC.koDate(dt);
    if (dl.basis === 'market-weak' && dl.weakStart) {
      const u = d.price ? d.price.unit : (d.bestPeriod ? d.bestPeriod.unit : '');
      if (dl.method === 'cross') {
        rows.push({
          k: '마감선',
          v: `${esc(normalShort(d.price ? d.price.normalName : ''))} 순별 반입량이 늘고(노지 출하 압력) 순별 평균가격이 고점 ${won(dl.maxPrice)}${esc(u)} 대비 20% 이상 내려가는(<b>${won(dl.weakPrice)}${esc(u)}</b>) 교차점인 <b>${esc(dl.weakStart)}</b> 직전을 마감선(${TD(t.deadline)})으로 계산했습니다. 비수기 물량 극소 구간은 제외했습니다.`,
        });
      } else {
        rows.push({
          k: '마감선',
          v: `${esc(normalShort(d.price ? d.price.normalName : ''))} 순별 평균가격이 고점 ${won(dl.maxPrice)}${esc(u)} 대비 25% 아래(${won(dl.weakPrice)}${esc(u)})로 2순 연속 내려가기 시작하는 <b>${esc(dl.weakStart)}</b> 직전을 마감선(${TD(t.deadline)})으로 계산했습니다. 비수기 물량 극소 구간은 제외했습니다.`,
        });
      }
    } else if (d.hasPrice) {
      rows.push({ k: '마감선', v: `반입량 급증과 가격 하락이 겹치는 교차점이 뚜렷하지 않아 농사로 공식 성출하기 종료를 마감선(${TD(t.deadline)})으로 계산했습니다.` });
    } else {
      rows.push({ k: '마감선', v: `공개 도매시장 경락가 통계가 없어 농사로 표준영농작업력의 성출하기(수확기) 종료를 기준으로 마감선(${TD(t.deadline)})을 계산했습니다.` });
    }
    if (d.bestByPrice && !d.bestByPrice.sameAsTarget) {
      const b = d.bestByPrice;
      const yb = b.yearsAhead > 0 ? `${b.sow.getUTCFullYear()}년 ` : '';
      rows.push({
        k: '작형 비교',
        v: `앞으로 돌아오는 작형 중에서는 <b>${esc(b.formName)}</b>(${yb}${CC.koDate(b.sow)}경 파종)의 수확기 평균 경락가가 ${won(b.avg)}${esc(b.unit)}으로 가장 높습니다${b.yearsAhead > 0 ? ' — 다음 순번 기준' : ''}.`,
      });
    }
    return `<div class="reason-box">
      <div class="reason-head">
        <span class="reason-title">추천 근거</span>
        <button type="button" class="reason-toggle" id="btnReasonToggle" aria-expanded="false" aria-controls="cropReasonList">근거 보기</button>
      </div>
      <p class="reason-sum">${esc(cropReasonSummary(d))}</p>
      <ul class="reason-list" id="cropReasonList" hidden>${rows.map(r => `<li><span class="rk">${esc(r.k)}</span><span class="rv">${r.v}</span></li>`).join('')}</ul>
    </div>`;
  }

  function renderCropPanel() {
    renderCropChips();
    renderQuickChips();
    const crop = cropById(state.cropId) || crops[0];
    const p = planForState(crop);
    const host = $('#cropResult');
    if (!p.ok) {
      const why = p.error === 'no-harvest-range'
        ? '수확 시기가 1년 안에 끝나지 않는 작물(다년생·2~3년 차 수확 등)이거나 수확기 수치가 없어 1년 역산이 어렵습니다.'
        : '작형별 파종·수확 시기 수치가 없어 자동 역산이 어렵습니다.';
      host.innerHTML = `<div class="card">
        <h2 class="sec-t" style="margin-top:0">${esc(crop.name)}<span class="thin">${esc(crop.group)}</span></h2>
        ${crop.note ? `<p class="hint">${esc(crop.note)}</p>` : ''}
        <p class="warnline danger">${why} 아래 <b>직접 계산</b>에 생육일수·수확기간·마감일을 넣으면 바로 역산해 타임라인에 담을 수 있습니다.</p>
        <div class="acts"><button type="button" class="btn" id="btnGoCustom">이 작물로 직접 계산하기</button></div>
        ${(crop.forms || []).length ? `<details class="fold"><summary>농사로 공식 자료(참고)</summary><div class="fold-body"><table class="off"><thead><tr><th>작형</th><th>씨뿌림</th><th>아주심기</th><th>수확기</th><th>성출하기</th></tr></thead><tbody>${crop.forms.map(f => `<tr><td>${esc(f.name)}</td><td>${esc(f.sow || '-')}</td><td>${esc(f.plant || '-')}</td><td>${esc(f.harvest || '-')}</td><td>${esc(f.peak || '-')}</td></tr>`).join('')}</tbody></table><p class="hint">출처: ${esc(crop.source || '')}</p></div></details>` : ''}
      </div>`;
      const b = $('#btnGoCustom');
      if (b) b.addEventListener('click', () => openCustomFor(crop.name));
      return;
    }
    const risk = CC.riskOf(p.daysLeftToDeadline);
    const F = d => CC.koDate(d);
    const FY = d => `<small>${d.toISOString().slice(0, 4)}년</small>`;
    const dir = CC.cropDirection(crop, crop.market ? market[crop.market] : null, planOpts());
    const dirHtml = buildDirectionHtml(dir);
    const reasonHtml = buildReasonHtml(dir);
    const warn = [];
    if (p.needHeat) warn.push(`<div class="warnline"><b>가온(열풍기) 필요</b> — ${esc(crop.name)}은(는) 무가온으로 겨울(12~2월)을 나기 어렵습니다. 위에서 ‘가온(열풍기)’을 골라 보세요.</div>`);
    if (p.startPassed) warn.push(`<div class="warnline"><b>파종 시기가 지났습니다</b> — 이 작형의 파종 마감일(계산값)이 ${p.sowPassedDays}일 전입니다. ‘직접 보정’에서 생육일수를 줄이거나 마감일을 늦춰 다시 계산하거나, 아래 다른 작형을 고르세요.</div>`);
    if (p.alignment === 'early') warn.push(`<div class="warnline ok">농사로 공식 파종기보다 <b>${p.alignDays}일 이릅니다</b> (${esc(p.official.sow || p.official.plant || '-')}). 노지 출하 전에 끝내려면 이만큼 앞당겨야 한다는 뜻입니다.</div>`);
    if (p.alignment === 'late') warn.push(`<div class="warnline">농사로 공식 파종기보다 <b>${p.alignDays}일 늦습니다</b> (${esc(p.official.sow || p.official.plant || '-')}). 마감선 안에 들어오는지 다시 확인하세요.</div>`);
    if (p.deadlineBasis === 'official-peak') warn.push(`<div class="warnline">${crop.market ? '도매시장 통계에서 반입량 급증과 가격 하락이 겹치는 교차점을 찾지 못해' : '이 작물은 도매시장 통계가 없어'} 마감선을 <b>${esc(p.deadlineSource)}</b>로 잡았습니다.</div>`);
    if (p.noSowInfo) warn.push(`<div class="warnline"><b>파종·정식 시기 수치가 없는 작형</b>입니다(다년생 산채·약초 등 수확기만 표기). 생육일수 70일 기본값으로 계산했으니 ‘직접 보정’에서 실제 생육일수를 넣으세요.</div>`);
    if (typeof state.formIndex !== 'number' && p.alternates) {
      const skipped = p.alternates.find(a => a.formIndex !== p.formIndex && a.startPassed && a.feasible === false) || p.alternates.find(a => a.formIndex < p.formIndex && a.startPassed);
      if (skipped) warn.push(`<div class="warnline"><b>${esc(skipped.formName)}</b> — 파종 마감일 ${esc(skipped.sow)}이 이미 지나 자동으로 <b>${esc(p.formName)}</b>을 골랐습니다. 아래 작형 버튼으로 바꿔 볼 수 있습니다.</div>`);
    }

    const altHtml = (p.alternates || []).map(a => `<button type="button" data-form="${a.formIndex}" class="${a.formIndex === p.formIndex ? 'on' : ''}" title="파종 ${a.sow} · 수확 ${a.harvestStart}~${a.harvestEnd}">${esc(a.formName)}${a.needHeat ? ' · 가온' : ''}</button>`).join('');

    const offRows = (crop.forms || []).map(f => `<tr class="${f === crop.forms[p.formIndex] ? 'cur' : ''}">
        <td>${esc(f.name)}</td><td>${esc(f.sow || f.nursery || '-')}</td><td>${esc(f.plant || '-')}</td><td>${esc(f.harvest || '-')}</td><td>${esc(f.peak || '-')}</td></tr>`).join('');
    const tempEntries = Object.entries(crop.temp || {}).filter(([k]) => /적온|분류/.test(k));
    const tempHtml = tempEntries.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');

    const custom = state.custom || {};
    const customDeadline = custom.deadline || CC.ymd(p.dates.deadline);

    host.innerHTML = `
    <div class="res-grid">
      <div class="card res-card">
        <div class="res-top">
          <h2 class="res-name">${esc(crop.name)}</h2>
          <span class="badge form">${esc(p.formName)}</span>
          <span class="badge ${p.needHeat ? 'heat' : 'ok'}">${esc(CC.HEAT_LABEL[state.heating])}</span>
          <span class="badge ok">${esc(CC.REGION_LABEL[state.region])}</span>
        </div>
        ${crop.note ? `<p class="hint" style="margin-top:4px">${esc(crop.note)}</p>` : ''}

        ${dirHtml}
        ${reasonHtml}

        <div class="deadline-box">
          <div class="lab">노지 출하·단가 하락 마감선</div>
          <div class="big">${CC.koDateY(p.dates.deadline)}</div>
          <div class="why">${esc(p.deadlineSource)}${p.weakStart ? ` · 약세 시작 ${p.weakStart}` : ''}</div>
        </div>

        <div class="steps">
          <div class="step s1 ${p.dates.sow < TODAY ? 'passed' : ''}"><i>파종 마감일</i><b>${F(p.dates.sow)}</b>${FY(p.dates.sow)}</div>
          <div class="step s2 ${p.dates.plant < TODAY ? 'passed' : ''}"><i>정식(아주심기)</i><b>${F(p.dates.plant)}</b>${FY(p.dates.plant)}</div>
          <div class="step s3"><i>첫 수확 시작</i><b>${F(p.dates.harvestStart)}</b>${FY(p.dates.harvestStart)}</div>
          <div class="step s4"><i>수확·판매 종료</i><b>${F(p.dates.harvestEnd)}</b>${FY(p.dates.harvestEnd)}</div>
        </div>
        <p class="hint">생육일수 <b>${p.growDays}일</b>(파종→첫 수확) · 수확기간 <b>${p.harvestDays}일</b>${p.nurseryDays ? ` · 육묘 <b>${p.nurseryDays}일</b>` : ''} · 마감선까지 <b>${p.daysLeftToDeadline}일</b></p>
        ${warn.join('')}
        ${p.customApplied && p.customApplied.length ? `<div class="warnline ok">직접 보정 적용: ${esc(p.customApplied.join(' · '))}</div>` : ''}

        <div class="form-pick" aria-label="작형 선택">${altHtml}</div>

        <div class="acts">
          <button type="button" class="btn" id="btnAddTl">이 계획을 타임라인에 담기</button>
          <button type="button" class="btn ghost" id="btnGoDate">날짜로 찾기로 보기</button>
        </div>

        <details class="fold">
          <summary>농사로 공식 작형별 출하시기 · 생육적온</summary>
          <div class="fold-body">
            <table class="off">
              <thead><tr><th>작형</th><th>씨뿌림</th><th>아주심기</th><th>수확기</th><th>성출하기</th></tr></thead>
              <tbody>${offRows}</tbody>
            </table>
            ${tempHtml ? `<dl class="kv" style="margin-top:8px">${tempHtml}</dl>` : ''}
            <p class="hint">출처: 농촌진흥청 농사로 농작업일정(표준영농작업력) · ${esc(crop.source || '')}</p>
          </div>
        </details>

        <details class="fold" ${state.custom ? 'open' : ''}>
          <summary>직접 보정 — 생육일수·수확기간·목표 마감일</summary>
          <div class="fold-body">
            <div class="cust">
              <div><label for="cGrow">생육일수(파종→첫 수확)</label><input id="cGrow" type="number" min="5" max="400" value="${custom.growDays != null ? esc(custom.growDays) : p.growDays}"></div>
              <div><label for="cHarv">수확기간(일)</label><input id="cHarv" type="number" min="1" max="300" value="${custom.harvestDays != null ? esc(custom.harvestDays) : p.harvestDays}"></div>
              <div><label for="cDl">목표 출하 마감일</label><input id="cDl" type="date" value="${esc(customDeadline)}"></div>
            </div>
            <div class="acts">
              <button type="button" class="btn sm" id="btnCustApply">직접 계산 적용</button>
              <button type="button" class="btn sm ghost" id="btnCustReset">기본값으로</button>
            </div>
            <p class="cust-note">목록에 없는 작물·농가 품종 차이를 반영할 때 쓰세요. 직접 입력한 값에는 권역·가온 보정계수를 적용하지 않습니다.</p>
          </div>
        </details>
      </div>

      <div class="card chart-card" id="chartCard"></div>
    </div>`;

    // events
    host.querySelectorAll('[data-form]').forEach(b => b.addEventListener('click', () => {
      state.formIndex = +b.dataset.form; renderCropPanel();
    }));
    const rToggle = $('#btnReasonToggle');
    if (rToggle) rToggle.addEventListener('click', () => {
      const list = $('#cropReasonList');
      if (!list) return;
      const open = list.hidden;
      list.hidden = !open;
      rToggle.textContent = open ? '근거 접기' : '근거 보기';
      rToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    $('#btnAddTl').addEventListener('click', () => { addPlanToTimeline(p, crop); });
    $('#btnGoDate').addEventListener('click', () => { state.tab = 'date'; refreshTabs(); renderDatePanel(); window.scrollTo({ top: 0 }); });
    $('#btnCustApply').addEventListener('click', () => {
      state.custom = {
        growDays: $('#cGrow').value ? +$('#cGrow').value : null,
        harvestDays: $('#cHarv').value ? +$('#cHarv').value : null,
        deadline: $('#cDl').value || null,
      };
      renderCropPanel();
    });
    $('#btnCustReset').addEventListener('click', () => { state.custom = null; renderCropPanel(); });
    renderChart(crop, p);
  }

  // ---------- 차트 (SVG) ----------
  function renderChart(crop, plan) {
    const box = $('#chartCard');
    if (!box) return;
    const series = plan.series;
    if (!series) {
      box.innerHTML = `<h2 class="sec-t">도매시장 반입량·경락가</h2>
        <p class="hint">이 작물은 공개 도매시장 통계가 확보되지 않아 그래프가 없습니다. 마감선은 농사로 표준영농작업력의 성출하기 종료를 기준으로 계산했습니다.</p>`;
      return;
    }
    const which = state.seriesWhich;
    const useCur = which === 'cur' && series.cur;
    const gran = state.gran;
    const rows = useCur
      ? (gran === 'month' ? series.cur.monthly : series.cur.periods)
      : (gran === 'month' ? series.monthly : series.periods);
    const name = useCur ? series.cur.name : series.normalName;
    const svg = chartSVG(rows, gran, series);
    const pressure = gran === 'month' && series.monthly ? series.monthly.map(x => x.vol) : null;
    let pressHtml = '';
    if (pressure && pressure.some(v => v != null)) {
      const mx = Math.max.apply(null, pressure.filter(v => v != null));
      pressHtml = `<div class="press-row">${pressure.map(v => {
        const cls = v == null ? '' : (v / mx >= 0.8 ? 'hot' : (v / mx >= 0.55 ? 'mid' : ''));
        return `<span class="${cls}" title="${v == null ? '-' : Math.round(v)}"></span>`;
      }).join('')}</div><div class="press-labels"><span>1월</span><span>노지 출하 압력(월 반입량 80%↑ 주황)</span><span>12월</span></div>`;
    }
    const canCur = !!series.cur;
    box.innerHTML = `
      <div class="chart-top">
        <h2 class="sec-t" style="margin:0">도매시장 반입량·경락가 <span class="thin">${esc(series.label || '')}</span></h2>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <div class="mini-seg" id="segGran">
            <button type="button" data-g="month" class="${gran === 'month' ? 'on' : ''}">월별</button>
            <button type="button" data-g="period" class="${gran === 'period' ? 'on' : ''}">순별</button>
          </div>
          <div class="mini-seg" id="segWhich">
            <button type="button" data-w="normal" class="${!useCur ? 'on' : ''}">${esc(series.normalName.split('(')[0])}</button>
            <button type="button" data-w="cur" class="${useCur ? 'on' : ''}" ${canCur ? '' : 'disabled'}>${canCur ? esc(series.cur.name) : '최근(자료없음)'}</button>
          </div>
        </div>
      </div>
      ${svg}
      <div class="chart-legend">
        <span><i style="background:var(--accent2)"></i>반입량 · ${esc(series.volUnit || '')}</span>
        ${series.priceUnit ? `<span><i class="line" style="background:var(--amber)"></i>평균 경락가 · ${esc(series.priceUnit.split('(')[0].trim())}</span>` : ''}
      </div>
      ${pressHtml}
      <p class="chart-note">${esc(name)}${gran === 'month' ? ' 월별' : ' 순별(초·중·하순)'} 값 · ${esc(series.note || '')}<br>자료: ${esc(series.sourceLabel || 'KREI 농업관측센터 OASIS · 가락도매시장(서울특별시농수산식품공사)')}</p>`;

    box.querySelectorAll('#segGran button').forEach(b => b.addEventListener('click', () => { state.gran = b.dataset.g; renderChart(crop, plan); }));
    box.querySelectorAll('#segWhich button').forEach(b => b.addEventListener('click', () => { if (b.disabled) return; state.seriesWhich = b.dataset.w; renderChart(crop, plan); }));
  }

  function chartSVG(rows, gran, series) {
    const W = 360, H = 196, L = 8, R = 8, T = 12, B = 24;
    const n = rows.length;
    const vols = rows.map(r => r.vol);
    const prices = rows.map(r => r.price);
    const hasVol = vols.some(v => v != null);
    const hasPrice = prices.some(v => v != null);
    const maxV = hasVol ? Math.max.apply(null, vols.map(v => v == null ? 0 : v)) : 0;
    const pv = prices.filter(v => v != null);
    const minP = hasPrice ? Math.min.apply(null, pv) : 0;
    const maxP = hasPrice ? Math.max.apply(null, pv) : 1;
    const plotW = W - L - R, plotH = H - T - B;
    const slot = plotW / n;
    const bw = gran === 'month' ? slot * 0.62 : slot * 0.72;
    let bars = '';
    for (let i = 0; i < n; i += 1) {
      if (vols[i] == null || !maxV) continue;
      const h = Math.max(1, (vols[i] / maxV) * plotH * 0.92);
      const x = L + i * slot + (slot - bw) / 2;
      const y = T + plotH - h;
      bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="var(--accent2)" opacity="0.55"></rect>`;
    }
    let line = '';
    if (hasPrice) {
      const pts = [];
      for (let i = 0; i < n; i += 1) {
        if (prices[i] == null) continue;
        const x = L + i * slot + slot / 2;
        const y = T + plotH - ((prices[i] - minP) / (maxP - minP || 1)) * plotH * 0.9 - plotH * 0.03;
        pts.push([x, y]);
      }
      line = `<polyline points="${pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}" fill="none" stroke="var(--amber)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"></polyline>`;
      const dots = pts.map(p => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="1.6" fill="var(--amber)"></circle>`).join('');
      line += dots;
    }
    // grid
    let grid = '';
    for (let g = 0; g <= 3; g += 1) {
      const y = T + (plotH / 3) * g;
      grid += `<line x1="${L}" y1="${y.toFixed(1)}" x2="${W - R}" y2="${y.toFixed(1)}" stroke="var(--line)" stroke-width="0.6"></line>`;
    }
    // x labels
    let xl = '';
    if (gran === 'month') {
      for (let m = 0; m < 12; m += 1) {
        const x = L + m * slot + slot / 2;
        xl += `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="8.5" fill="var(--ink3)">${m + 1}</text>`;
      }
    } else {
      for (let m = 0; m < 12; m += 1) {
        const x = L + (m * 3 + 1.5) * slot;
        xl += `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="8" fill="var(--ink3)">${m + 1}월</text>`;
      }
    }
    const ymax = hasVol ? Math.round(maxV) : '';
    const ylab = hasVol ? `<text x="${L + 2}" y="${T + 8}" font-size="8" fill="var(--ink3)">최대 ${ymax}${gran === 'month' ? '톤/일' : '톤'}</text>` : '';
    const plab = hasPrice ? `<text x="${W - R - 2}" y="${T + 8}" text-anchor="end" font-size="8" fill="var(--ink3)">가격 ${Math.round(minP).toLocaleString()}~${Math.round(maxP).toLocaleString()}</text>` : '';
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="반입량과 경락가 그래프">${grid}${bars}${line}${xl}${ylab}${plab}</svg>`;
  }

  // ---------- 목록에 없는 작물 직접 계산 ----------
  function openCustomFor(name) {
    const fold = $('#customFold');
    if (!fold) return;
    fold.open = true;
    if (name) $('#ccName').value = name;
    const d = CC.addDays(TODAY, 90);
    if (!$('#ccDl').value) $('#ccDl').value = CC.ymd(d);
    $('#customCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function customInputs() {
    return {
      name: ($('#ccName').value || '').trim() || '직접 입력 작물',
      growDays: $('#ccGrow').value ? +$('#ccGrow').value : 60,
      harvestDays: $('#ccHarv').value ? +$('#ccHarv').value : 30,
      deadline: $('#ccDl').value || CC.ymd(CC.addDays(TODAY, 90)),
    };
  }
  function runCustomCalc() {
    const v = customInputs();
    const p = CC.planCustom({ today: TODAY, growDays: v.growDays, harvestDays: v.harvestDays, deadline: v.deadline });
    state.customPlan = { plan: p, name: v.name };
    renderCustomResult();
    return state.customPlan;
  }
  function renderCustomResult() {
    const box = $('#customResult');
    if (!box) return;
    const cur = state.customPlan;
    if (!cur) { box.innerHTML = ''; return; }
    const p = cur.plan;
    const risk = CC.riskOf(p.daysLeftToDeadline);
    box.innerHTML = `<div class="cust-res">
      <div class="res-top"><h3 class="cust-name">${esc(cur.name)}</h3><span class="badge form">직접 계산</span><span class="badge ${risk.key}">${esc(risk.label)}</span></div>
      <div class="steps">
        <div class="step s1 ${p.dates.sow < TODAY ? 'passed' : ''}"><i>파종 마감일</i><b>${CC.koDate(p.dates.sow)}</b></div>
        <div class="step s3"><i>첫 수확 시작</i><b>${CC.koDate(p.dates.harvestStart)}</b></div>
        <div class="step s4"><i>수확·판매 종료</i><b>${CC.koDate(p.dates.harvestEnd)}</b></div>
      </div>
      <p class="hint">생육일수 <b>${p.growDays}일</b> · 수확기간 <b>${p.harvestDays}일</b> · 마감일까지 <b>${p.daysLeftToDeadline}일</b>${p.startPassed ? ' · 파종 마감일이 이미 지났습니다(' + p.sowPassedDays + '일 전)' : ''}</p>
    </div>`;
  }
  function addCustomToTimeline() {
    const cur = state.customPlan || runCustomCalc();
    const p = cur.plan;
    state.timeline.push({
      cropId: 'custom:' + cur.name, cropName: cur.name, formIndex: -1, formName: '직접 계산', formType: '직접',
      sow: CC.ymd(p.dates.sow), harvestStart: CC.ymd(p.dates.harvestStart), harvestEnd: CC.ymd(p.dates.harvestEnd),
      deadline: CC.ymd(p.dates.deadline), needHeat: false, custom: true,
    });
    state.timeline.sort((a, b) => a.sow < b.sow ? -1 : 1);
    state.tab = 'timeline'; refreshTabs(); renderTimelinePanel();
    window.scrollTo({ top: 0 });
  }
  function bindCustomCalc() {
    const calc = $('#btnCustomCalc'); const tl = $('#btnCustomTl');
    if (!calc || !tl) return;
    calc.addEventListener('click', runCustomCalc);
    tl.addEventListener('click', addCustomToTimeline);
  }

  // ---------- 밭 준비 기간 (하우스가 비는 날 + 준비 기간 = 실제 파종일) ----------
  function prepDateInfo(emptyIso, prepDays) {
    const empty = new Date(emptyIso + 'T00:00:00Z');
    const actual = CC.addDays(empty, prepDays);
    return {
      empty, actual, prepDays,
      emptyTx: CC.koDate(empty), actualTx: CC.koDate(actual),
      emptyY: empty.getUTCFullYear(), actualY: actual.getUTCFullYear(),
    };
  }
  function prepResultHtml(emptyIso, prepDays) {
    const d = prepDateInfo(emptyIso, prepDays);
    if (!prepDays) return `${esc(d.emptyTx)} 하우스 비움 → 밭 준비 없이(0일) <b>같은 날(${esc(d.actualTx)}) 바로 파종 기준</b>`;
    return `${esc(d.emptyTx)} 하우스 비움 + 밭 준비 <b>${prepDays}일</b> → <b>${esc(d.actualTx)} 파종 기준</b>`;
  }
  function refreshPrepControls() {
    $$('[data-prep-box]').forEach(box => {
      box.querySelectorAll('button[data-prep]').forEach(b => b.classList.toggle('on', +b.dataset.prep === state.prepDays));
      const inp = box.querySelector('.prep-input');
      if (inp && document.activeElement !== inp) inp.value = state.prepDays;
      const res = box.querySelector('.prep-result');
      if (res) res.innerHTML = prepResultHtml(state.date, state.prepDays);
    });
    const now = $('#datePrepNow');
    if (now) {
      const d = prepDateInfo(state.date, state.prepDays);
      now.innerHTML = `파종일 기준: <b>${esc(d.actualTx)}</b>${state.prepDays ? ` = ${esc(d.emptyTx)} 하우스 비움 + 밭 준비 ${state.prepDays}일` : ' (하우스가 비는 날 바로)'}`;
    }
  }
  function setPrepDays(v) {
    state.prepDays = CC.normalizePrepDays(v);
    refreshPrepControls();
    if (state.tab === 'date') renderDatePanel();
    else if (state.tab === 'timeline') renderTimelinePanel();
  }
  function bindPrepControls() {
    $$('[data-prep-box]').forEach(box => {
      box.addEventListener('click', e => {
        const b = e.target.closest('button[data-prep]'); if (!b) return;
        setPrepDays(+b.dataset.prep);
      });
      const inp = box.querySelector('.prep-input');
      if (inp) inp.addEventListener('change', () => {
        state.prepDays = CC.normalizePrepDays(inp.value);
        inp.value = state.prepDays; // 0~30 밖의 값은 잘라서 보여 준다
        refreshPrepControls();
        if (state.tab === 'date') renderDatePanel();
        else if (state.tab === 'timeline') renderTimelinePanel();
      });
    });
  }

  // ---------- 날짜로 찾기 ----------
  function renderDatePanel() {
    $('#dateInput').value = state.date;
    $('#allowOut').checked = state.allowOut;
    refreshPrepControls();
    const info = prepDateInfo(state.date, state.prepDays);
    $('#dateCondHint').textContent = state.prepDays
      ? `${CC.HEAT_LABEL[state.heating]} · ${CC.REGION_LABEL[state.region]} 기준 — ${info.emptyTx} 하우스가 빈 뒤 밭 준비 ${state.prepDays}일을 거쳐 ${info.actualTx}에 파종(정식)한다고 보고 계산합니다.`
      : `${CC.HEAT_LABEL[state.heating]} · ${CC.REGION_LABEL[state.region]} 기준 — 이 날 하우스가 비면 밭 준비 없이(0일) 바로 파종(정식)할 수 있다고 보고 계산합니다.`;
    $$('#dateSort button').forEach(b => b.classList.toggle('on', b.dataset.v === state.dateSort));
    const rec = CC.recommendByDate(state.date, crops, market, { heating: state.heating, region: state.region, allowOutOfWindow: state.allowOut, sort: state.dateSort, prepDays: state.prepDays });
    state.lastCands = rec;
    const sig = [state.date, state.heating, state.region, state.allowOut ? 1 : 0, state.dateSort, state.prepDays].join('|');
    if (state.dateSig !== sig) { state.dateSig = sig; state.dateShowAll = false; }
    $('#candCount').textContent = `${rec.length}개`;
    const box = $('#candList');
    if (!rec.length) {
      box.innerHTML = `<div class="cand empty">${esc(CC.koDate(info.actual))} 파종 기준(하우스 비움 ${esc(CC.koDate(info.empty))}${state.prepDays ? ` + 밭 준비 ${state.prepDays}일` : ''})에 파종 시기 안이며 마감선 안에 들어오는 작물이 없습니다. 다른 날짜·밭 준비 기간을 골라 보거나 ‘공식 파종기를 벗어난 작물도 보기’를 켜 보세요.</div>`;
      return;
    }
    const more = rec.length - CAND_PAGE;
    const shown = state.dateShowAll ? rec.length : Math.min(CAND_PAGE, rec.length);
    const moreHtml = more > 0
      ? `<div class="more-wrap"><button type="button" class="more-btn" id="btnCandMore" aria-expanded="${state.dateShowAll ? 'true' : 'false'}">${state.dateShowAll ? '접기' : `더 보기 (${more}개)`}</button></div>`
      : '';
    box.innerHTML = rec.slice(0, shown).map((r, i) => candidateHtml(r, i, 'date')).join('') + moreHtml;
    bindCandToggles(box);
    bindCandPick(box, el => {
      const r = state.lastCands[+el.dataset.cand];
      if (!r) return;
      state.cropId = r.cropId; state.formIndex = r.formIndex; state.custom = null; state.tab = 'crop';
      rememberCrop(r.cropId);
      refreshTabs(); renderCropPanel(); window.scrollTo({ top: 0 });
    });
    const mb = $('#btnCandMore');
    if (mb) mb.addEventListener('click', () => { state.dateShowAll = !state.dateShowAll; renderDatePanel(); });
  }

  // ---------- 타임라인 ----------
  function addPlanToTimeline(p, crop) {
    if (!p || !p.ok) return;
    const exists = state.timeline.some(t => t.cropId === crop.id && t.sow === CC.ymd(p.dates.sow));
    if (!exists) {
      state.timeline.push({
        cropId: crop.id, cropName: crop.name, formIndex: p.formIndex, formName: p.formName, formType: p.formType,
        sow: CC.ymd(p.dates.sow), harvestStart: CC.ymd(p.dates.harvestStart), harvestEnd: CC.ymd(p.dates.harvestEnd),
        deadline: CC.ymd(p.dates.deadline), needHeat: p.needHeat, marginDays: null, risk: 'safe',
      });
    }
    state.timeline.sort((a, b) => a.sow < b.sow ? -1 : 1);
    state.tab = 'timeline'; refreshTabs(); renderTimelinePanel();
    window.scrollTo({ top: 0 });
  }
  function seedTimelineFromCurrent() {
    const crop = cropById(state.cropId);
    const p = planForState(crop);
    if (p.ok) addPlanToTimeline(p, crop); // switch to timeline inside
  }

  function renderTimelinePanel() {
    const tl = state.timeline;
    refreshPrepControls();
    if (!tl.length) {
      $('#tlChart').innerHTML = '<div class="cand empty">타임라인이 비어 있습니다. ‘작물로 찾기’에서 계획을 담거나, ‘선택한 날부터 시작’을 눌러 첫 작물을 넣어 보세요.</div>';
      $('#tlList').innerHTML = ''; $('#nextList').innerHTML = ''; $('#nextFrom').textContent = ''; $('#tlYear').textContent = '';
      return;
    }
    tl.sort((a, b) => a.sow < b.sow ? -1 : 1);
    const startY = new Date(tl[0].sow + 'T00:00:00Z').getUTCFullYear();
    const endY = new Date(tl[tl.length - 1].harvestEnd + 'T00:00:00Z').getUTCFullYear();
    const years = endY - startY + 1;
    $('#tlYear').textContent = `${startY}년 ${endY !== startY ? '~ ' + endY + '년 ' : ''}`;

    // SVG 간트
    const W = 360, rowH = 30, top = 18, L = 6, R = 6;
    const H = top + tl.length * rowH + 16;
    const totalW = W - L - R;
    const dayOf = s => new Date(s + 'T00:00:00Z').getTime() / 86400000;
    const startMs = Date.UTC(startY, 0, 1) / 86400000;
    const endMs = Date.UTC(endY + 1, 0, 1) / 86400000;
    const span = endMs - startMs;
    const xOf = days => L + ((days - startMs) / span) * totalW;
    let grid = '';
    for (let y = 0; y < years; y += 1) {
      for (let m = 0; m < 12; m += 1) {
        const d0 = Date.UTC(startY + y, m, 1) / 86400000;
        const d1 = Date.UTC(startY + y, m + 1, 1) / 86400000;
        const x0 = xOf(d0); const x1 = xOf(d1);
        if (m >= 5 && m <= 7) grid += `<rect x="${x0.toFixed(1)}" y="${top - 6}" width="${(x1 - x0).toFixed(1)}" height="${H - top - 6}" fill="var(--amber)" opacity="0.10"></rect>`;
        grid += `<line x1="${x0.toFixed(1)}" y1="${top - 6}" x2="${x0.toFixed(1)}" y2="${H - 6}" stroke="var(--line)" stroke-width="0.6"></line>`;
        if (m % 2 === 0) grid += `<text x="${((x0 + x1) / 2).toFixed(1)}" y="${H - 1}" text-anchor="middle" font-size="7" fill="var(--ink3)">${m + 1}월</text>`;
      }
    }
    grid += `<line x1="${L}" y1="${top - 6}" x2="${L}" y2="${H - 6}" stroke="var(--line)" stroke-width="0.6"></line>`;
    let bars = '';
    tl.forEach((t, i) => {
      const x0 = xOf(dayOf(t.sow)); const x1 = xOf(dayOf(t.harvestEnd));
      const y = top + i * rowH + 3;
      const col = TL_COLORS[i % TL_COLORS.length];
      const bw = Math.max(3, x1 - x0);
      // 이전 작물 수확 종료 다음 날 ~ 이 작물 파종 전날 = 밭 준비(또는 공백) 구간
      if (i > 0) {
        const prevEnd = dayOf(tl[i - 1].harvestEnd);
        const curSow = dayOf(t.sow);
        const gapDays = curSow - prevEnd - 1;
        if (gapDays > 0) {
          const gx0 = xOf(prevEnd + 1); const gx1 = xOf(curSow);
          const gw = Math.max(1, gx1 - gx0);
          const isPrep = state.prepDays > 0 && gapDays === state.prepDays;
          const bFill = isPrep ? 'var(--edge-line)' : 'var(--amber)';
          const bOp = isPrep ? '0.55' : '0.12';
          const bInk = isPrep ? 'var(--edge-ink)' : 'var(--warn-ink)';
          bars += `<rect class="tl-prep-band" x="${gx0.toFixed(1)}" y="${y}" width="${gw.toFixed(1)}" height="16" rx="5" fill="${bFill}" opacity="${bOp}" stroke="${bInk}" stroke-width="0.8" stroke-dasharray="2 2"></rect>`;
          if (gw >= 30) {
            const lbl = isPrep ? (gw >= 54 ? `밭 준비 ${gapDays}일` : '밭 준비') : (gw >= 54 ? `공백 ${gapDays}일` : '공백');
            bars += `<text x="${((gx0 + gx1) / 2).toFixed(1)}" y="${y + 11}" text-anchor="middle" font-size="7" font-weight="800" fill="${bInk}">${esc(lbl)}</text>`;
          }
        }
      }
      bars += `<rect x="${x0.toFixed(1)}" y="${y}" width="${bw.toFixed(1)}" height="16" rx="5" fill="${col}" opacity="0.92"></rect>`;
      // 이름은 막대 안(너비 충분) 또는 막대 오른쪽에
      if (bw >= 46) bars += `<text x="${(x0 + 5).toFixed(1)}" y="${y + 11.5}" font-size="8.5" fill="#fff" font-weight="800">${esc(t.cropName)}</text>`;
      else bars += `<text x="${(x1 + 4).toFixed(1)}" y="${y + 11.5}" font-size="8.5" fill="${col}" font-weight="800">${esc(t.cropName)}</text>`;
      // 시작(파종)·마감선 표시
      bars += `<circle cx="${x0.toFixed(1)}" cy="${y + 8}" r="2" fill="var(--card)"></circle>`;
      const dx = xOf(dayOf(t.deadline));
      bars += `<line x1="${dx.toFixed(1)}" y1="${y - 3}" x2="${dx.toFixed(1)}" y2="${y + 19}" stroke="var(--danger-ink)" stroke-width="1.2" stroke-dasharray="2 2"></line>`;
    });
    let yl = '';
    for (let y = 0; y < years; y += 1) {
      const xa = xOf(Date.UTC(startY + y, 0, 1) / 86400000);
      yl += `<text x="${(xa + 3).toFixed(1)}" y="9" font-size="8.5" font-weight="800" fill="var(--ink2)">${startY + y}년</text>`;
    }
    $('#tlChart').innerHTML = `<svg class="tl" viewBox="0 0 ${W} ${H}" role="img" aria-label="1년 작부 타임라인">${grid}${bars}${yl}</svg>`;

    // 목록
    const rowsArr = [];
    const mdOf = d => `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
    tl.forEach((t, i) => {
      if (i > 0) {
        const prev = tl[i - 1];
        const emptyD = CC.addDays(new Date(prev.harvestEnd + 'T00:00:00Z'), 1);
        const sowD = new Date(t.sow + 'T00:00:00Z');
        const gapDays = CC.diffDays(sowD, emptyD);
        if (gapDays > 0) {
          const isPrep = state.prepDays > 0 && gapDays === state.prepDays;
          const endD = CC.addDays(sowD, -1);
          rowsArr.push(`<div class="tl-item prep${isPrep ? '' : ' plain'}"><span class="dot" style="background:${isPrep ? 'var(--edge-ink)' : 'var(--amber)'}"></span><span class="tx"><b>${isPrep ? `밭 준비 ${gapDays}일` : `작물 없는 기간 ${gapDays}일`}</b><small>${mdOf(emptyD)} ~ ${mdOf(endD)} · ${isPrep ? '전 작물 정리 · 토양 살균 · 가스 빼기 · 지온 잡기' : `${esc(prev.cropName)} 수확 끝 다음 날부터 ${esc(t.cropName)} 파종 전날까지`}</small></span></div>`);
        }
      }
      rowsArr.push(`<div class="tl-item">
        <span class="dot" style="background:${TL_COLORS[i % TL_COLORS.length]}"></span>
        <span class="tx"><b>${esc(t.cropName)} <small style="font-weight:700;color:var(--ink3)">${esc(t.formName)}</small></b>
          <small>파종 ${t.sow} → 수확 ${t.harvestStart} ~ ${t.harvestEnd} · 마감 ${t.deadline}${t.needHeat ? ' · 가온 필요' : ''}</small></span>
        <button type="button" data-rm="${i}">빼기</button>
      </div>`);
    });
    const rowsHtml = rowsArr.join('');
    const fallows = CC.findFallows(tl, startY);
    const fallowHtml = fallows.map(f => `<div class="tl-item fallow"><span class="dot" style="background:var(--amber)"></span><span class="tx"><b>여름 휴경·토양소독 구간</b><small>${f.start} ~ ${f.end} (${f.days}일) — 고온기 휴경·태양열 소독·기비 넣기</small></span></div>`).join('');
    $('#tlList').innerHTML = rowsHtml + fallowHtml;
    $$('#tlList [data-rm]').forEach(b => b.addEventListener('click', () => {
      state.timeline.splice(+b.dataset.rm, 1); renderTimelinePanel();
    }));

    // 이어 심기 후보 — 마지막 수확 종료 다음 날(하우스가 비는 날) + 밭 준비 기간 뒤가 실제 파종일
    const next = CC.chainNext(tl, crops, market, { heating: state.heating, region: state.region, prepDays: state.prepDays });
    state.lastNext = next;
    const sigNext = [tl.map(t => `${t.cropId}:${t.formIndex}:${t.sow}:${t.harvestEnd}`).join(','), state.heating, state.region, state.prepDays].join('|');
    if (state.nextSig !== sigNext) { state.nextSig = sigNext; state.nextShowAll = false; }
    const last = tl[tl.length - 1];
    const afterDateD = CC.addDays(new Date(last.harvestEnd + 'T00:00:00Z'), 1);
    const sowBaseD = CC.addDays(afterDateD, state.prepDays);
    const afterDate = CC.ymd(afterDateD);
    const sowBase = CC.ymd(sowBaseD);
    $('#nextFrom').textContent = state.prepDays
      ? `${last.cropName} 수확 끝 다음 날(${mdOf(afterDateD)}) + 밭 준비 ${state.prepDays}일 → ${mdOf(sowBaseD)} 파종 기준`
      : `${last.cropName} 수확 끝 다음 날(${mdOf(afterDateD)})부터`;
    const box = $('#nextList');
    if (!next.length) {
      box.innerHTML = `<div class="cand empty">${mdOf(sowBaseD)} 파종 기준(하우스 비움 ${mdOf(afterDateD)}${state.prepDays ? ` + 밭 준비 ${state.prepDays}일` : ''})부터 이어 심어 마감선 안에 끝낼 수 있는 후보가 없습니다. 기간이 겹치지 않게 다른 첫 작물이나 보정, 밭 준비 기간을 시도해 보세요.</div>`;
    } else {
      const moreNext = next.length - CAND_PAGE;
      const shownNext = state.nextShowAll ? next.length : Math.min(CAND_PAGE, next.length);
      const moreHtml = moreNext > 0
        ? `<div class="more-wrap"><button type="button" class="more-btn" id="btnNextMore" aria-expanded="${state.nextShowAll ? 'true' : 'false'}">${state.nextShowAll ? '접기' : `더 보기 (${moreNext}개)`}</button></div>`
        : '';
      box.innerHTML = next.slice(0, shownNext).map((r, i) => candidateHtml(r, i, 'next')).join('') + moreHtml;
      bindCandToggles(box);
      bindCandPick(box, el => {
        const r = state.lastNext[+el.dataset.cand];
        if (!r) return;
        state.timeline.push({
          cropId: r.cropId, cropName: r.cropName, formIndex: r.formIndex, formName: r.formName, formType: r.formType,
          sow: CC.ymd(r.sow), harvestStart: CC.ymd(r.harvestStart), harvestEnd: CC.ymd(r.harvestEnd),
          deadline: CC.ymd(r.deadline), needHeat: r.needHeat,
        });
        renderTimelinePanel();
      });
      const mb = $('#btnNextMore');
      if (mb) mb.addEventListener('click', () => { state.nextShowAll = !state.nextShowAll; renderTimelinePanel(); });
    }
    $('#tlHint').textContent = `${tl.length}작기 · 빨간 점선은 각 작물의 노지 출하 마감선, 노란 배경은 6~8월 고온기, 파란 점선 칸은 밭 준비(또는 작물 없는) 기간입니다.`;
  }

  // ---------- 출처 ----------
  function renderSources() {
    const settleKeys = Object.keys(market).filter(k => market[k] && market[k].series && market[k].normal2021_2025);
    const items = [
      ...DATA.meta.sources,
      `지금 앱에는 ${crops.length}종이 들어 있습니다. 농사로 표준영농작업력에 오른 채소·특용·약용·산채·식량작목을 빠짐없이 넣고, 그 목록에 없는 고수·달래·열무·봄동·케일·참나물·세발나물·돌나물은 농업기술길잡이·농촌진흥청 그린매거진·한국임업진흥원 매뉴얼·도 농업기술원 자료로 보탰습니다.`,
      '마감선 계산: 도매시장 통계가 있는 작물은 공식 성출하기 종료 뒤 7순(약 70일) 안에서 순별 반입량이 늘고(최대 물량의 50% 이상 또는 직전보다 25% 이상 증가) 순별 평균가격이 작형 수확기 고점 대비 20% 이상 내려가는 교차점 직전을 마감선으로 봅니다. 가격 0·물량 극소(최대의 10% 미만)·표본 부족 구간은 계산에서 빼고, 교차점이 없으면 공식 성출하기 종료를 씁니다.',
      '추천순(날짜로 찾기 기본): 가온 불필요·공식 파종기 안 후보 중 추천 점수 = 0.55×시세(수확기 평균 경락가 수준 55% + 연평균 대비 가격 우위 45%) + 0.25×적기 적합도 + 0.20×안전 여유(30일 이상 만점). 시세 통계가 없는 작물은 시세 확인 작물 뒤로 보냅니다. ‘마감 여유순’으로 바꿔 기존처럼 여유일 큰 순으로 볼 수 있습니다.',
      '작형: 하우스·시설 작부달력에 맞게 순수 노지(밭) 작형은 데이터에서 제거하고 시설·하우스·터널·촉성·반촉성·억제·계절(봄·여름·가을·겨울) 재배 작형만 남겼습니다. 노지 작형만 있던 작물은 목록에서 뺐습니다.',
      '권역 보정: 중부(논산) 기준, 남부는 마감 −10일·생육 5% 단축, 북부·강원은 마감 +10일·생육 8% 연장. 가온(열풍기)은 생육 10% 단축, 무가온 겨울은 내한성 작물만 가능(생육 20% 연장).',
      `정산 가격 정보 시장 통계(${settleKeys.length}종: 주키니호박·고들빼기·고수 등): 2021~2025년 매월 5·15·25일(주말·공휴일이면 다음 평일) 표본 3일/월을 전국 32개 공영도매시장 정산 자료에서 집계한 ‘표본일 하루 반입량(톤)’과 물량가중 원/kg 단가입니다.`,
      '밭 준비 기간: 하우스가 비는 날부터 전 작물 정리·토양 살균·가스 빼기·지온 잡기(겨울)에 쓰는 기간으로, 화면 기본 14일이고 0~30일로 조절합니다. 날짜로 찾기와 이어 심기(1년 타임라인) 모두 “하우스가 비는 날(또는 마지막 작물 수확 종료 다음 날) + 밭 준비 기간”을 실제 파종일로 보고 후보·마감 여유를 계산합니다. 첫 화면 ‘지금 심기 좋은 작물’은 오늘 바로 심는 기준(밭 준비 0일)입니다.',
    ];
    $('#srcList').innerHTML = items.map(s => `<li>${esc(s)}</li>`).join('');
  }

  // ---------- 전체 렌더 ----------
  function renderAll() {
    const foot = $('#cropTotalFoot');
    if (foot) foot.textContent = crops.length + '종';
    if (state.tab === 'crop') renderCropPanel();
    else if (state.tab === 'date') renderDatePanel();
    else renderTimelinePanel();
  }

  // ---------- 검색·그룹 이벤트 ----------
  function bindCropSearch() {
    $('#cropSearch').addEventListener('input', e => { state.q = e.target.value; renderCropChips(); });
    const qbox = $('#quickBox');
    if (qbox) qbox.addEventListener('click', e => {
      const b = e.target.closest('button[data-quick]'); if (!b) return;
      quickSelectCrop(b.dataset.quick);
    });
    $('#grpChips').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      state.grp = b.dataset.grp; renderCropChips();
    });
    const more = $('#btnChipMore');
    if (more) {
      more.hidden = false;
      more.textContent = '모두 펼치기';
      more.addEventListener('click', () => {
        state.chipsOpen = !state.chipsOpen;
        $('#cropChips').classList.toggle('open', state.chipsOpen);
        more.textContent = state.chipsOpen ? '접기' : '모두 펼치기';
      });
    }
    $('#cropChips').addEventListener('click', e => {
      const b = e.target.closest('button[data-crop]'); if (!b) return;
      state.cropId = b.dataset.crop; state.formIndex = null; state.custom = null;
      rememberCrop(state.cropId);
      renderCropPanel();
    });
  }
  function bindDatePanel() {
    $('#dateInput').addEventListener('change', e => { state.date = e.target.value || state.date; renderDatePanel(); });
    $('#dateQuick').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      state.date = CC.ymd(CC.addDays(TODAY, +b.dataset.add)); renderDatePanel();
    });
    $('#allowOut').addEventListener('change', e => { state.allowOut = e.target.checked; renderDatePanel(); });
    const sortBox = $('#dateSort');
    if (sortBox) sortBox.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      state.dateSort = b.dataset.v === 'margin' ? 'margin' : 'recommend';
      renderDatePanel();
    });
  }
  function bindTimelinePanel() {
    $('#btnTlReset').addEventListener('click', () => { state.timeline = []; renderTimelinePanel(); });
    $('#btnTlFromDate').addEventListener('click', () => {
      const rec = CC.recommendByDate(state.date, crops, market, { heating: state.heating, region: state.region, allowOutOfWindow: state.allowOut, sort: state.dateSort, prepDays: state.prepDays });
      if (!rec.length) { alert(`선택한 날(하우스가 비는 날 + 밭 준비 ${state.prepDays}일)에 파종할 수 있는 후보가 없습니다.`); return; }
      const r = rec[0];
      state.timeline.push({
        cropId: r.cropId, cropName: r.cropName, formIndex: r.formIndex, formName: r.formName, formType: r.formType,
        sow: CC.ymd(r.sow), harvestStart: CC.ymd(r.harvestStart), harvestEnd: CC.ymd(r.harvestEnd),
        deadline: CC.ymd(r.deadline), needHeat: r.needHeat,
      });
      renderTimelinePanel();
    });
  }

  // ---------- PWA 설치 안내 (다른 앱과 같은 방식) ----------
  let deferredPrompt = null;
  function bindPwa() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
    }
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; $('#btnInstall').hidden = false; });
    $('#btnInstall').addEventListener('click', async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; $('#btnInstall').hidden = true;
    });
    window.addEventListener('appinstalled', () => { $('#btnInstall').hidden = true; });
    // 카카오톡 인앱 브라우저 안내
    const ua = navigator.userAgent || '';
    if (/KAKAOTALK/i.test(ua) && !localStorage.getItem('ibClosed')) {
      $('#ibTitle').textContent = '카카오톡에서는 앱 설치가 안 될 수 있어요';
      $('#ibDesc').textContent = '오른쪽 위 ⋯ → ‘다른 브라우저로 열기(크롬)’ 후 홈 화면에 추가하세요.';
      $('#ib').hidden = false;
    }
    const ib = $('#ib');
    $('#ibX').addEventListener('click', () => { try { localStorage.setItem('ibClosed', '1'); } catch (e) {} ib.hidden = true; });
  }

  // ---------- 시작 ----------
  function init() {
    if (!window.APP_DATA) { document.body.innerHTML = '<p style="padding:20px">데이터를 불러오지 못했습니다.</p>'; return; }
    state.cropId = 'zucchini';
    loadRecent();
    bindCond(); bindCropSearch(); bindCustomCalc(); bindDatePanel(); bindTimelinePanel(); bindPrepControls(); bindPwa();
    refreshCond(); refreshTabs(); renderSources(); renderAll();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
