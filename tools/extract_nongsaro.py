#!/usr/bin/env python3
"""농사로(nongsaro.go.kr) 표준영농작업력 hwpx → 원자료 JSON 추출 (v2).

각 hwpx(작목별 농작업일정)에서
  - '작형별 출하시기' 표(작형/씨뿌림/아주심기/수확기/성출하기 등)
  - '재배적 특성' 표(학명·분류·생육온도)
  - 씨뿌림·아주심기 시기 문단
를 뽑아 JSON으로 저장한다.
"""
import zipfile, re, json, sys, glob, os
import xml.etree.ElementTree as ET

P = '{http://www.hancom.co.kr/hwpml/2011/paragraph}'
OUT = '/workspace/projects/crop-planner-webapp/raw/nongsaro-schedules.json'
LABEL = {
 '30651': ('호박', '호박(주키니·애호박)'), '30604': ('냉이', '냉이'), '30628': ('시금치', '시금치'),
 '30610': ('딸기', '딸기(촉성)'), '30609': ('딸기', '딸기(사계성)'), '30618': ('배추', '배추'),
 '30614': ('무', '무'), '30699': ('감자', '감자'), '30639': ('쪽파', '쪽파'), '30620': ('부추', '부추'),
 '30624': ('상추', '상추'), '30596': ('결구상추', '결구상추'), '30627': ('수박', '수박'), '30640': ('참외', '참외'),
 '30636': ('오이', '오이'), '30646': ('토마토', '토마토·방울토마토'), '30601': ('고추', '고추(촉성)'),
 '30599': ('고추', '고추(반촉성)'), '30600': ('고추', '고추(보통)'), '30643': ('청경채', '청경채'),
 '30630': ('쑥갓', '쑥갓'), '30631': ('아욱', '아욱'), '30605': ('당근', '당근'), '30634': ('양배추', '양배추'),
 '30647': ('파', '파'), '30622': ('브로콜리', '브로콜리'), '30613': ('멜론', '멜론'), '30649': ('파프리카', '파프리카'),
 '30770': ('가지', '가지'), '30603': ('근대', '근대'), '30595': ('갓', '갓'), '30633': ('양파', '양파'),
 '30625': ('생강', '생강'), '30616': ('미나리', '미나리'),
}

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

HEAD = {'씨뿌림': 'sow', '파종': 'sow', '모기르기': 'nursery', '아주심기': 'plant', '정식': 'plant',
        '수확기': 'harvest', '수확': 'harvest', '성출하기': 'peak', '보온시기': 'heat', '주재배지역': 'region', '재배지역': 'region'}

def parse_forms(tabs):
    forms = []
    for rows in tabs:
        if not rows:
            continue
        h = [ns(c) for c in rows[0]]
        if not ('작형' in h[0] or '재배형태' in h[0] or (len(rows) > 1 and '작형' in ns(rows[1][0]))):
            continue
        # 감자처럼 '재배형태 | 재배지역 | 재배기간(파종시기/수확시기)' 구조
        if any('재배기간' in x for x in h):
            for r in rows[2:]:
                if len(r) >= 4 and r[0]:
                    forms.append({'name': r[0], 'sow': r[2], 'plant': '', 'harvest': r[3], 'peak': '', 'region': r[1]})
            continue
        if not any('수확' in x for x in h):
            continue
        cols = []
        for c in h:
            key = HEAD.get(c)
            cols.append(key or c)
        prev = ''
        for r in rows[1:]:
            if len(r) == len(cols) - 1 and r and re.match(r'^[0-9]', r[0]) and prev:
                r = [prev + ' (중부)'] + r
            name = r[0]
            if not name or name in ('작 형', '작형'):
                continue
            prev = name
            f = {'name': name, 'sow': '', 'plant': '', 'harvest': '', 'peak': ''}
            for i, key in enumerate(cols):
                if key in ('sow', 'plant', 'harvest', 'peak', 'nursery', 'heat', 'region') and i < len(r):
                    f[key] = r[i]
            if f['sow'] or f['harvest']:
                forms.append(f)
    return forms

def parse_temp(tabs, paras):
    temp = {}
    for rows in tabs:
        flat = ' '.join(' '.join(r) for r in rows)
        if '생육온도' not in flat and '생육적온' not in flat and '발아적온' not in flat:
            continue
        for r in rows:
            cells = [re.sub(r'\s+', ' ', c).strip() for c in r]
            for i, c in enumerate(cells):
                cc = ns(c)
                if cc in ('발아적온', '모기르기적온', '생육적온', '저장적온', '개화적온', '야간적온') and i + 1 < len(cells):
                    v = cells[i + 1].strip()
                    if v and v not in ('생육온도',):
                        temp[cc] = v
                if cc in ('학명', '분류') and i + 1 < len(cells):
                    temp[cc] = cells[i + 1][:80]
    for t in paras:
        for key in ('발아적온', '모 기르기 적온', '생육적온', '저장적온'):
            if key not in temp:
                m = re.search(key + r'\s*([0-9][0-9~\-–℃\. ]*℃?)', t)
                if m:
                    temp[key] = m.group(1).strip()
    return temp

def parse_file(path):
    num, label = os.path.basename(path).split('_')[0], LABEL.get(os.path.basename(path).split('_')[0], ('', ''))[1]
    z = zipfile.ZipFile(path)
    tabs = read_tables(z)
    ps = read_paras(z)
    forms = parse_forms(tabs)
    temp = parse_temp(tabs, ps)
    notes = [t for t in ps if ('■' in t and ('씨뿌림' in t or '아주심기' in t or '심기' in t)) or '시기 :' in t][:8]
    return {'cntntsNo': num, 'label': label, 'file': os.path.basename(path), 'forms': forms, 'temp': temp, 'notes': notes}

def main():
    src = sys.argv[1] if len(sys.argv) > 1 else '/workspace/.tmp/cropplan/src/hwpx'
    out = {}
    for f in sorted(glob.glob(os.path.join(src, '*.hwpx'))):
        if os.path.basename(f).startswith('30651.hwpx'):
            continue  # 중복 다운로드본
        try:
            r = parse_file(f)
            out[r['cntntsNo']] = r
        except Exception as e:
            out[os.path.basename(f)] = {'error': str(e)}
    json.dump(out, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for k, v in out.items():
        print(k, v.get('label'), 'forms', len(v.get('forms', [])), 'temp', v.get('temp'))
        for fm in v.get('forms', []):
            print('   ', fm)

if __name__ == '__main__':
    main()
