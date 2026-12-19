#!/usr/bin/env python3
"""도매시장 정산 가격 정보에서 작물별 5개년 표본을 수집한다(2026-12-19).

원천: 농림축산식품 공부터포털 「도매시장 정산 가격 정보」(Grid_20240625000000000653_1)
경유: https://auction.jacobtalktoyou.com/api/history?bulk=1 (Cloudflare Pages Function)
      — 날짜×쪽(1000행)마다 32개 시장을 한 번씩만 불러 원하는 품목 코드만 집계해 돌려준다.
      작물×날짜마다 32개 시장을 다시 부르던 방식보다 원천 요청을 크게 줄인다.

표본 날짜: 주키니 수집과 같은 220일(2021~2025년 매월 5·15·25일, 주말·휴일이면 다음 평일,
           2026년 1~11월). 기존 /workspace/.tmp/cropplan/zuc/*.json 파일 이름에서 날짜 목록을 읽는다.

결과: /workspace/.tmp/cropplan/settle/raw/<YYYY-MM-DD>.json
      {"date":..., "stats": {"10/22/01": {kg, amt, boxes, boxamt, unknownKg, rows}, ...}}
      kg=원천 TOTQTY(kg), amt=규격 무게로 환산한 원/kg 가중합, boxes=상자 환산 수,
      boxamt=상자×원/상자 합계, unknownKg=규격 무게를 못 읽은 물량(kg).

사용: python3 tools/collect_settle.py [--max-seconds 260] [--workers 3]
      --max-seconds 안에 못 끝낸 날짜는 다음 실행에서 이어서 받는다(이미 받은 날짜는 건너뛴다).
"""
import argparse, concurrent.futures as cf, glob, json, os, sys, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
ITEMS_FILE = os.path.join(HERE, 'settle_items.json')
BASE = 'https://auction.jacobtalktoyou.com/api/history'
RAW_DIR = '/workspace/.tmp/cropplan/settle/raw'
ZUC_DIR = '/workspace/.tmp/cropplan/zuc'
UA = {'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) crop-planner-settle-collector'}

# history.js의 MAFRA_MARKETS와 같은 32개 공영도매시장 코드
MARKETS = [
    '110001', '110008', '230001', '230003', '310101', '310401', '310901', '311201',
    '250001', '250003', '330101', '330201', '340101', '240001', '240004', '350101',
    '350301', '350402', '360301', '210001', '210009', '220001', '380201', '370101',
    '370401', '371501', '380101', '380303', '380401', '320101', '320201', '320301',
]
CHUNK = 2          # 한 번에 부를 시장 수(무료 Worker CPU 10ms 한도 안에 안정적으로 끝나게 2개씩)
PAGE_ROWS = 1000


def load_items():
    raw = json.load(open(ITEMS_FILE, encoding='utf-8'))
    return {k: v for k, v in raw.items() if not k.startswith('_')}


def all_codes(items):
    seen = []
    for v in items.values():
        for c in v['codes']:
            if c not in seen:
                seen.append(c)
    return seen


def date_list():
    if os.path.isdir(ZUC_DIR):
        fs = sorted(glob.glob(os.path.join(ZUC_DIR, '2*.json')))
        ds = [os.path.basename(f)[:8] for f in fs if os.path.basename(f)[:8].isdigit()]
        if ds:
            uniq = sorted(set(ds))
            return ['%s-%s-%s' % (d[:4], d[4:6], d[6:8]) for d in uniq]
    raise SystemExit('표본 날짜 목록을 찾지 못했습니다: ' + ZUC_DIR)


def get_json(url, tries=3):
    last = None
    for a in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=25) as r:
                return json.load(r)
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1.0 * (a + 1))
    raise RuntimeError('요청 실패: %s (%s)' % (url[:120], last))


def fetch_page(date, page, chunk_markets, codes_param):
    q = urllib.parse.urlencode({
        'bulk': '1', 'date': date, 'page': page, 'codes': codes_param, 'mkt': ','.join(chunk_markets),
    })
    for attempt in range(3):
        try:
            d = get_json(BASE + '?' + q)
            if d.get('error') or d.get('partial'):
                raise RuntimeError('partial/error 응답: %s' % str(d)[:120])
            return d
        except Exception as e:  # noqa: BLE001
            if attempt == 2:
                raise
            time.sleep(2 * (attempt + 1))


def collect_date(date, codes_param):
    totals = {}   # market -> totalCnt
    stats = {}    # code -> sums
    page = 1
    calls = 0
    while True:
        need = [m for m in MARKETS if totals.get(m, 10 ** 9) > (page - 1) * PAGE_ROWS]
        if not need:
            break
        for i in range(0, len(need), CHUNK):
            part = need[i:i + CHUNK]
            d = fetch_page(date, page, part, codes_param)
            calls += 1
            for mi in d.get('markets', []):
                if 'total' in mi:
                    totals[mi['code']] = mi['total']
            for k, v in (d.get('stats') or {}).items():
                s = stats.setdefault(k, {'kg': 0.0, 'amt': 0.0, 'boxes': 0.0, 'boxamt': 0.0, 'unknownKg': 0.0, 'rows': 0})
                for f in s:
                    s[f] += v.get(f, 0)
        page += 1
        if page > 60:
            raise RuntimeError('쪽이 너무 많습니다: ' + date)
    out = {'date': date, 'markets': len(totals), 'totalRows': sum(totals.values()), 'calls': calls, 'stats': stats}
    os.makedirs(RAW_DIR, exist_ok=True)
    tmp = os.path.join(RAW_DIR, date + '.json.tmp')
    dst = os.path.join(RAW_DIR, date + '.json')
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False)
    os.replace(tmp, dst)
    return date, sum(totals.values()), calls


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--max-seconds', type=int, default=260)
    ap.add_argument('--workers', type=int, default=3)
    args = ap.parse_args()

    items = load_items()
    codes = all_codes(items)
    codes_param = ','.join(codes)
    dates = date_list()
    os.makedirs(RAW_DIR, exist_ok=True)
    todo = [d for d in dates if not os.path.exists(os.path.join(RAW_DIR, d + '.json'))]
    print('전체 %d일, 남은 %d일, 코드 %d개' % (len(dates), len(todo), len(codes)), flush=True)

    started = time.time()
    done = 0
    # 먼저 오래된 날짜부터(지난 연도는 엣지 캐시에 7일 담김)
    with cf.ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = {}
        it = iter(todo)
        for _ in range(args.workers):
            try:
                d = next(it)
            except StopIteration:
                break
            futs[ex.submit(collect_date, d, codes_param)] = d
        while futs:
            for fut in cf.as_completed(list(futs)):
                d = futs.pop(fut)
                try:
                    dd, rows, calls = fut.result()
                    done += 1
                    el = time.time() - started
                    print('[%3d/%d] %s rows=%d calls=%d (%.0fs, %.1fs/date)' % (done, len(todo), dd, rows, calls, el, el / done), flush=True)
                except Exception as e:  # noqa: BLE001
                    print('FAIL %s: %s' % (d, e), flush=True)
                if time.time() - started < args.max_seconds - 60:
                    try:
                        nd = next(it)
                        futs[ex.submit(collect_date, nd, codes_param)] = nd
                    except StopIteration:
                        pass
                break
    remaining = [d for d in dates if not os.path.exists(os.path.join(RAW_DIR, d + '.json'))]
    print('이번 실행 완료 %d일, 남은 %d일' % (done, len(remaining)), flush=True)
    if remaining:
        print('남은 날짜 예:', remaining[:5], flush=True)


if __name__ == '__main__':
    main()
