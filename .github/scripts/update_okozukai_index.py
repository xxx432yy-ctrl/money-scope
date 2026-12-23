# おこづかいアプリの「ふやすびん」で使う株価データ（okozukai/index.json）を作る。
# 元データ：米セントルイス連銀の FRED にある日経平均株価（NIKKEI225、日ごとの終値。出典：日本経済新聞社）。
# 日ごとの終値を月ごとに平均し、終わった月だけを使う。
import csv, datetime, io, json, sys, time, urllib.request

SRC = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=NIKKEI225'
OUT = 'okozukai/index.json'
FROM = '2015-01'

def fetch():
    # FRED はときどき接続を切るので、少し待って何回かやり直す
    for i in range(5):
        try: return urllib.request.urlopen(SRC, timeout=60).read().decode('utf-8')
        except Exception as e:
            if i == 4: raise
            print('やり直します：', e); time.sleep(10 * (i + 1))

def main():
    raw = fetch()
    today = datetime.date.today(); cur = f'{today.year}-{today.month:02d}'
    days = {}
    rows = csv.reader(io.StringIO(raw)); next(rows, None)
    for row in rows:
        if len(row) < 2: continue
        ym = row[0][:7]
        try: v = float(row[1])
        except ValueError: continue  # 休みの日は「.」
        if FROM <= ym < cur and v > 0: days.setdefault(ym, []).append(v)
    m = {ym: round(sum(vs) / len(vs), 2) for ym, vs in days.items() if len(vs) >= 5}
    if len(m) < 24: sys.exit('データが足りません')
    data = {'v': 1, 'name': 'NIKKEI225', 'label': '日経平均株価', 'kid': 'にほんの かいしゃの かぶ（にっけいへいきん）',
            'src': SRC, 'credit': '日経平均株価（出典：日本経済新聞社、FRED 経由）', 'updated': today.isoformat(), 'm': dict(sorted(m.items()))}
    old = None
    try: old = json.load(open(OUT, encoding='utf-8'))
    except Exception: pass
    if old and old.get('m') == data['m'] and old.get('name') == data['name']: print('変更なし'); return
    with open(OUT, 'w', encoding='utf-8') as f: json.dump(data, f, ensure_ascii=False, indent=0); f.write('\n')
    print('更新しました：', list(m)[-1])

main()
