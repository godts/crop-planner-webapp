#!/usr/bin/env python3
"""KREI 농업관측센터 OASIS '품목가격 동향' 장기동향(가락도매시장, 서울시농수산식품공사 자료) 파싱.

gardeningAjax.do 응답의 각 chart 블록에서
  - 2026년 / 2025년 / 평년(2021~2025 중 최대·최소 제외 3개년 평균) 도매가격·반입량 일별(5일 이동평균) 값
을 읽어 월별(12) · 순별(초/중/하 36) 평균으로 집계한다.
"""
import json, re, glob, os, sys
from collections import defaultdict

SRC = '/workspace/.tmp/cropplan/src/oasis'
OUT = '/workspace/projects/crop-planner-webapp/data/market-oasis.json'

def series_arrays(chart):
    """chart 문자열에서 seriesgb_... = [...]; 배열과 seriesOptions 이름 순서."""
    arrs = []
    for m in re.finditer(r'var\s+(seriesgb_[A-Za-z0-9_]+)\s*=\s*(\[.*?\]);', chart, re.S):
        try:
            arrs.append((m.group(1), json.loads(m.group(2))))
        except Exception as e:
            print('parse fail', m.group(1), e)
    names = re.findall(r'name:\s*"([^"]+)"', chart)
    texts = re.findall(r'text:\s*"([^"]{1,40})"', chart)
    unit = ''
    for tx in texts:
        if '원/' in tx:
            unit = tx[tx.index('원/'):].rstrip(']')
            break
    if not unit:
        for tx in texts:
            if '반입량' in tx:
                unit = '반입량(톤)'
                break
    return arrs, names, unit

def agg(daily):
    """daily: list of (ymd, val) → 월별·순별 평균."""
    bym = defaultdict(list); byp = defaultdict(list)
    for ymd, v in daily:
        if v is None: continue
        mm = int(ymd[4:6]); dd = int(ymd[6:8])
        bym[mm].append(v)
        part = 1 if dd <= 10 else (2 if dd <= 20 else 3)
        byp[(mm, part)].append(v)
    monthly = [round(sum(bym[m]) / len(bym[m]), 1) if bym.get(m) else None for m in range(1, 13)]
    periods = []
    for m in range(1, 13):
        for p in (1, 2, 3):
            vs = byp.get((m, p)) or []
            periods.append(round(sum(vs) / len(vs), 1) if vs else None)
    return monthly, periods

def strip_tags(s):
    return re.sub(r'<[^>]+>', ' ', s or '').replace('\n', ' ').strip()

def main():
    out = []
    for f in sorted(glob.glob(os.path.join(SRC, '*.json'))):
        d = json.load(open(f, encoding='utf-8'))
        for s in d.get('select', []):
            title = s.get('title') or ''
            if '장기동향' not in title:
                continue
            chart = s.get('chart') or ''
            arrs, names, unit = series_arrays(chart)
            # 단위(y축 제목)로 가격/반입량을 가른다 — OASIS는 파프리카처럼 제목과 실제 지표가 다른 경우가 있음
            kind = 'price' if '원' in unit else ('volume' if '반입량' in unit else ('volume' if '반입량' in title else 'price'))
            # series 배열 순서와 seriesOptions 이름 순서가 같음 → 위치로 키를 정한다 (cur/prev/normal)
            keys = ['cur', 'prev', 'normal', 'extra']
            series = {}
            for idx, (var, arr) in enumerate(arrs):
                nm = names[idx] if idx < len(names) else var
                key = keys[idx] if idx < 3 else 'extra'
                daily = []
                for row in arr:
                    v = row.get('VAR')
                    try:
                        v = float(v) if v not in ('', None) else None
                    except Exception:
                        v = None
                    daily.append((str(row.get('YMD') or ''), v))
                monthly, periods = agg(daily)
                series[key] = {'name': nm, 'monthly': monthly, 'periods': periods}
            out.append({
                'tab': os.path.basename(f).replace('.json', ''),
                'title': title,
                'kind': kind,
                'unit': unit,
                'comment': strip_tags(s.get('comment'))[:300],
                'series': series,
            })
    json.dump(out, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for o in out:
        print(o['tab'], '|', o['title'], '|', o['unit'], '| series:', list(o['series'].keys()), '|', o['comment'][:120])
        sn = o['series'].get('normal') or o['series'].get('cur') or {}
        print('   월별:', sn.get('monthly'))

if __name__ == '__main__':
    main()
