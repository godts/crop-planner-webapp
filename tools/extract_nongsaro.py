#!/usr/bin/env python3
"""농사로(nongsaro.go.kr) 표준영농작업력 hwpx → 원자료 JSON 추출 (v3, 전체 작목).

각 hwpx(작목별 농작업일정)에서
  - '작형별 출하시기' 표(작형/씨뿌림/아주심기/수확기/성출하기 등)
  - '주요 재배 형태' 표(재배유형/지역/파종기/정식기/수확기 등) — v3 추가
  - '재배적 특성' 표(학명·분류·발생/생육 적온)
  - 씨뿌림·아주심기 시기 문단
를 뽑아 JSON으로 저장한다.

사용법:
  python3 tools/extract_nongsaro.py [hwpx 폴더]
    - 기본 폴더: /workspace/.tmp/cropplan/all_hwpx
    - 이미 raw/nongsaro-schedules.json에 있는 작목(1차 수집 34문서)은 손대지 않고 그대로 두고,
      없는 작목만 새로 파싱해 합친다. (1차 수집분은 손으로 검수한 형태 보존)
"""
import zipfile, re, json, sys, glob, os
import xml.etree.ElementTree as ET

P = '{http://www.hancom.co.kr/hwpml/2011/paragraph}'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'raw', 'nongsaro-schedules.json')
ITEMS = json.load(open(os.path.join(ROOT, 'raw', 'nongsaro-items.json'), encoding='utf-8'))
LABELS = {x['cntntsNo']: x['name'] for x in ITEMS}


def ns(s):
    return re.sub(r'\s+', '', s or '')


def read_tables(z):
    root = ET.fromstring(z.read('Contents/section0.xml').decode('utf-8'))
    out = []
    for tb in root.iter(P + 'tbl'):
        rows = []
        for tr in tb.findall('./' + P + 'tr'):
            cells = [re.sub(r'\s+', ' ', ''.join(t.text or '' for t in tc.iter(P + 't'))).strip()
                     for tc in tr.findall('./' + P + 'tc')]
            rows.append(cells)
        out.append(rows)
    return out


def read_paras(z):
    root = ET.fromstring(z.read('Contents/section0.xml').decode('utf-8'))
    out = []
    for p in root.iter(P + 'p'):
        t = re.sub(r'\s+', ' ', ''.join(tt.text or '' for tt in p.iter(P + 't'))).strip()
        if t:
            out.append(t)
    return out


# ---------- 기간 문자열 정리·파싱 ----------
def clean_period(s):
    s = (s or '').strip()
    s = s.replace('히순', '하순').replace('중 월순', '중순')
    s = s.replace('상·중순', '상중순').replace('중·하순', '중하순').replace('상·하순', '상하순')
    s = s.replace('상 · 중순', '상중순').replace('중 · 하순', '중하순')
    s = re.sub(r'(\d+)\s*[~∼]\s*(\d+)\s*월', r'\1월~\2월', s)
    s = re.sub(r'(\d)월상', r'\1월 상순', s)
    s = s.replace(' ∼ ', '~').replace('~ ', '~').replace(' ~', '~').replace('∼', '~').replace('～', '~').replace('–', '~')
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
        if len(toks) == 1:
            m2, p2 = m1, p1
        else:
            m2, p2 = int(toks[-1][1]), norm_p(toks[-1][2])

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


# ---------- 온도·특성 ----------
def parse_temp(tabs, paras):
    temp = {}
    for rows in tabs:
        for r in rows:
            cells = [re.sub(r'\s+', ' ', c).strip() for c in r]
            for i, c in enumerate(cells):
                cc = ns(c)
                if cc in ('발아적온', '모기르기적온', '생육적온', '저장적온', '개화적온', '야간적온') and i + 1 < len(cells):
                    v = cells[i + 1].strip()
                    if v and v not in ('생육온도', '적온', '-') and len(v) < 40:
                        temp.setdefault(cc, v)
                if cc in ('학명', '분류') and i + 1 < len(cells) and len(cells[i + 1]) < 80:
                    if cc not in temp:
                        temp[cc] = cells[i + 1].strip()
            hs = [ns(c) for c in cells]
            if sum(1 for h in hs if '적온' in h) >= 2 and len(rows) > 1:
                for j, h in enumerate(hs):
                    if '적온' in h and j < len(rows[1]):
                        v = rows[1][j].strip()
                        if v and v != '-':
                            temp.setdefault(h, v)
    for t in paras:
        for key in ('발아적온', '모 기르기 적온', '생육적온', '저장적온'):
            if key not in temp:
                m = re.search(key + r'\s*([0-9][0-9~\-–℃\. ]*℃?)', t)
                if m:
                    temp[key] = m.group(1).strip()
    return temp


# ---------- 작형 표 ----------
CLASSIC_HEAD = {'씨뿌림': 'sow', '파종': 'sow', '파종기': 'sow', '모기르기': 'nursery', '아주심기': 'plant', '정식': 'plant',
                '정식기': 'plant', '이식기': 'plant', '수확기': 'harvest', '수확': 'harvest', '수확시기': 'harvest',
                '성출하기': 'peak', '출하기': 'harvest', '보온시기': 'heat', '주재배지역': 'region', '재배지역': 'region'}


def parse_classic(tabs):
    """'작형별 출하시기' 표 (1차 수집 방식 + v3 보정: 병합칸 이름 합치기·첫 열 우선·중복 제거)"""
    forms = []
    seen = set()
    for rows in tabs:
        if not rows:
            continue
        h = [ns(c) for c in rows[0]]
        if not h:
            continue
        is_form_table = ('작형' in h[0] or '재배형태' in h[0] or '재배 형' in h[0] or '재배형' in h[0]
                         or (len(rows) > 1 and ('작형' in ns(rows[1][0]) or '재배형' in ns(rows[1][0]))))
        if not is_form_table:
            continue
        if not any(('수확' in x or '출하' in x) for x in h):
            continue
        cols = []
        used = set()
        for c in h:
            if '저장' in c:
                cols.append('storage')
                continue
            key = CLASSIC_HEAD.get(c) or CLASSIC_HEAD.get(ns(c))
            if not key:
                for k, v in CLASSIC_HEAD.items():
                    if k in c:
                        key = v
                        break
            if key and key in used:
                key = None
            if key:
                used.add(key)
            cols.append(key or c)
        prev = ''
        for r in rows[1:]:
            if not r or not any(r):
                continue
            if len(r) == len(cols) - 1 and r and re.match(r'^[0-9]', r[0]) and prev:
                r = [prev + ' (중부)'] + r
            if len(r) > len(cols):
                r = [' '.join(r[:len(r) - len(cols) + 1])] + r[len(r) - len(cols) + 1:]
            if len(r) < len(cols):
                r = r + [''] * (len(cols) - len(r))
            name = r[0]
            if not name or ns(name) in ('작형', '작 형', '재배형태'):
                continue
            prev = name
            f = {'name': name, 'sow': '', 'plant': '', 'harvest': '', 'peak': '', 'nursery': '', 'heat': '', 'region': ''}
            for i, key in enumerate(cols):
                if key in f and i < len(r):
                    f[key] = r[i]
            if not (f['sow'] or f['harvest'] or f['plant']):
                continue
            sig = (ns(f['name']), ns(f['sow']), ns(f['harvest']))
            if sig in seen:
                continue
            seen.add(sig)
            forms.append(f)
    return forms


HKEY = [
    ('name', ('재배유형', '재배 유형', '재배양식', '재배 양식', '재배형태', '재배 형태', '구분', '작형', '품종', '품종별')),
    ('region', ('재배지역', '재배 지역', '적용지역', '적용 지역', '지대별', '지대', '지역', '재배지')),
    ('method', ('재배방법', '재배 방법', '파종방법')),
    ('sow', ('파종기', '파종시기', '파종 시기', '파종적기', '파종 적기', '파종적기(파종한계기)', '씨뿌림', '파종')),
    ('plant', ('정식기', '정식 시기', '정식시기', '정식', '아주심기', '아주심기 시기', '이식기', '이식 시기')),
    ('harvest', ('수확기', '수확시기', '수확 시기', '수확 적기', '수확', '출하기', '출하시기')),
    ('peak', ('성출하기',)),
]


def colkey(cell):
    c = ns(cell)
    for key, names in HKEY:
        for n in names:
            if c == ns(n):
                return key
    for key, names in HKEY:
        for n in names:
            if ns(n) and ns(n) in c and len(c) < 20:
                return key
    return None


DATE_RE = re.compile(r'(\d{1,2})\s*월|\d{1,2}\s*\.\s*\d{1,2}')


def has_date(s):
    return bool(DATE_RE.search(s or ''))


def parse_generic(tabs):
    """'주요 재배 형태' 류의 표: 파종기·수확기 열이 있는 일반 표"""
    forms = []
    for rows in tabs:
        if len(rows) < 2:
            continue
        got = False
        for hdr_n in (1,):
            heads = [re.sub(r'\(.*?\)', '', h) for h in rows[0]]
            keys = [colkey(h) for h in heads]
            if 'harvest' not in keys:
                continue
            ncol = len(keys)
            body = rows[hdr_n:]
            if not any(any(has_date(c) for c in r) for r in body):
                continue
            for r in body:
                if not r or not any(c.strip() for c in r):
                    continue
                rr = list(r)
                if len(rr) > ncol:
                    extra = len(rr) - ncol
                    cand = ' '.join(x for x in rr[:extra + 1] if x).strip()
                    rr = [cand] + rr[extra + 1:]
                while len(rr) < ncol:
                    rr.append('')
                f = {'name': '', 'sow': '', 'plant': '', 'harvest': '', 'peak': '', 'nursery': '', 'heat': '', 'region': ''}
                parts = []
                for i, k in enumerate(keys):
                    if k in ('name', 'method') and rr[i]:
                        parts.append(rr[i])
                    elif k == 'region':
                        f['region'] = (f['region'] + ' ' + rr[i]).strip()
                    elif k in f:
                        f[k] = rr[i]
                f['name'] = ' '.join(parts) or f['region'] or '기본'
                if not f['harvest'] or not (has_date(f['harvest']) or has_date(f['sow'])):
                    continue
                if any(x['name'] == f['name'] and x['harvest'] == f['harvest'] for x in forms):
                    continue
                forms.append(f)
            got = True
        if got:
            continue
    return forms


def parse_file(path):
    num = os.path.basename(path).split('_')[0]
    z = zipfile.ZipFile(path)
    tabs = read_tables(z)
    ps = read_paras(z)
    forms = parse_classic(tabs)
    for g in parse_generic(tabs):
        sig = (ns(g['name']), ns(g['sow']), ns(g['harvest']))
        if not any((ns(x['name']), ns(x['sow']), ns(x['harvest'])) == sig for x in forms):
            forms.append(g)
    temp = parse_temp(tabs, ps)
    notes = [t for t in ps if ('■' in t and ('씨뿌림' in t or '아주심기' in t or '심기' in t)) or '시기 :' in t][:8]
    return {'cntntsNo': num, 'label': LABELS.get(num, ''), 'file': os.path.basename(path),
            'forms': forms, 'temp': temp, 'notes': notes}


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else '/workspace/.tmp/cropplan/all_hwpx'
    out = json.load(open(OUT, encoding='utf-8')) if os.path.exists(OUT) else {}
    added = 0
    for f in sorted(glob.glob(os.path.join(src, '*.hwpx'))):
        num = os.path.basename(f).split('_')[0]
        if num in out:
            continue  # 1차 수집분은 손 검수 형태 그대로 유지
        try:
            r = parse_file(f)
            out[r['cntntsNo']] = r
            added += 1
            print(num, r['label'] or r['file'], 'forms', len(r['forms']))
        except Exception as e:
            print('ERR', f, e)
    json.dump(out, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False)
    print('added', added, 'total', len(out))


if __name__ == '__main__':
    main()
