# Issue #11 見やすさの確認レポート

4島 × 2画面幅の「同じ中盤局面」を、再現可能な手順でカラー／グレースケールに撮り、見比べるための一覧です。
この報告は撮影物の用意までで、見やすさの良し悪しの判定は含みません（判定は本人が画像を見て行う）。

## 撮影条件

| 項目 | 内容 |
| --- | --- |
| 対象コミット | `28ba4b1`（`autonomous/issues-2026-12-27`、撮影時点の作業ツリー。`src/` は未変更） |
| ビルド | `npm run build` 済みの `dist/` をローカル HTTP で配信 |
| ブラウザ | Google Chrome（ヘッドレス、CDP を Node 組み込み `WebSocket` で操作） |
| モード | 2人対戦（ローカル交代）。AI を使わない |
| 島 | `astral_sanctuary` / `ferro_cogs` / `spore_veins` / `classic_mediterranean`（固定 6×6 盤面） |
| シード | 固定盤面を使うためシード指定なし。ゲームロジック・UI に乱数がなく、同じ `dist/` なら同じ局面になる |
| 撮影タイミング | `TURN T4/10`、勢力A の手番頭（A・B が 3 手番ずつ進んだ後） |
| 画面幅 | Desktop `1280×800`（DSF 1）／ Mobile `390×844`（DSF 2、タッチ有効、出力 780×1688） |

### 局面の作り方（固定ポリシー）

`scripts/assets/capture-readability.mjs` の `playTurn` が、両勢力に同じ規則で操作する。

1. 遺跡三択・お題選択のモーダルが出たら先頭の選択肢を選ぶ。
2. 1手番あたり最大 3 回、勢力の部隊を順に選び、次を優先して実行する。
   資金があれば足元に施設を建てる（経済 > 科学 > 防衛）→ 遺跡 → 資源 → 未探索マスへ近づく。
   同点はマス ID の昇順。通った場所は減点して往復を避ける。
3. 「手番終了」を押す。これを目標ターンまで繰り返す。

撮影時の盤面は、4島とも次を同時に含む（`art/readability/capture-summary.json` に実測値）。

| 視界内 | 記憶（探索済み・視界外） | 未探索 | 部隊 | 施設 | 資源 | 遺跡 |
| --- | --- | --- | --- | --- | --- | --- |
| 14 | 1 | 21 | 2（視界内の Aの部隊。Bの部隊は未探索マス上に影として見える） | 2 | 1〜2 | 1 |

## 生成物

出力先は `art/readability/` のみ（`public/` には何も置かない）。

### カラー（8枚）`art/readability/color/`

`<island>-desktop.png`（1280×800）／ `<island>-mobile.png`（780×1688）。島は上記 4 つ。

### グレースケール（8枚）`art/readability/gray/`

カラーと同名。Pillow の `convert("L")`（ITU-R 601 輝度）で変換。

### コンタクトシート（3枚）

| パス | 内容 |
| --- | --- |
| `art/readability/contact-sheet-desktop.png` | 4島（行）× カラー／グレー（列）、Desktop |
| `art/readability/contact-sheet-mobile.png` | 4島（行）× カラー／グレー（列）、Mobile（縦長） |
| `art/readability/contact-sheet-all.png` | 全 16 枚の俯瞰（行=島、列=Desktop カラー／グレー／Mobile カラー／グレー） |

## 本人が見比べるポイント

1. **明度コントラスト**: グレー版で、視界内（探索済みで見えている）・記憶・未探索の 3 段階が明度差で分かれるか。資源・施設・遺跡が地形の明度に埋もれないか。島ごとの背景明度の差（`classic_mediterranean` は明るい背景、他 3 島は暗い背景）で比較の基準が変わる点も見る。
2. **部隊シルエットの分離**: 勢力A／Bの部隊（HP バッジ込み）が、グレー版でも地形・施設から切り分けて見えるか。未探索マス上の敵部隊の影が、霧の中でも拾えるか。
3. **#21 新地形の上での境界線と航路**: 3 島（`astral_sanctuary` / `ferro_cogs` / `spore_veins`）の新しい海・平地の絵の上で、領土の境界線（勢力色の枠）と道・航路の線が読めるか。`classic_mediterranean` は #21 の対象外なので、比較用の基準として見る。
4. **モバイル縮小時の判別性**: 390 幅でのフィット表示で、部隊・施設・資源・遺跡・記憶／未探索の差と、HUD の文字が判別できるか。Desktop で見えたものがモバイルで潰れていないか。

## 再現コマンド

```sh
npm run build
node scripts/assets/capture-readability.mjs            # 撮影 → グレー化 → コンタクトシート
node scripts/assets/capture-readability.mjs --seed-turn 6   # 撮影ターンを変える場合
```

- Pillow が必要。既定は `/usr/bin/python3`。別の Python を使うときは `READABILITY_PYTHON=/path/to/python3` を付ける。
- Chrome の場所を変えるときは `CHROME_BIN=...`。
- 一部の島だけ撮り直すときは `RD_ISLANDS=ferro_cogs`（カンマ区切り）、操作ログは `RD_DEBUG=1`。
- シートだけ作り直すときは `--skip-sheets` で撮影し、`/usr/bin/python3 scripts/assets/build-readability-sheets.py art/readability` を単独実行する。

## 制約・未確認

- 見やすさの判定は未実施（本人の目視待ち）。
- Mobile は実機ではなく Chrome のデバイスエミュレーション（390×844、DSF 2）。実機のフォント描画・色域とは差がありうる。
- 戦闘・長距離攻撃・勝敗画面など、中盤の接触戦は撮影対象に含めていない（固定ポリシーは攻撃しない）。
- 撮影物は `art/` 配下で、ゲームの配布物（`public/`・`dist/`）には含まれない。
