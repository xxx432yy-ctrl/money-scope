# おこづかいアプリの「ふやすびん（投資の木）」で使う株価データを作る。
# 元データ：GitHub の公開データセット datasets/s-and-p-500（S&P500 の月平均）。終わった月だけを使う。
import csv, datetime, io, json, sys, urllib.request

SRC = 'https://raw.githubusercontent.com/datasets/s-and-p-500/main/data/data.csv'
OUT = 'okozukai/index.json'
FROM = '2015-01'

def main():
    raw = urllib.request.urlopen(SRC, timeout=60).read().decode('utf-8')
    today = datetime.date.today(); cur = f'{today.year}-{today.month:02d}'
    m = {}
    for row in csv.DictReader(io.StringIO(raw)):
        ym = (row.get('Date') or '')[:7]
        try: v = float(row.get('SP500') or '')
        except ValueError: continue
        if FROM <= ym < cur and v > 0: m[ym] = round(v, 2)
    if len(m) < 24: sys.exit('データが足りません')
    data = {'v': 1, 'name': 'S&P500', 'label': 'アメリカの大きな会社の株（S&P500）', 'src': SRC, 'updated': today.isoformat(), 'm': dict(sorted(m.items()))}
    old = None
    try: old = json.load(open(OUT, encoding='utf-8'))
    except Exception: pass
    if old and old.get('m') == data['m']: print('変更なし'); return
    with open(OUT, 'w', encoding='utf-8') as f: json.dump(data, f, ensure_ascii=False, indent=0); f.write('\n')
    print('更新しました：', list(m)[-1])

main()
