#!/usr/bin/env python3
"""data/crops.json + data/market.json → data/app-data.js (script 하나로 로드, file://·fetch 불필요)"""
import json, os
ROOT = '/workspace/projects/crop-planner-webapp'
crops = json.load(open(os.path.join(ROOT, 'data/crops.json'), encoding='utf-8'))
market = json.load(open(os.path.join(ROOT, 'data/market.json'), encoding='utf-8'))
payload = {'meta': crops['meta'], 'crops': crops['crops'], 'market': market}
out = 'window.APP_DATA = ' + json.dumps(payload, ensure_ascii=False, separators=(',', ':')) + ';\n'
open(os.path.join(ROOT, 'data/app-data.js'), 'w', encoding='utf-8').write(out)
print('app-data.js', len(out), 'bytes; crops', len(crops['crops']), 'market', len(market))
