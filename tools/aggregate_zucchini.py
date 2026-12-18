#!/usr/bin/env python3
"""주키니호박 도매시장 정산 데이터 집계.

원천: 농림축산식품 공공데이터포털 「도매시장 정산 가격 정보」(Grid_20240625000000000653_1)
      — 전국 32개 공영도매시장, 경락가/물량(정산). auction.jacobtalktoyou.com/api/history 경유 수집.
표본: 2021~2025년 매월 5·15·25일(주말이면 다음 평일), 2026년 1~11월 같은 방식.
      = 매월 초순·중순·하순 대표 1일씩(3표본/월). 표본일 합계 기준이므로 월 전체 합계가 아닌 '표본일 하루 물량(톤)'이다.
"""
import json, glob, re, os
from collections import defaultdict

SRC = '/workspace/.tmp/cropplan/zuc'
OUT = '/workspace/projects/crop-planner-webapp/data/market-zucchini.json'

def box_kg(std):
    s = str(std or '')
    m = re.search(r'(\d+(?:\.\d+)?)\s*(kg|g)\b', s, re.I)
    if m:
        v = float(m.group(1)); u = m.group(2).lower()
        return v / 1000 if u == 'g' else v
    return None

def load():
    out = {}
    for f in sorted(glob.glob(os.path.join(SRC, '2*.json'))):
        try:
            d = json.load(open(f))
        except Exception:
            continue
        if not d.get('rows'):
            continue
        kg = 0.0; amt = 0.0; boxes = 0.0; boxamt = 0.0; unknown = 0.0
        for r in d.get('rows', []):
            qty = float(r.get('qty') or 0); cost = float(r.get('cost') or 0)
            if qty <= 0 or cost <= 0: continue
            b = box_kg(r.get('std'))
            kg += qty
            if b:
                amt += qty * (cost / b)   # 원/kg 환산 금액
                boxes += qty / b
                boxamt += (qty / b) * cost
            else:
                unknown += qty
        if kg <= 0: continue
        date = d['date']
        out[date] = {
            'date': date,
            'tons': round(kg / 1000, 1),
            'wonPerKg': round(amt / (kg - unknown), 0) if (kg - unknown) > 0 else None,
            'wonPerBox': round(boxamt / boxes, 0) if boxes else None,
            'rows': len(d['rows']),
            'unknownKgShare': round(unknown / kg, 3),
        }
    return out

def main():
    days = load()
    dates = sorted(days)
    monthly = defaultdict(lambda: {'tons': [], 'wonPerKg': [], 'wonPerBox': []})
    parts = defaultdict(lambda: {'tons': [], 'wonPerKg': [], 'wonPerBox': []})
    years = sorted(set(d[:4] for d in dates))
    # 연도별 월별/순별
    for d in dates:
        y, m, dd = d[:4], int(d[5:7]), int(d[8:10])
        part = 1 if dd <= 10 else (2 if dd <= 20 else 3)
        rec = days[d]
        for bucket in (monthly[(y, m)], parts[(y, m, part)]):
            if rec['tons']: bucket['tons'].append(rec['tons'])
            if rec['wonPerKg']: bucket['wonPerKg'].append(rec['wonPerKg'])
            if rec['wonPerBox']: bucket['wonPerBox'].append(rec['wonPerBox'])
    def avg(x): return round(sum(x) / len(x), 1) if x else None
    series = {}
    for y in years:
        monthly_y = []
        periods_y = []
        for m in range(1, 13):
            b = monthly.get((y, m))
            monthly_y.append({'m': m, 'tons': avg(b['tons']) if b else None, 'wonPerKg': avg(b['wonPerKg']) if b else None, 'wonPerBox': avg(b['wonPerBox']) if b else None} if b else {'m': m, 'tons': None, 'wonPerKg': None, 'wonPerBox': None})
            for p in (1, 2, 3):
                bp = parts.get((y, m, p))
                periods_y.append({'m': m, 'p': p, 'tons': avg(bp['tons']) if bp else None, 'wonPerKg': avg(bp['wonPerKg']) if bp else None, 'wonPerBox': avg(bp['wonPerBox']) if bp else None} if bp else {'m': m, 'p': p, 'tons': None, 'wonPerKg': None, 'wonPerBox': None})
        series[y] = {'monthly': monthly_y, 'periods': periods_y}
    # 2021~2025 평균(평년 개념)
    normal_m = []; normal_p = []
    for m in range(1, 13):
        vs = [monthly.get((str(y), m)) for y in range(2021, 2026)]
        tons = [avg(v['tons']) for v in vs if v and v['tons']]
        pg = [avg(v['wonPerKg']) for v in vs if v and v['wonPerKg']]
        normal_m.append({'m': m, 'tons': round(sum(tons) / len(tons), 1) if tons else None, 'wonPerKg': round(sum(pg) / len(pg), 0) if pg else None})
        for p in (1, 2, 3):
            vsp = [parts.get((str(y), m, p)) for y in range(2021, 2026)]
            t2 = [avg(v['tons']) for v in vsp if v and v['tons']]
            p2 = [avg(v['wonPerKg']) for v in vsp if v and v['wonPerKg']]
            normal_p.append({'m': m, 'p': p, 'tons': round(sum(t2) / len(t2), 1) if t2 else None, 'wonPerKg': round(sum(p2) / len(p2), 0) if p2 else None})
    out = {
        'source': '농림축산식품부 공공데이터포털 도매시장 정산 가격 정보 (전국 32개 공영도매시장)',
        'item': '쥬키니(주키니)호박',
        'unit': {'price': '원/kg (규격 무게로 환산한 물량가중 평균)', 'volume': '표본일 하루 반입량(톤)'},
        'method': '2021~2025년 매월 5·15·25일(주말이면 다음 평일) 표본 3일/월, 2026년은 1~11월. 초순=5일 표본, 중순=15일 표본, 하순=25일 표본.',
        'days': len(dates),
        'years': years,
        'series': series,
        'normal2021_2025': {'monthly': normal_m, 'periods': normal_p},
        'daily': [days[d] for d in dates],
    }
    json.dump(out, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('days', len(dates), 'years', years)
    print('normal monthly tons:', [x['tons'] for x in normal_m])
    print('normal monthly won/kg:', [x['wonPerKg'] for x in normal_m])
    print('normal period tons:', [x['tons'] for x in normal_p])
    print('normal period won:', [x['wonPerKg'] for x in normal_p])

if __name__ == '__main__':
    main()
