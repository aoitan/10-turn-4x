# タスク定義書: M5a-T01 — 形式モデル F6（ハイブリッド霧・観測射影）と Witness W6-01〜W6-06

- **親ベースライン**: `v0.4-m4b-approved` ＋ Step 0 ドキュメント（`f0425a8`）
- **担当**: Claude Code（Opus 5.5 / `--model opus`）
- **主参照資料**:
  - `docs/m5a-hybrid-fog-plan.md`
  - `docs/decisions/decision-log.md`（§10 `M5a-01`〜`M5a-06`）
  - `docs/decisions/open-questions.md`（`D-10`）
  - `formal/f5_tech_ranged.qnt` / `formal/witnesses/f5_witnesses.qnt`（既存パターン参考・**変更禁止**）
  - `scripts/m4b-checks.mjs`, `scripts/run-m4b-quint-suite.mjs`, `scripts/f5-tech-ranged-witness.mjs`, `scripts/tlc-trace-to-itf.mjs`

---

## 0. 絶対に守る制約
1. **既存 16 本（M1〜M4b）の `.qnt` 不変**: `formal/` 既存の 16 ファイルの SHA-256 は 1 バイトも変更しない。`F6` で新規作成するのは `formal/f6_hybrid_fog.qnt` と `formal/witnesses/f6_witnesses.qnt` の 2 本のみ。
2. **TDD 厳守（Red → Green）**: `tests/unit/f6-hybrid-fog-witness.test.ts`（および必要なら構造テスト）の失敗（Red）を先に確認してからモデル・チェッカー・スイートを仕上げること。
3. **Apalache / TLC 直列実行 & OS `TMPDIR` 衛生**: 検証実行は `scripts/formal-checks.mjs` の直列フローを使用し、OS `TMPDIR` の `SANY*` 残存数を増やさないこと。
4. **状態空間の実測に基づくインスタンス分割（必要なら `ADR-M5a-01` 案提示）**:
   - 各目的別 TLC 全探索インスタンスが高速（合計数分以内・キュー 0 完走）で終わるよう、視界・霧・スナップショット・1歩外敵視認・長距離射撃・秘匿・決着全公開・非干渉に焦点を絞った盤面/構成設計にする（既存 `F5` と同じく、`f6_mbt` を `quint run --mbt` / MBT 専用、複数 TLC インスタンスを目的別全探索に分割する方針可）。
5. **非バッククォート原則・日本語コミット**: コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を明記する。

---

## 1. M5a-T01 成果物と仕様要件

### 1-1. `formal/f6_hybrid_fog.qnt` & `formal/witnesses/f6_witnesses.qnt`
- **`F6` の状態モデル**:
  - 盤面: `BOARD_2X6_F5`（12 ヘクス、`mountain` あり、`sea` あり、回転対称）または M5a 用の対称 10/12 ヘクス盤（長距離距離 2・探索済み・再暗転・1 歩外が 3 ターン以内に検証しやすい盤面、`BOARD_2X6_F5` と同一なら TS `F5_BOARD` との比較も容易なので推奨）。
  - 霧関連状態変数（モデル内観測対象）:
    - `explored: PlayerId -> Set[TileId]`
    - `snapshots: PlayerId -> (TileId -> F6TileSnapshot)`（各タイル `{ owner, traffic, hasRoad, harvestedThisTurn, ruinsExplored, economicFacility, scienceFacility, defenseFacility }`。`Unexplored` タイルはデフォルト/不在を明示し、観測では絶対に参照されない）。
  - **規則（`M5a-02`〜`M5a-06`）**:
    1. `visibleTilesOf(g, tiles, units, status, p, fogEnabled)`:
       - `not(fogEnabled) or status == Finished` なら全タイル集合。
       - 進行中かつ `fogEnabled` なら、以下 3 種の和集合:
         - 自軍現在所有マス `t`（`tiles.get(t).owner == Some(p)`）および `neighbors(g, t)`
         - 自軍生存部隊のうち `not(u.hasMovedThisTurn)` の部隊について `{ u.pos } ∪ neighbors(g, u.pos)`
         - 自軍生存部隊のうち `u.hasMovedThisTurn` の部隊について `u.visitedThisTurn`（途中マスおよび到着マス自身のみ。外隣は開かない！）
    2. `unitSightTilesOf(...)`: `visibleTiles ∪ { n ∈ neighbors(g, t) | t ∈ visibleTiles }`（1 歩外敵部隊視認範囲）。
    3. **初期探索（`M5a-04`）**: 開始時に両首都 `capitals.get("A")`, `capitals.get("B")` および初期 `visibleTiles` を `explored` へ登録し初期 `snapshots` を記録する。相手首都（自軍初期 `visibleTiles` 外）は `explored` にのみ入り、相手首都から 1 歩外敵視認は行わない。
    4. **更新タイミング `syncFog`**: 毎操作（移動・戦闘・長距離・建設・徴兵・技術解禁・追加研究）後、および手番終了時（領有確定＋部隊 `hasMovedThisTurn = false` 戻し後＝到着周囲 1 マス開け）に、新たに `visibleTiles(p)` に入ったタイルを `explored[p]` へ追加し、`snapshots[p]` を `tiles` の現在値で上書き更新する。`visibleTiles(p)` 外の探索済みタイルは **以前の `snapshots[p]` を保持（再暗転）**。
    5. **観測射影 `observe(p)` と秘匿・決着公開（`M5a-05`）**:
       - 各マスの `visibility`: `Visible` / `Explored` / `Unexplored`
       - `Visible` マスは最新 `tiles`、 `Explored` マスは保存 `snapshots[p]`、`Unexplored` マスは秘匿値（`HIDDEN_TILE`）。
       - 敵生存部隊は `unitSightTiles(p)` 上にあるものだけ位置・HP を観測可能にする（未探索マス上の 1 歩外敵も存在と HP は見えるが、タイル情報自体は秘匿のまま）。
       - `fogEnabled and status == Playing` のとき、相手勢力の `treasury`, `science`, `connectedTiles`, `exploredRuinsCount`, `vpBreakdown` は秘匿（`Hidden` / `None`）。`status == Finished` で全マス `Visible`・全経済・VP・全部隊全公開。
  - **性質（`P6-01`〜`P6-08` ＋ 時相 `propF6Transitions` ＋ 情報漏洩ゼロ検証）**:
    - `P6-01`: 視界整合（`visible ⊆ explored`、両首都は常に `explored`、決着後は全タイル `visible`）
    - `P6-02`: スナップショット整合（`visible` のスナップショットは真状態に常時一致、`Unexplored` には探索前状態が残らない）
    - `P6-03`: 探索単調性（`explored` が減らない）
    - `P6-04`: 通過非周囲公開（`hasMovedThisTurn == true` のステップ直後、外隣が元視界になければ `Visible` にならないこと＋手番終了で開くこと）
    - `P6-05`: 1 歩外敵視認＆歩行前長距離攻撃整合（`unitSight` 外の敵を観測しない、歩行前距離 2 の敵は必ず `unitSight` 内）
    - `P6-06`: **非干渉／情報漏洩ゼロ（不変・時相または専用検証チェック）**（視界外・`unitSight` 外の敵タイル所有/施設/通行/経済/視界外敵ユニット変更で `observe(p)` が一切変化しないこと、および再暗転マスの敵改変が再視認まで `observe(p)` に漏れないこと）
    - `P6-07` / `P6-08`: コア規則整合＆決着後凍結
  - **負例（壊れたステップ）**:
    - 通過中に周囲 1 マスまで開けてしまう (`stepFogPassRevealsNeighbors`)
    - 再暗転スナップショットが敵の視界外占領・建設を即時漏洩してしまう (`stepFogLeaksSnapshot`)
    - `unitSight`（1 歩外）外の未視認敵を観測に漏らす (`stepFogLeaksHiddenUnit`)
    - 進行中に敵経済・VP を漏らす (`stepFogLeaksEconomy`)
    - 決着しても霧を全公開しない (`stepFogStaysHiddenAfterFinish`)
    - 時相性質単独でも上記の霧リーク・通過公開リークを検出すること（M4b-A01 S02 の教訓を最初から組み込む！）

### 1-2. Witness `W6-01`〜`W6-06`（`formal/witnesses/f6_witnesses.qnt`）
- `W6-01`: 初期状態の両首都探索済み → 1 歩移動で途中マス自身のみ晴れ周囲未公開 → 手番終了で周囲 1 マス開く
- `W6-02`: 探索済みマスから離れて再暗転 → 敵が占領/変化させても旧スナップショット維持 → 自軍再接近で最新へ更新
- `W6-03`: `unitSight`（1 歩外）で未探索タイル上の敵部隊を視認 → 敵離脱で非視認＋歩行前距離 2 長距離対象と視認整合
- `W6-04`: 視界外の敵追加研究・技術・資金変動中に観測上相手経済が秘匿されたまま進む
- `W6-05`: 決着時（`CapitalFall` または `ScienceVictory`）に全マス `Visible`・双方経済/VP が即座に全公開される
- `W6-06`: `fogEnabled = false` の比較インスタンスでは全マス `Visible`・秘匿なしになる境界

### 1-3. スクリプト・変換・単体テスト・レポート・`package.json`
- `scripts/tlc-trace-to-itf.mjs`: `convertF6TlcTraceToItf` を追加。
- `scripts/f6-hybrid-fog-witness.mjs`: 補助変数を読まず 1 次変数のみから `W6-01`〜`W6-06` の正例確認＆偽造負例拒否を行う独立 JS チェッカー。
- `scripts/m5a-checks.mjs` & `scripts/run-m5a-quint-suite.mjs`: TLC 全探索＋負例＋Witness 6 本を直列実行し、`artifacts/m5a-witnesses/` と `tests/mbt/fixtures/m5a-witnesses/` を同期し、`docs/handoffs/reports/m5a-verification.md` を生成する（M1〜M4b 全 16 本の `.qnt` SHA-256 不変チェックおよび OS `TMPDIR` `SANY*` 残存数 +0 検査込み！）。
- `package.json`: `formal:typecheck:f6`, `formal:test:f6`, `formal:simulate:f6`, `quint:verify:m5a` を追加し、`quint:check` に `f6` を組み込む。
- `tests/unit/f6-hybrid-fog-witness.test.ts`（+ `tests/unit/helpers/f6-itf-builder.ts`）: TDD Red → Green で独立チェッカー正例・負例・偽造検査・スイート一覧・換算表整合・フィクスチャ同期をテスト。

---

## 2. 検証要件・成果物
以下すべて終了コード `0` を確認:
1. `npm run typecheck`
2. `npm run formal:typecheck:f6 && npm run formal:test:f6 && npm run formal:simulate:f6`
3. `npm run quint:verify:m5a`（全件 PASS、OS `TMPDIR` `SANY*` 新規残存 0）
4. `npm run quint:check`
5. `npm test`
6. `npm run build`
7. 既存 16 本（M1〜M4b）の `.qnt` の SHA-256 が `docs/handoffs/reports/m4b-verification.md` と完全一致（1 バイトも無変更）、`tests/regressions/itf/` に `.gitkeep` のみ。
8. `docs/handoffs/tasks/M5a-T01-report.md` を作成（TLC 状態数・所要時間・分割理由と制約・`F6_MODEL_CONFIG`・M5a-T02a への引き継ぎ事項）し、日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
