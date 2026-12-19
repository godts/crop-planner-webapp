#!/usr/bin/env python3
"""모은 정산 표본(/workspace/.tmp/cropplan/settle/raw/*.json)을 작물별 5개년 시계열로 집계한다.

원천: 농림축산식품 공공데이터포털 「도매시장 정산 가격 정보」(Grid_20240625000000000653_1)
      — 전국 32개 공영도매시장, 경락가/물량(정산). auction.jacobtalktoyou.com/api/history?bulk=1 경유.
표본: 2021~2025년 매월 5·15·25일(주말·공휴일이면 다음 평일), 2026년 1~11월 같은 방식(220일).
      = 매월 초순·중순·하순 대표 1일씩(3표본/월). 표본일 하루 반입량(톤)과 규격 무게로 환산한 원/kg 단가.

출력: data/market-settle.json — 주키니(functions/api/history와 같은 형식) 말고
      나머지 정산 품목을 market 키별로 담는다. 작물과 market 키 연결은 tools/build_data.py가 한다.

집계 규칙은 aggregate_zucchini.py와 같다:
  - 한 날(표본)의 kg=원천 TOTQTY 합, amt=규격무게 환산 원/kg 가중합, unknownKg=규격 무게를 못 읽은 kg
  - 원/kg = amt / (kg - unknownKg), 원/상자 = boxamt / boxes
  - 월별·순별 = 그 달/그 순 표본일들의 단순평균
  - normal2021_2025 = 2021~2025년 같은 달/순의 해별 값 단순평균 (zucchini와 같은 방식)

표본이 너무 적은 품목(2021~2025년 순별 유효 값 20개 미만 또는 표본일 60일 미만)은
자동 연결하지 않고 skipped 목록에 남긴다.
"""
import collections, glob, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ITEMS_FILE = os.path.join(ROOT, 'tools/settle_items.json')
RAW_DIR = '/workspace/.tmp/cropplan/settle/raw'
OUT = os.path.join(ROOT, 'data/market-settle.json')
SUMMARY = '/workspace/.tmp/cropplan/settle/summary.json'

MIN_VALID_PERIODS = 20   # calc.js findDeadline과 같은 기준(순별 유효 가격 20개 이상)
MIN_DAYS = 60


def match(code, full):
    return full == code or (code.count('/') == 1 and full.startswith(code + '/'))


def day_value(v, d):
    kg = amt = unk = boxes = boxamt = 0.0
    rows = 0
    for c in v['codes']:
        for k, s in d.get('stats', {}).items():
            if match(c, k):
                kg += s.get('kg', 0); amt += s.get('amt', 0); unk += s.get('unknownKg', 0)
                boxes += s.get('boxes', 0); boxamt += s.get('boxamt', 0); rows += s.get('rows', 0)
    if kg <= 0:
        return None
    return {
        'kg': kg, 'amt': amt, 'unknownKg': unk, 'boxes': boxes, 'boxamt': boxamt, 'rows': rows,
    }


def agg(x):
    return round(sum(x) / len(x), 1) if x else None


def avg0(x):
    return round(sum(x) / len(x), 0) if x else None


def build(key, v, raw):
    days = {}
    for date, d in raw.items():
        s = day_value(v, d)
        if not s:
            continue
        kg = s['kg']; amt = s['amt']; unk = s['unknownKg']
        usable = kg - unk
        rec = {
            'date': date,
            'tons': round(kg / 1000, 1),
            'wonPerKg': round(amt / usable, 0) if usable > 0 and amt > 0 else None,
            'wonPerBox': round(s['boxamt'] / s['boxes'], 0) if s['boxes'] > 0 and s['boxamt'] > 0 else None,
            'rows': int(s['rows']),
            'unknownKgShare': round(unk / kg, 3) if kg > 0 else 0,
        }
        if rec['wonPerKg'] is not None:
            days[date] = rec

    dates = sorted(days)
    monthly = collections.defaultdict(lambda: {'tons': [], 'wonPerKg': [], 'wonPerBox': []})
    parts = collections.defaultdict(lambda: {'tons': [], 'wonPerKg': [], 'wonPerBox': []})
    years = sorted(set(d[:4] for d in dates))
    for d in dates:
        y, m, dd = d[:4], int(d[5:7]), int(d[8:10])
        part = 1 if dd <= 10 else (2 if dd <= 20 else 3)
        rec = days[d]
        for bucket in (monthly[(y, m)], parts[(y, m, part)]):
            if rec['tons']:
                bucket['tons'].append(rec['tons'])
            if rec['wonPerKg']:
                bucket['wonPerKg'].append(rec['wonPerKg'])
            if rec['wonPerBox']:
                bucket['wonPerBox'].append(rec['wonPerBox'])

    series = {}
    for y in years:
        monthly_y = []
        periods_y = []
        for m in range(1, 13):
            b = monthly.get((y, m))
            monthly_y.append({'m': m, 'tons': agg(b['tons']) if b else None,
                              'wonPerKg': avg0(b['wonPerKg']) if b else None}
                             if b else {'m': m, 'tons': None, 'wonPerKg': None})
            for p in (1, 2, 3):
                bp = parts.get((y, m, p))
                periods_y.append({'m': m, 'p': p, 'tons': agg(bp['tons']) if bp else None,
                                  'wonPerKg': avg0(bp['wonPerKg']) if bp else None}
                                 if bp else {'m': m, 'p': p, 'tons': None, 'wonPerKg': None})
        series[y] = {'monthly': monthly_y, 'periods': periods_y}

    normal_m = []
    normal_p = []
    for m in range(1, 13):
        vs = [monthly.get((str(y), m)) for y in range(2021, 2026)]
        tons = [avg0(v['tons']) for v in vs if v and v['tons']]
        pg = [avg0(v['wonPerKg']) for v in vs if v and v['wonPerKg']]
        normal_m.append({'m': m, 'tons': agg(tons) if tons else None,
                         'wonPerKg': avg0(pg) if pg else None})
        for p in (1, 2, 3):
            vsp = [parts.get((str(y), m, p)) for y in range(2021, 2026)]
            t2 = [avg0(v['tons']) for v in vsp if v and v['tons']]
            p2 = [avg0(v['wonPerKg']) for v in vsp if v and v['wonPerKg']]
            normal_p.append({'m': m, 'p': p, 'tons': agg(t2) if t2 else None,
                             'wonPerKg': avg0(p2) if p2 else None})

    valid_periods = sum(1 for x in normal_p if x['wonPerKg'] is not None)
    method = ('2021~2025년 매월 5·15·25일(주말·공휴일이면 다음 평일) 표본 3일/월, 2026년은 1~11월. '
              '초순=5일 표본, 중순=15일 표본, 하순=25일 표본.')
    if v.get('note'):
        method += ' ' + v['note']
    return {
        'source': '농림축산식품부 공공데이터포털 도매시장 정산 가격 정보 (전국 32개 공영도매시장)',
        'item': v['label'],
        'label': v['label'] + ' 정산 5개년',
        'code': ','.join(v['codes']),
        'unit': {'price': '원/kg (규격 무게로 환산한 물량가중 평균)', 'volume': '표본일 하루 반입량(톤)'},
        'method': method,
        'days': len(dates),
        'years': years,
        'series': series,
        'normal2021_2025': {'monthly': normal_m, 'periods': normal_p},
        '_stats': {'validPeriods': valid_periods, 'days': len(dates), 'totalTons': round(sum(x['tons'] for x in days.values()), 1)},
    }


def main():
    items = {k: v for k, v in json.load(open(ITEMS_FILE, encoding='utf-8')).items() if not k.startswith('_')}
    raw = {}
    for f in sorted(glob.glob(os.path.join(RAW_DIR, '*.json'))):
        d = json.load(open(f, encoding='utf-8'))
        raw[d['date']] = d
    out = {}
    summary = {'rawDates': len(raw), 'connected': [], 'skipped': []}
    for key, v in items.items():
        if v.get('noOutput'):
            continue
        entry = build(key, v, raw)
        st = entry.pop('_stats')
        entry['validPeriods'] = st['validPeriods']
        ok = st['validPeriods'] >= MIN_VALID_PERIODS and st['days'] >= MIN_DAYS
        info = {'key': key, 'label': v['label'], 'codes': v['codes'], **st, 'linked': ok}
        if ok:
            out[key] = entry
            summary['connected'].append(info)
        else:
            summary['skipped'].append(info)
    # wonPerBox는 화면(calc.js·app.js)이 쓰지 않아 번들 크기를 줄이려고 뺐다(원자료의 boxamt에서 다시 낼 수 있음).
    # 누적 'daily'도 뺐다(원자료는 /workspace/.tmp/cropplan/settle/raw).
    json.dump(out, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    json.dump(summary, open(SUMMARY, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('connected', len(out), 'skipped', len(summary['skipped']), 'raw dates', len(raw))
    for s in summary['skipped']:
        print('SKIP', s['key'], s['label'], 'validPeriods', s['validPeriods'], 'days', s['days'], 'tons', s['totalTons'])
    print('market-settle.json', os.path.getsize(OUT), 'bytes')
    print('lowest coverage:')
    for s in sorted(summary['connected'], key=lambda x: x['validPeriods'])[:8]:
        print(' ', s['key'], s['label'], s['validPeriods'], s['days'], s['totalTons'])


if __name__ == '__main__':
    main()
