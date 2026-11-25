# T00 完了報告：技術検証の残り

- 実施日: 2026-11-25
- 担当: Claude Code (Opus 5.5)
- ブランチ: `task/T00-tech-spike`（`main` は着手前のベースライン1コミットのみ。リモートなし・push なし）
- 結果: **受け入れ条件1〜11はすべて期待どおり**
- 生ログ: `artifacts/acceptance/`（条件別）、`artifacts/suite/`（スイート）、`artifacts/t00/`（Red・破壊テスト）。`artifacts/` はGit管理対象外で、このマシンにだけ残る

## 1. 変更ファイル

| ファイル | 内容 |
|---|---|
| `.gitignore` | `dist/`、`coverage/`、`.vite/`、`*.tsbuildinfo`、`.DS_Store` を追加（既存の登録は維持） |
| `package.json`、`package-lock.json` | `typescript` 7.0.2、`@types/node` 26.6.7、`vite` 8.3.8 を固定版で追加。`typecheck`、`quint:check`、`formal:*:poc` を追加し、`pretest` に `formal:simulate:poc` を組み込み |
| `tsconfig.json`、`vitest.config.ts` | strict。`scripts/*.mjs` も `checkJs` の対象 |
| `formal/poc_minimal.qnt` | 3ノード・2勢力各1部隊・中央の同着 |
| `tests/mbt/itf-parser.ts`、`tests/mbt/itf-smoke.test.ts` | ITFパーサーとテスト |
| `scripts/run-quint-suite.mjs`、`scripts/quint-output.mjs` | 直列実行と集計、出力解析 |
| `tests/unit/quint-output.test.ts` | 出力解析のテスト |
| `docs/decisions/decision-log.md`、`docs/decisions/open-questions.md` | 計画書§2の転記 |
| `docs/handoffs/reports/latest-verification.md` | スイートの自動出力 |
| `README.md` | 追加した依存とコマンドの行（指示書の作業内容には明記なし） |

`tests/toolchain-smoke.test.ts`、`formal/toolchain-smoke.qnt`、`formal/tlc.json`、`scripts/quint`、計画書は変更していない。

### 仕様スナップショットの確認

- `docs/spec/game-design-v0.2.md` は無変更。SHA-256は着手時も完了時も `2e04c3a0cc6f5ff6a2f92c95d44ffffdcb8583c1df8b85262f986b6e547d4d37`
- 正本URL・取得日時・読取専用の明記、§1〜§7の全見出しがそろっていることを確認
- **未確認**: Google Docs正本との全文一致。指示どおり正本へはアクセスしていないため、転記の正確さは事前配置側の責任範囲のまま

### 判断ログの転記

- 計画書§2の表の行をスクリプトで抜き出し、全行がどちらかの台帳にあることを確認（転記漏れ0行）
- C-01〜C-04は§2.0の承認一覧と§10に個別の記載がないため、決定済みにも暫定採用にも入れず「計画書の解決方針で扱う」として分けた

## 2. 受け入れ条件

| # | 条件 | 終了コード | 結果 |
|---|---|---|---|
| 1 | `npm run check:toolchain` | 0 | 成功 |
| 2 | `npx tsc --noEmit` | 0 | 成功。型エラーを含む一時ファイルでは TS2322・TS7006 を検出 |
| 3 | typecheck | 0 | 成功 |
| 4 | test | 0 | 8件成功・0件失敗 |
| 5 | run `--mbt` | 0 | ITF 6状態。全状態に `mbt::actionTaken` |
| 6 | Apalache `invNoStacking` | 0 | 違反なし（max-steps=5） |
| 7 | TLC `invNoStacking` | 0 | generated 57 / distinct 23 / 残り0 / 深さ3 |
| 8 | `witnessNoConflictYet` | 1 / 1 | 両バックエンドで違反。Apalacheが `artifacts/poc-witness.itf.json` を出力 |
| 9 | 時相性質 | 0 / 1 | 正しい版は成功、壊した版は違反 |
| 10 | `rm -f artifacts/poc.itf.json` 後の `npm test` | 0 | 3ファイル・63件成功 |
| 11 | `node scripts/run-quint-suite.mjs` | 0 | 13/13、レポート出力 |

条件10は、`artifacts/` のない新規クローン（`.tools` と `node_modules` はシンボリックリンク）でも63件成功した。追加で `npm run quint:check` も終了コード0。

### ログ抜粋

条件4
```text
  8 passing (65ms)
```

条件6
```text
The outcome is: NoError
[ok] No violation found (3914ms).
```

条件7
```text
Model checking completed. No error has been found.
57 states generated, 23 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 3.
[ok] No violation found (287ms).
```

条件8（上がApalache、下がTLC）
```text
State 1: state invariant 0 violated.
[violation] Found an issue (3600ms).
  ❌ witnessNoConflictYet
```
```text
Error: Invariant q_inv is violated.
8 states generated, 8 distinct states found, 6 states left on queue.
[violation] Found an issue (273ms).
```
Apalacheの反例は2状態。HP4同士が同時に前進し、双方HP2・元マス・`PushedBack`・`conflictNodes={1}` になる。TLCの状態数は反例発見時点の途中の値。

条件9（上が正しい版、下が壊した版）
```text
Model checking completed. No error has been found.
57 states generated, 23 distinct states found, 0 states left on queue.
[ok] No violation found (294ms).
```
```text
Error: Temporal property q_temporalProps was violated.
State 2: ... lastOutcome = [PushedBack |-> ...]
State 3: ... lastOutcome = [NoMove |-> ...]
Back to state 2
84 states generated, 32 distinct states found, 0 states left on queue.
[violation] Found an issue (292ms).
```
- 壊した版（`stepBroken`）の違いは、同着ダメージを0にした1点だけ。反例は停留ではなく、押し戻しと待機の本物のループ
- 公平性を外した `eventuallySettledWithoutFairness` は停留で違反（終了コード1）。公平性の前提が必要なことの確認

実行コマンド（条件9）
```sh
./scripts/quint verify formal/poc_minimal.qnt --backend=tlc --tlc-config=formal/tlc.json --no-invariant --temporal=eventuallySettled
./scripts/quint verify formal/poc_minimal.qnt --backend=tlc --tlc-config=formal/tlc.json --no-invariant --step=stepBroken --temporal=eventuallySettledBroken
```

条件10
```text
 Test Files  3 passed (3)
      Tests  63 passed (63)
```

## 3. 実測値

Node v24.19.0 / Quint 0.34.0 / Java 21.0.13.1 / Apalache 0.62.4 (build 7954daf)。条件11の実行から。全体はJVM起動を含む。

| 検査 | 全体(ms) | ツール(ms) | 状態数など |
|---|---|---|---|
| Apalache `invNoStacking` | 4774 | 3936 | 検査した最大ステップ5 |
| TLC `invNoStacking` | 3661 | 272 | 57 / 23 |
| Apalache `witnessNoConflictYet` | 4496 | 3620 | 反例2状態 |
| TLC `witnessNoConflictYet` | 3639 | 286 | 8 / 8（途中） |
| TLC `eventuallySettled` | 3692 | 318 | 57 / 23 |
| TLC `eventuallySettledBroken` | 3673 | 300 | 84 / 32 |

ターンのないモデルのため、`T×(S+2)` の換算は該当なし（1ステップ=1行動枠の解決）。

## 4. 検査が空洞でないことの確認

| 壊した点 | 結果 |
|---|---|
| 同着で生き残った全員を中央へ入れる | `invNoStacking` がApalache・TLCの両方で違反。runテストも失敗し、スイートは9/13・終了コード1。確認後に復元 |
| 同着ダメージを0にする | `eventuallySettledBroken` が違反 |
| port 8822 を別プロセスで塞ぐ | スイートは検査せず終了コード2 |
| 存在しない不変条件名 | quintは終了コード1だが反例なし。スイートの判定では「違反」ではなく「エラー」（単体テストでも確認） |

## 5. 追加テスト

TDDの順序：runテスト、ITFパーサー、出力解析は、失敗テストのコミット（Red）を実装（Green）より先に置いた。
パーサーと出力解析のRedは、モジュール未作成による読み込み失敗。
**Redを先に置いていないもの**：時相性質（壊した版での違反で代替）、`run-quint-suite.mjs` の実行部分（破壊テストで確認。単体テストなし）、設定ファイル。

- Quint run（8件）: `pushedBackTest`、`mutualKillTest`、`soleSurvivorTest`、`soleSurvivorMirroredTest`、`uncontestedEntryTest`、`holdKeepsUnitsTest`、`finishedIsFrozenTest`、`finishedRejectsSlotTest`
- Quint 性質: `invNoStacking`、`witnessNoConflictYet`、`eventuallySettled`、比較用の `eventuallySettledBroken`、`eventuallySettledWithoutFairness`
- `tests/mbt/itf-smoke.test.ts`（45件）: 基本の値、負数・空集合・入れ子のmap・大きな整数、不正な入力、型付きの取り出し、`mbt::actionTaken`・`mbt::nondetPicks`、生成トレース、fast-check 1本（300回の往復）
- `tests/unit/quint-output.test.ts`（16件）: バージョン・計測値の抽出、成否判定、レポート整形

## 6. モデルについての判断

- 初期HPは {2, 4} の非決定。HP4同士だけでは「1体だけ生存」に到達しないため。HP2は1回競合した後の部隊に相当し、正本の初期値を変えるものではない。攻撃力は2（#8）
- 中央への進入か双方消滅で決着とし、以後は停止。近接・すれ違い・2マス移動などは入れていない

## 7. T01への申し送り

1. **TLCのバージョン表示は実行時刻（UTC）**で、ビルド版の特定に使えない。実質の固定はApalache 0.62.4のJARによる。
2. **`--mbt` のITFは `vars` に `mbt::*` を2回書く**。パーサーで重複を除いている。
3. **引数なしvariantの表現が違う**：Rust評価器は `{"#tup":[]}`、Apalacheは `{"tag":"UNIT"}`。パーサーで同じ値にそろえている。
4. **`tag` と `value` だけの record はvariantと区別できない**。モデルで使わないこと。
5. quintの終了コード1は、反例と引数・型エラーの両方で出る。Witnessの判定には出力の証拠も必要（`classifyResult` を再利用できる）。
6. quintはTLCに `-deadlock` を渡すため、**デッドロックは検査されない**。決着後の停止は、明示的な遷移（`stayFinished`）と到達可能性で確認する。
7. TLCの実測は小モデルで約3.7秒、ほぼ起動時間。F1の状態数の見積もりには使えない。
8. パーサーは集合の順序をそろえない。T03の状態比較では正規化が必要。
9. `CHECKS` に行を足せばF1もスイートで検査できる。制約の文言とモデル設定の抽出項目も一緒に更新すること。

## 8. 確認してほしいこと

- **C-01〜C-04の扱い**：計画書の解決方針で進めてよいか（§1の転記を参照）。
- **`@types/node` 26.6.7**：指示のコマンドどおりの版。導入前も間接依存で26.6.6だった。実行環境のNode 24より新しいため、Node 24にないAPIも型検査を通る。24系に固定するかは未決定。
- npmが `fsevents` と `protobufjs` のインストールスクリプトをブロックしたという警告を出した。承認はしておらず、上の検査はこの状態で通っている。

## 9. 作業の学び

- 作ったもの：同着の最小モデル、ITFパーサー、検証の集計スイート。
- ペイン：反例の発見も引数の間違いも終了コード1で、成否を取り違えやすい。実際に、zshで変数にまとめたコマンドが分割されず終了コード127になる場面もあった。
- 試した改善：終了コードと出力の証拠がそろったときだけ成功・違反と判定し、破壊テストで確かめた。
- 結果：壊したモデル・存在しない不変条件名を取り違えなかった。F1でも役立つかはT01で確認する。
