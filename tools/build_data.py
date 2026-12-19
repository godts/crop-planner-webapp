#!/usr/bin/env python3
"""농사로 표준영농작업력(전체 작목) + 손검수 보정(manual_forms.json) + KREI OASIS + 정산가격(주키니)을
앱용 JSON(data/crops.json, data/market.json)으로 합친다."""
import json, re, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NS = json.load(open(os.path.join(ROOT, 'raw/nongsaro-schedules.json'), encoding='utf-8'))
OASIS = json.load(open(os.path.join(ROOT, 'data/market-oasis.json'), encoding='utf-8'))
MANUAL = json.load(open(os.path.join(ROOT, 'tools/manual_forms.json'), encoding='utf-8'))
BY_DOC = MANUAL.get('by_doc', {})
EXTRA = MANUAL.get('extra_crops', [])


def clean_period(s):
    s = (s or '').strip()
    s = s.replace('히순', '하순').replace('중 월순', '중순')
    s = s.replace('상·중순', '상중순').replace('중·하순', '중하순').replace('상·하순', '상하순')
    s = re.sub(r'(\d+)\s*[~∼]\s*(\d+)\s*월', r'\1월~\2월', s)
    s = re.sub(r'(\d)월상', r'\1월 상순', s)
    s = s.replace(' ∼ ', '~').replace('~ ', '~').replace(' ~', '~').replace('∼', '~').replace('～', '~')
    s = re.sub(r'\s+', ' ', s).strip()
    return s


TOKEN = re.compile(r'(이듬해|다음\s*해)?\s*(\d{1,2})\s*월\s*(상중순|중하순|상하순|상순|중순|하순|상|중|하)?')


def parse_range(raw):
    """'12월 상순~1월 중순' → [{sm,sp,em,ep,raw,wrap}] (여러 구간이면 리스트)"""
    s = clean_period(raw)
    s = re.sub(r'\([^)]*\)', '', s)
    if not s or s in ('-',):
        return []
    out = []
    for part in s.split(','):
        part = part.strip()
        if not part:
            continue
        toks = TOKEN.findall(part)
        if not toks:
            continue

        def norm_p(p):
            return {'상순': '상', '중순': '중', '하순': '하', '상중순': '상중', '중하순': '중하', '상하순': '상하', '': ''}.get(p, p)

        m1, p1 = int(toks[0][1]), norm_p(toks[0][2])
        m2, p2 = (m1, p1) if len(toks) == 1 else (int(toks[-1][1]), norm_p(toks[-1][2]))

        def expand(p, is_end):
            if p == '상하':
                return '상' if not is_end else '하'
            if p == '중하':
                return '중' if not is_end else '하'
            if p == '상중':
                return '상' if not is_end else '중'
            return p

        out.append({'sm': m1, 'sp': expand(p1, False), 'em': m2, 'ep': expand(p2, True), 'raw': part,
                    'wrap': (m2 < m1) or ('이듬해' in part) or ('다음' in part and '해' in part)})
    return out


FORM_TYPE = [('초촉성', '초촉성'), ('반촉성', '반촉성'), ('촉성', '촉성'), ('억제', '억제'), ('조숙', '조숙'),
             ('여름', '여름'), ('가을', '가을'), ('봄', '봄'), ('겨울', '겨울'), ('시설', '시설'), ('하우스', '하우스'),
             ('터널', '터널'), ('노지', '노지'), ('월동', '월동'), ('고랭지', '노지'), ('고령지', '노지'), ('논', '논'), ('밭', '밭')]


def form_type(name):
    n = re.sub(r'\s+', '', name)
    for key, val in FORM_TYPE:
        if key in n:
            return val
    return n


def make_form(f):
    rng = {}
    for k in ('sow', 'plant', 'harvest', 'peak'):
        if isinstance(f.get('rng'), dict) and k in f['rng']:
            rng[k] = f['rng'][k]
        else:
            rng[k] = parse_range(f.get(k, ''))
    out = {
        'name': re.sub(r'\s+', ' ', f['name']).strip(),
        'type': form_type(f['name']),
        'sow': clean_period(f.get('sow', '')),
        'plant': clean_period(f.get('plant', '')),
        'harvest': clean_period(f.get('harvest', '')),
        'peak': clean_period(f.get('peak', '')),
        'nursery': clean_period(f.get('nursery', '')),
        'heat': clean_period(f.get('heat', '')),
        'region': clean_period(f.get('region', '')),
        'rng': rng,
    }
    if f.get('note'):
        out['note'] = f['note']
    return out


# 작물 정의: id, 이름, 농사로 문서키 목록, 분류, 시장 데이터 키, 내한성(무가온 겨울 재배 가능), 비고
CROPS = [
    # ---------- 1차 수집 32종 ----------
    ('zucchini', '주키니호박', ['30651'], '과채', 'zucchini', False, '농사로 표준영농작업력은 애호박·주키니를 함께「호박」으로 다룹니다.'),
    ('squash', '애호박', ['30651'], '과채', 'squash', False, '농사로 표준영농작업력「호박」기준.'),
    ('strawberry', '딸기', ['30610', '30609'], '과채', 'strawberry', False, '촉성재배·사계성(봄 아주심기) 자료를 합쳤습니다.'),
    ('cucumber', '오이', ['30636'], '과채', 'cucumber', False, '시장 통계는 백다다기오이 기준입니다.'),
    ('tomato', '토마토·방울토마토', ['30646'], '과채', 'tomato', False, '농사로 자료는 토마토·방울토마토 공통입니다.'),
    ('watermelon', '수박', ['30627'], '과채', 'watermelon', False, ''),
    ('chamoe', '참외', ['30640'], '과채', 'chamoe', False, ''),
    ('pepper', '풋고추', ['30601', '30599'], '과채', 'pepper', False, '촉성·반촉성재배 자료를 합쳤습니다.'),
    ('paprika', '파프리카', ['30649'], '과채', 'paprika', False, '시장 통계는 반입량만 제공됩니다.'),
    ('eggplant', '가지', ['30770'], '과채', 'eggplant', False, ''),
    ('napa', '배추', ['30618'], '엽채', 'napa', True, ''),
    ('iced', '얼갈이배추', ['30618'], '엽채', 'napa', True, '농사로 표준영농작업력에 얼갈이배추가 따로 없어 배추 자료를 기준으로 삼았습니다(시장 통계도 배추 참고).'),
    ('radish', '무', ['30614'], '근채', 'radish', True, ''),
    ('cabbage', '양배추', ['30634'], '엽채', 'cabbage', True, ''),
    ('carrot', '당근', ['30605'], '근채', 'carrot', True, ''),
    ('onion', '양파', ['30633'], '조미', 'onion', True, ''),
    ('daepa', '대파', ['30647'], '조미', 'daepa', True, ''),
    ('spinach', '시금치', ['30628'], '엽채', 'spinach', True, ''),
    ('naengi', '냉이', ['30604'], '엽채', 'naengi', True, ''),
    ('lettuce', '상추', ['30624'], '엽채', 'lettuce', True, ''),
    ('romaine', '결구상추', ['30596'], '엽채', 'romaine', True, ''),
    ('bokchoy', '청경채', ['30643'], '엽채', 'bokchoy', True, ''),
    ('ssukgat', '쑥갓', ['30630'], '엽채', 'ssukgat', True, ''),
    ('mallow', '아욱', ['30631'], '엽채', 'mallow', True, ''),
    ('chard', '근대', ['30603'], '엽채', 'chard', True, ''),
    ('gat', '갓', ['30595'], '엽채', 'gat', True, ''),
    ('broccoli', '브로콜리', ['30622'], '엽채', 'broccoli', True, '평야지 재배 기준.'),
    ('potato', '감자', ['30699'], '서류', 'potato', True, ''),
    ('scallion', '쪽파', ['30639'], '조미', 'scallion', True, '농사로 자료에 시설재배 시기 값은 없습니다.'),
    ('chive', '부추', ['30620'], '조미', 'chive', True, ''),
    ('ginger', '생강', ['30625'], '조미', 'ginger', False, ''),
    ('minari', '미나리', ['30616'], '엽채', 'minari', True, ''),
    # ---------- 2차 추가: 농사로 표준영농작업력 나머지 작목 ----------
    ('godeulppagi', '고들빼기', ['30597'], '엽채', 'godeulppagi', True, '전국 32개 공영도매시장 정산 가격 정보(고들빼기)와 연결해 반입량·경락가 그래프와 노지 출하 마감선을 계산합니다.'),
    ('gosari', '고사리', ['30598'], '특용/산채', 'gosari', True, '다년생 산채(수확기만 표기).'),
    ('gomchwi', '곰취', ['30602'], '특용/산채', 'gomchwi', True, '다년생 산채(수확기만 표기).'),
    ('dureup', '두릅', ['30606'], '특용/산채', 'dureup', True, '다년생 산채.'),
    ('garlic', '마늘', ['30611'], '조미', 'garlic', True, ''),
    ('garlic-leaf', '잎마늘', ['30612'], '조미', 'garlic-leaf', True, ''),
    ('radish-highland', '고랭지무', ['30615'], '근채', 'radish', True, '고랭지(여름) 재배 작형.'),
    ('napa-highland', '고랭지배추', ['30619'], '엽채', 'napa', True, '고랭지(여름) 재배 작형.'),
    ('broccoli-highland', '브로콜리(고랭지)', ['30621'], '엽채', 'broccoli', True, '고랭지 재배 작형.'),
    ('beet', '비트', ['30623'], '근채', 'beet', True, ''),
    ('celery', '셀러리', ['30626'], '엽채', 'celery', True, ''),
    ('sinsuncho', '신선초', ['30629'], '엽채', 'sinsuncho', True, ''),
    ('asparagus', '아스파라거스', ['30632'], '엽채', 'asparagus', True, '다년생: 농사로 표기상 파종·정식 시기가 연수(포기 이용) 기준이라 생육일수는 기본값으로 계산됩니다.'),
    ('lotus', '연근', ['30635'], '근채', 'lotus', True, ''),
    ('redcabbage', '적채', ['30638'], '엽채', 'redcabbage', True, ''),
    ('chamchwi', '참취(취나물)', ['30641'], '특용/산채', 'chamchwi', True, '다년생 산채(수확기만 표기).'),
    ('chicory-leaf', '치커리(잎)', ['258609'], '엽채', 'chicory-leaf', True, '쌈용 잎치커리.'),
    ('chicory-chicon', '치커리(치콘)', ['30644'], '엽채', 'chicory-chicon', True, '뿌리치커리(치콘).'),
    ('cauliflower', '컬리플라워', ['258607'], '엽채', 'cauliflower', True, '고랭지 재배 작형.'),
    ('taro', '토란', ['30645'], '서류', 'taro', False, ''),
    ('padeudeuk', '파드득나물', ['258611'], '특용/산채', 'chamnamul', True, '다년생 산채(수확기만 표기). 시장에 참나물로 유통되기도 합니다.'),
    ('parsley', '파슬리', ['258608'], '엽채', 'parsley', True, ''),
    ('piment', '피망', ['30650'], '과채', 'piment', False, ''),
    ('pumpkin-old', '늙은호박', ['30652'], '과채', 'pumpkin-old', False, ''),
    ('pumpkin-sweet', '단호박', ['30653'], '과채', 'pumpkin-sweet', False, ''),
    ('melon', '멜론', ['30613'], '과채', 'melon', False, ''),
    ('rice-transplant', '벼(기계이앙)', ['30697'], '기타', None, False, ''),
    ('rice-direct', '벼(직파)', ['30698'], '기타', None, False, ''),
    ('kidneybean', '강낭콩', ['30700'], '특용/산채', 'kidneybean', False, ''),
    ('sweetpotato', '고구마', ['30701'], '서류', 'sweetpotato', False, ''),
    ('mungbean', '녹두', ['30702'], '특용/산채', None, False, ''),
    ('perilla-leaf', '들깨(잎)', ['30607'], '엽채', 'perilla-leaf', False, '쌈용 잎들깨. 시설 촉성·반촉성재배는 전조 처리가 필요합니다.'),
    ('perilla-seed', '들깨(종실)', ['30703'], '특용/산채', 'perilla-seed', False, ''),
    ('peanut', '땅콩', ['30704'], '특용/산채', 'peanut', False, ''),
    ('barley-malt', '맥주보리', ['30705'], '특용/산채', None, True, ''),
    ('buckwheat', '메밀', ['30706'], '특용/산채', 'buckwheat', False, ''),
    ('wheat', '밀', ['30707'], '특용/산채', None, True, ''),
    ('sorghum', '수수', ['30708'], '특용/산채', 'sorghum', False, ''),
    ('corn', '옥수수', ['30709'], '특용/산채', 'corn', False, ''),
    ('pea', '완두', ['30710'], '특용/산채', 'pea', True, ''),
    ('rapeseed', '유채', ['30711'], '특용/산채', 'rapeseed', True, ''),
    ('barley', '일반보리', ['30712'], '특용/산채', 'barley', True, ''),
    ('foxtailmillet', '조', ['30713'], '특용/산채', None, False, ''),
    ('sesame', '참깨', ['30714'], '특용/산채', 'sesame', False, ''),
    ('soybean', '콩', ['30715'], '특용/산채', 'soybean', False, '논농사「콩(논재배)」는 전략작물 가이드북(PDF)만 있어 밭 콩 자료로 갈음합니다.'),
    ('adzuki', '팥', ['30716'], '특용/산채', 'adzuki', False, ''),
    ('edamame', '풋콩', ['30717'], '특용/산채', 'edamame', False, ''),
    ('oyster-mushroom', '느타리버섯', ['30733'], '기타', 'oyster-mushroom', False, ''),
    ('reishi', '영지버섯', ['30734'], '기타', None, False, ''),
    ('champignon', '양송이', ['30735'], '기타', 'champignon', False, ''),
    ('enoki', '팽이버섯', ['30736'], '기타', 'enoki', False, ''),
    ('goji', '구기자', ['30739'], '특용/산채', None, True, '다년생 약용작물.'),
    ('balloonflower', '도라지', ['30740'], '특용/산채', 'balloonflower', True, '다년생 약용작물(수확 2~3년 차).'),
    ('deodeok', '더덕', ['30741'], '특용/산채', 'deodeok', True, '다년생 약용작물(수확 2~3년 차).'),
    ('eucommia', '두충', ['30743'], '특용/산채', None, True, '다년생 약용나무.'),
    ('yam', '마(산약)', ['30747'], '특용/산채', 'yam', False, ''),
    ('omija', '오미자', ['30749'], '특용/산채', None, True, '다년생 덩굴 약용작물.'),
    ('gastrodia', '천마', ['30756'], '특용/산채', None, False, '다년생(자마식재 18개월 후 수확).'),
    ('astragalus', '황기', ['30761'], '특용/산채', 'astragalus', True, ''),
]


def build_crop(c):
    cid, name, keys, group, mkey, hardy, note = c
    forms = []
    temp = {}
    docs = []
    extra_notes = []
    for k in keys:
        doc = NS.get(k)
        if not doc:
            continue
        docs.append(k)
        for kk, vv in (doc.get('temp') or {}).items():
            if vv and vv != '-' and ('적온' in kk or kk in ('학명', '분류')):
                kk2 = kk.replace('모기르기적온', '모 기르기 적온')
                temp.setdefault(kk2, vv)
        man = BY_DOC.get(k)
        if man and man.get('override'):
            for fm in man.get('forms', []):
                forms.append(make_form(fm))
            if man.get('note'):
                extra_notes.append(man['note'])
            continue
        for f in doc.get('forms', []):
            forms.append(make_form(f))
    note_parts = [note] + extra_notes
    note = ' '.join(x for x in note_parts if x)
    forms = dedupe_forms(forms)
    return {
        'id': cid, 'name': name, 'group': group, 'market': mkey, 'coldHardy': hardy,
        'note': note, 'temp': temp, 'forms': forms,
        'source': '농촌진흥청 농사로 표준영농작업력(' + ','.join(keys) + ')',
    }



def dedupe_forms(forms):
    """같은 작형 이름의 중복(저장용 열 등)을 정리한다.
    - 이름·파종·수확이 같은 행은 한 번만
    - 수확기가 비었거나 '-'인 행은 같은 이름의 정상 행이 있으면 버린다
    """
    def keyname(f):
        return re.sub(r'\s+', '', f['name'])

    good_names = {keyname(f) for f in forms if f['rng'].get('harvest')}
    out = []
    seen = set()
    for f in forms:
        k = (keyname(f), f['sow'], f['harvest'])
        if k in seen:
            continue
        seen.add(k)
        if not f['rng'].get('harvest') and keyname(f) in good_names:
            continue
        out.append(f)
    return out


def build_extra(e):
    return {
        'id': e['id'], 'name': e['name'], 'group': e.get('group', '기타'), 'market': e.get('market'),
        'coldHardy': bool(e.get('coldHardy')), 'note': e.get('note', ''), 'temp': e.get('temp') or {},
        'forms': [make_form(f) for f in e.get('forms', [])],
        'source': e.get('source', ''),
    }


# ---------- 2026-12-19: 하우스·시설 작부달력 정합성 — 노지(밭) 작형 제거 ----------
# 하우스 작부달력에 남기는 작형 유형:
#   촉성·초촉성·반촉성·억제(시설 촉성/억제), 시설·하우스·터널(보호 재배),
#   봄·여름·가을·겨울·조숙·조기재배·월동·자구재배·잎마늘재배(계절·시설 재배 작형)
PROTECTED_FORM_TYPES = {
    '촉성', '초촉성', '반촉성', '억제', '시설', '하우스', '터널',
    '봄', '여름', '가을', '겨울', '조숙', '월동', '자구재배', '조기재배', '잎마늘재배',
}
# 이름에 아래 표현이 들어가면 순수 노지(밭) 재배 작형으로 본다.
# 단, 이름에 하우스·시설·터널·비가림이 함께 있으면(예: '가을 파종(노지·하우스)') 시설 재배로 남긴다.
OUTDOOR_NAME = re.compile(r'(노지|고랭지|고냉지|고령지|보통재배|보\s*통\s*재\s*배|일반\(보통\)|논미나리|밭미나리|멀칭|직파|육묘이식|비닐피복|답리작|전작|단작|2모작|기계이앙|만기재배|보통기재배)')
FACILITY_NAME = re.compile(r'(하우스|시설|터널|비가림)')
# 작형 이름은 계절명이지만 실제로는 밭 전용인 작물(곡식·두류·유지·약용 다년생·고랭지 등)은 데이터에서 뺀다.
FIELD_ONLY_CROPS = {
    'buckwheat', 'wheat', 'rapeseed', 'soybean', 'balloonflower', 'astragalus', 'omija',
    'napa-highland', 'broccoli-highland', 'deodeok', 'eucommia',
}


def is_outdoor_form(f):
    if f.get('type') not in PROTECTED_FORM_TYPES:
        return True
    name = f.get('name', '')
    if OUTDOOR_NAME.search(name) and not FACILITY_NAME.search(name):
        return True
    return False


def prune_outdoor(crops):
    """순수 노지 작형을 제거한다. 노지 작형만 있던 작물은 목록에서 뺀다.
    (파종·정식 시기 수치가 원래 없는 작물은 직접 계산 안내용으로 남긴다.)"""
    out = []
    for c in crops:
        if c['id'] in FIELD_ONLY_CROPS:
            continue
        if not c['forms']:
            out.append(c)
            continue
        kept = [f for f in c['forms'] if not is_outdoor_form(f)]
        if not kept:
            continue
        c['forms'] = kept
        out.append(c)
    return out


# ---------- 2026-12-19: 작형별 한겨울(12~2월) 무가온 재배 가능 여부 ----------
# 작물의 coldHardy 값은 작형에 대한 기본값으로 쓰고, 아래는 작형 단위로 덮어쓴다.
#   False: 한겨울 무가온 하우스에서 가온(열풍기)이 필요
#   True : 작물 coldHardy 값과 관계없이 무가온 가능(원문에 '무가온' 명시 등)
WINTER_FORM_OVERRIDES = {
    ('dureup', '정아삽 촉성재배'): False,            # 정아삽 촉성(삽목 촉성)은 12월 이후 가온 하우스
    ('asparagus', '촉성재배'): False,                 # 농사로 원문 '12월 이후 가온'
    ('celery', '봄 씨뿌림재배'): False,               # 12~2월 육묘는 가온 온상 필요
    ('gosari', '촉성재배'): False,                    # 산채 촉성재배는 가온·보온 하우스
    ('gomchwi', '촉 성 재 배'): False,
    ('chamchwi', '촉성재배'): False,
    ('padeudeuk', '촉성재배'): False,
    ('godeulppagi', '하우스무가온 억제재배'): True,   # 원문 명시 '하우스무가온'
    ('cilantro', '가을~겨울 하우스(무가온 비가림)'): True,
    ('cilantro', '겨울~초봄 하우스(무가온)'): True,
    ('naengi', '촉성재배'): True,                     # 냉이 촉성: 무가온 하우스·터널 월동 재배
}


def apply_winter_overrides(crops):
    for c in crops:
        for f in c['forms']:
            key = (c['id'], f['name'])
            if key in WINTER_FORM_OVERRIDES:
                f['winter'] = WINTER_FORM_OVERRIDES[key]


def main():
    crops = [build_crop(c) for c in CROPS] + [build_extra(e) for e in EXTRA]
    crops = prune_outdoor(crops)
    apply_winter_overrides(crops)

    # 시장 데이터 정리 (OASIS)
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
            if not o:
                return None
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
    z.setdefault('label', '주키니(정산 5개년)')
    market['zucchini'] = z
    # 2026-12-19 추가: 나머지 정산 품목(고들빼기·고수 등 68종) — tools/aggregate_settle.py가 만든 파일
    settle_path = os.path.join(ROOT, 'data/market-settle.json')
    if os.path.exists(settle_path):
        settle = json.load(open(settle_path, encoding='utf-8'))
        market.update(settle)

    out_crops = {'meta': {
        'app': '하우스 작부달력',
        'url': 'https://plan.jacobtalktoyou.com',
        'crops': len(crops),
        'sources': [
            '농촌진흥청 농사로(nongsaro.go.kr) 농작업일정(표준영농작업력) 전체 채소·특용·약용·산채·식량작목',
            '농촌진흥청 농업기술길잡이 140 엽채류·무(고수·달래·열무), 농촌진흥청 그린매거진(봄동), 한국임업진흥원 산나물류 매뉴얼(참나물), 경기도농업기술원·용인시 농업기술센터·제주특별자치도농업기술원·농사로 영농활용기술(케일·돌나물·세발나물 등)',
            'KREI 농업관측센터 OASIS · 가락도매시장(서울특별시농수산식품공사)',
            '농림축산식품부 공공데이터포털 도매시장 정산 가격 정보(전국 32개 공영도매시장)',
        ]}, 'crops': crops}
    json.dump(out_crops, open(os.path.join(ROOT, 'data/crops.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    market_clean = {k: v for k, v in market.items() if v}
    json.dump(market_clean, open(os.path.join(ROOT, 'data/market.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    # 검증 출력
    for c in crops:
        print(c['id'], c['name'], c['group'], 'forms:', len(c['forms']), 'market:', bool(c['market'] and market_clean.get(c['market'])))
    print('crops', len(crops), 'market keys', list(market_clean.keys()))


if __name__ == '__main__':
    main()
