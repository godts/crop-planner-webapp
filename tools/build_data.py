#!/usr/bin/env python3
"""농사로 표준영농작업력 + KREI OASIS + 정산가격(주키니) 데이터를 앱용 JSON으로 합친다."""
import json, re, os

ROOT = '/workspace/projects/crop-planner-webapp'
NS = json.load(open(os.path.join(ROOT, 'raw/nongsaro-schedules.json'), encoding='utf-8'))
OASIS = json.load(open(os.path.join(ROOT, 'data/market-oasis.json'), encoding='utf-8'))

def clean_period(s):
    s = (s or '').strip()
    s = s.replace('히순', '하순').replace('중 월순', '중순')
    s = re.sub(r'(\d+)\s*[~∼]\s*(\d+)\s*월', r'\1월~\2월', s)
    s = re.sub(r'(\d)월상', r'\1월 상순', s)
    s = s.replace(' ∼ ', '~').replace('~ ', '~').replace(' ~', '~')
    return s

TOKEN = re.compile(r'(이듬해)?\s*(\d{1,2})\s*월\s*(상순|중순|하순|상하순|중하순|상|중|하)?')
def parse_range(raw):
    """'12월 상순~1월 중순' → [{sm,sp,em,ep}] (여러 구간이면 리스트)"""
    s = clean_period(raw)
    s = re.sub(r'\([^)]*\)', '', s)  # 괄호 주석(예: 터널 재배 시기) 제거
    if not s or s in ('-',):
        return []
    parts = s.split(',')
    out = []
    for part in parts:
        part = part.strip()
        if not part:
            continue
        toks = TOKEN.findall(part)
        if not toks:
            continue
        def norm_p(p):
            return {'상순': '상', '중순': '중', '하순': '하', '상하순': '상하', '중하순': '중하', '': ''}.get(p, p)
        m1, sp = int(toks[0][1]), norm_p(toks[0][2])
        if len(toks) == 1:
            m2, ep = m1, sp
        else:
            m2, ep = int(toks[-1][1]), norm_p(toks[-1][2])
        def expand(p, is_end):
            if p == '상하': return '상' if not is_end else '하'
            if p == '중하': return '중' if not is_end else '하'
            return p
        out.append({'sm': m1, 'sp': expand(sp, False), 'em': m2, 'ep': expand(ep, True), 'raw': part,
                    'wrap': (m2 < m1) or ('이듬해' in part)})
    return out

# 작물 정의: id, 이름, 농사로 문서키 목록, 분류, 시장 데이터 키, 내한성(무가온 겨울 재배 가능), 비고
CROPS = [
 ('zucchini', '주키니호박', ['30651'], '과채', 'zucchini', False, '농사로 표준영농작업력은 애호박·주키니를 함께「호박」으로 다룹니다.'),
 ('squash', '애호박', ['30651'], '과채', 'squash', False, '농사로 표준영농작업력「호박」기준.'),
 ('strawberry', '딸기', ['30610', '30609'], '과채', 'strawberry', False, '촉성재배·사계성(봄 아주심기) 자료를 합쳤습니다.'),
 ('cucumber', '오이', ['30636'], '과채', 'cucumber', False, '시장 통계는 백다다기오이 기준입니다.'),
 ('tomato', '토마토·방울토마토', ['30646'], '과채', 'tomato', False, '농사로 자료는 토마토·방울토마토 공통입니다.'),
 ('watermelon', '수박', ['30627'], '과채', 'watermelon', False, ''),
 ('chamoe', '참외', ['30640'], '과채', 'chamoe', False, ''),
 ('pepper', '풋고추', ['30601', '30599'], '과채', 'pepper', False, '촉성·반촉성재배 자료를 합쳤습니다.'),
 ('paprika', '파프리카', ['30649'], '과채', 'paprika', False, '시장 통계는 반입량만 제공됩니다.'),
 ('eggplant', '가지', ['30770'], '과채', None, False, ''),
 ('napa', '배추', ['30618'], '엽채', 'napa', True, ''),
 ('iced', '얼갈이배추', ['30618'], '엽채', 'napa', True, '농사로 표준영농작업력에 얼갈이배추가 따로 없어 배추 자료를 기준으로 삼았습니다(시장 통계도 배추 참고).'),
 ('radish', '무', ['30614'], '근채', 'radish', True, ''),
 ('cabbage', '양배추', ['30634'], '엽채', 'cabbage', True, ''),
 ('carrot', '당근', ['30605'], '근채', 'carrot', True, ''),
 ('onion', '양파', ['30633'], '조미', 'onion', True, ''),
 ('daepa', '대파', ['30647'], '조미', 'daepa', True, ''),
 ('spinach', '시금치', ['30628'], '엽채', None, True, ''),
 ('naengi', '냉이', ['30604'], '엽채', None, True, ''),
 ('lettuce', '상추', ['30624'], '엽채', None, True, ''),
 ('romaine', '결구상추', ['30596'], '엽채', None, True, ''),
 ('bokchoy', '청경채', ['30643'], '엽채', None, True, ''),
 ('ssukgat', '쑥갓', ['30630'], '엽채', None, True, ''),
 ('mallow', '아욱', ['30631'], '엽채', None, True, ''),
 ('chard', '근대', ['30603'], '엽채', None, True, ''),
 ('gat', '갓', ['30595'], '엽채', None, True, ''),
 ('broccoli', '브로콜리', ['30622'], '엽채', None, True, '평야지 재배 기준.'),
 ('potato', '감자', ['30699'], '서류', None, True, ''),
 ('scallion', '쪽파', ['30639'], '조미', None, True, '농사로 자료에 시설재배 시기 값은 없습니다.'),
 ('chive', '부추', ['30620'], '조미', None, True, ''),
 ('ginger', '생강', ['30625'], '조미', None, False, ''),
 ('minari', '미나리', ['30616'], '엽채', None, True, ''),
]

FORM_TYPE = [('초촉성', '초촉성'), ('반촉성', '반촉성'), ('촉성', '촉성'), ('억제', '억제'), ('조숙', '조숙'),
             ('여름', '여름'), ('가을', '가을'), ('봄', '봄'), ('겨울', '겨울'), ('시설', '시설'), ('하우스', '하우스'),
             ('터널', '터널'), ('노지', '노지'), ('월동', '월동'), ('고랭지', '노지'), ('고령지', '노지'), ('논', '논'), ('밭', '밭')]

def form_type(name):
    n = re.sub(r'\s+', '', name)
    for key, val in FORM_TYPE:
        if key in n:
            return val
    return n

def build_crop(c):
    cid, name, keys, group, mkey, hardy, note = c
    forms = []
    temp = {}
    for k in keys:
        doc = NS.get(k)
        if not doc: continue
        for kk, vv in (doc.get('temp') or {}).items():
            if vv and vv != '-' and ('적온' in kk or kk in ('학명', '분류')):
                kk2 = kk.replace('모기르기적온', '모 기르기 적온')
                temp.setdefault(kk2, vv)
        for f in doc.get('forms', []):
            fname = re.sub(r'\s+', ' ', f['name']).strip()
            rng = {k: parse_range(f.get(k, '')) for k in ('sow', 'plant', 'harvest', 'peak')}
            if not (rng['harvest'] or rng['sow'] or rng['plant']):
                continue
            forms.append({
                'name': fname,
                'type': form_type(fname),
                'sow': clean_period(f.get('sow', '')),
                'plant': clean_period(f.get('plant', '')),
                'harvest': clean_period(f.get('harvest', '')),
                'peak': clean_period(f.get('peak', '')),
                'nursery': clean_period(f.get('nursery', '')),
                'heat': clean_period(f.get('heat', '')),
                'region': clean_period(f.get('region', '')),
                'rng': rng,
            })
    return {
        'id': cid, 'name': name, 'group': group, 'market': mkey, 'coldHardy': hardy,
        'note': note, 'temp': temp, 'forms': forms,
        'source': '농촌진흥청 농사로 표준영농작업력(' + ','.join(keys) + ')',
    }

def main():
    crops = [build_crop(c) for c in CROPS]
    # 시장 데이터 정리 (OASIS)
    o_by_title = {}
    for o in OASIS:
        o_by_title.setdefault(o['title'], o)
    def find_oasis(substr, kind):
        for o in OASIS:
            if substr in o['title'] and o['kind'] == kind and ('장기동향' in o['title']):
                return o
        return None
    market = {}
    def oasis_entry(price_title, vol_title, label, proxy=False):
        p = find_oasis(price_title, 'price') if price_title else None
        v = find_oasis(vol_title, 'volume') if vol_title else None
        def ser(o):
            if not o: return None
            return {k: {'name': s['name'], 'monthly': s['monthly'], 'periods': s['periods']} for k, s in o['series'].items()}
        return {
            'source': 'KREI 농업관측센터 OASIS · 가락도매시장(서울특별시농수산식품공사)',
            'label': label, 'proxy': proxy,
            'priceUnit': p['unit'] if p else None, 'volumeUnit': v['unit'] if v else None,
            'price': ser(p), 'volume': ser(v),
            'note': '평년 = 최근 5년(2021~2025) 일별 값 중 최대·최소를 뺀 3개년 평균, 5일 이동평균 기준.',
        }
    market['squash'] = oasis_entry('호박(애호박) 도매가격', '호박(애호박) 반입량', '애호박')
    market['cucumber'] = oasis_entry('오이(백다다기) 도매가격', '오이(백다다기) 반입량', '오이(백다다기)')
    market['tomato'] = oasis_entry('토마토 도매가격', '토마토 반입량', '토마토')
    market['watermelon'] = oasis_entry('수박 도매가격', '수박 반입량', '수박')
    market['chamoe'] = oasis_entry('참외(일반) 도매가격', '참외(일반) 반입량', '참외(일반)')
    market['strawberry'] = oasis_entry('딸기 도매가격', '딸기 반입량', '딸기')
    market['pepper'] = oasis_entry('청양계풋고추 도매가격', '청양계풋고추 반입량', '풋고추(청양계)')
    market['paprika'] = oasis_entry(None, '빨강파프리카 도매가격', '파프리카(빨강, 반입량만 제공)')
    market['eggplant'] = None
    market['napa'] = oasis_entry('배추 도매가격', '배추 반입량', '배추')
    market['radish'] = oasis_entry('무 도매가격', '무 반입량', '무')
    market['cabbage'] = oasis_entry('양배추 도매가격', '양배추 반입량', '양배추')
    market['carrot'] = oasis_entry('당근 도매가격', '당근 반입량', '당근')
    market['onion'] = oasis_entry('양파 도매가격', '양파 반입량', '양파(년산)')
    market['daepa'] = oasis_entry('대파 도매가격', '대파 반입량', '대파')
    # 주키니(정산) 는 별도 파일 그대로 병합
    z = json.load(open(os.path.join(ROOT, 'data/market-zucchini.json'), encoding='utf-8'))
    market['zucchini'] = z

    # 2026 시리즈가 없는 품목(양파·딸기 등 년산)은 note 추가
    out_crops = {'meta': {
        'app': '하우스 작부달력',
        'url': 'https://plan.jacobtalktoyou.com',
        'crops': len(crops),
        'sources': [
            '농촌진흥청 농사로(nongsaro.go.kr) 농작업일정(표준영농작업력)',
            'KREI 농업관측센터 OASIS · 가락도매시장(서울특별시농수산식품공사)',
            '농림축산식품부 공공데이터포털 도매시장 정산 가격 정보(전국 32개 공영도매시장)',
        ]}, 'crops': crops}
    json.dump(out_crops, open(os.path.join(ROOT, 'data/crops.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    market_clean = {k: v for k, v in market.items() if v}
    json.dump(market_clean, open(os.path.join(ROOT, 'data/market.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    # 검증 출력
    for c in crops:
        print(c['id'], c['name'], 'forms:', len(c['forms']), 'market:', bool(c['market'] and market_clean.get(c['market'])))
        for f in c['forms']:
            print('   ', f['type'], '|', f['name'], '| sow', f['rng']['sow'], '| plant', f['rng']['plant'], '| harv', f['rng']['harvest'], '| peak', f['rng']['peak'])
    print('market keys', list(market_clean.keys()))

if __name__ == '__main__':
    main()
