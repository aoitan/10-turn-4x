// Issue #10: systemone アダプタ（scripts/balance-research/lib/systemone-adapter.ts）とベンチ用ランナーの検証。
// 外部 API は使わず、差し替え fetch（モック）だけで確かめる。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { buildAiDecisionContext } from "../../src/core/ai-runner.ts"
import { createInitialStateFromIsland } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import { enumerateObservationLegalCommands } from "../../src/core/ismcts/ismcts.ts"
import type { ObjectiveCard, TileId, TurnUnit } from "../../src/core/types.ts"
import {
  GLOBAL_ACTOR,
  SystemOneConfigError,
  askWithPermutations,
  buildSystemOneRequest,
  commandKey,
  createSystemOneStats,
  decideViaSystemOne,
  extractProbabilities,
  permutationOrders,
  readSystemOneEnv,
  summarizeStats,
} from "../../scripts/balance-research/lib/systemone-adapter.ts"
import type { FetchLike, SystemOneEnv, SystemOneRequest } from "../../scripts/balance-research/lib/systemone-adapter.ts"
import { playSystemOneMatch, targetsEnemyCapital } from "../../scripts/balance-research/lib/systemone-match.ts"
import { formatMarkdown, mockFetch } from "../../scripts/balance-research/systemone-bench.ts"

const ENV: SystemOneEnv = { url: "http://systemone.test", model: "test-model" }

function initial(seed = 20480000): EngineState {
  return createInitialStateFromIsland(getCoreIslandManifest("astral_sanctuary"), { civA: "astral_none", civB: "astral_none", rngSeed: seed })
}

interface Recorded {
  readonly url: string
  readonly body: SystemOneRequest
}

/** criteria を受けて probabilities を返すモック。calls に URL と本文を記録する。 */
function makeFetch(respond: (keys: readonly string[], call: number) => unknown, calls: Recorded[] = []): FetchLike {
  return async (url, init) => {
    const body = JSON.parse(init.body) as SystemOneRequest
    calls.push({ url, body })
    const keys = Object.keys(body.questions.action.criteria)
    const payload = respond(keys, calls.length - 1)
    if (payload === "HTTP500") return { ok: false, status: 500, json: async () => ({}) }
    return { ok: true, status: 200, json: async () => payload }
  }
}

const answer = (probabilities: Record<string, number>, choice?: string): unknown => ({
  model: "test-model",
  answers: { action: { type: "choice", ...(choice !== undefined ? { choice } : {}), probabilities, confidence: 0.5 } },
})

/** 内容で選ぶモック: preferred に含まれるキーを常に最大にする（並び順に依存しない）。 */
const contentPreferring = (preferred: (keys: readonly string[]) => string): ((keys: readonly string[]) => unknown) => (keys) => {
  const p = preferred(keys)
  const probs: Record<string, number> = {}
  for (const k of keys) probs[k] = k === p ? 0.9 : 0.1 / Math.max(1, keys.length - 1)
  return answer(probs, p)
}

/** 位置で選ぶモック: 提示順の先頭ほど高い確率（先頭偏り）。 */
const positional = (keys: readonly string[]): unknown => {
  const probs: Record<string, number> = {}
  keys.forEach((k, i) => (probs[k] = keys.length - i))
  return answer(probs, keys[0])
}

// ---- 霧非漏洩 ----

const SECRET_CARD = (title: string): ObjectiveCard => ({
  id: `secret_${title}`,
  title,
  summary: `${title}_summary`,
  timing: "once",
  condition: { kind: "defeatEnemies", count: 9 },
  targetTile: null,
  vpBonus: 7,
})

/** A 視点で隠れた情報だけを書き換えた状態（相手資金・科学・遺跡数・お題・捨てお題・報酬履歴・紋章・戦支度・隠し部隊・未探索マスの地形）。 */
function withSecrets(base: EngineState): EngineState {
  const units: Record<string, TurnUnit> = { ...base.units }
  for (const id of ["B0", "B1", "B5"]) {
    const u = units[id]
    if (u !== undefined) units[id] = { ...u, warPrepBonus: 77 }
  }
  // 見えない敵部隊（A の部隊視界 unitSightTiles の外: マス 28）。
  units.B9 = { ...(units.B0 as TurnUnit), id: "B9", pos: 28, hp: 3 }
  const tiles = { ...base.tiles }
  // 未探索マスの地形・特徴（A からは 4・22・28 は未探索）。
  tiles[4] = { ...(tiles[4] as (typeof tiles)[number]), terrain: tiles[4]?.terrain === "Mountain" ? "Land" : "Mountain" }
  tiles[22] = { ...(tiles[22] as (typeof tiles)[number]), terrain: "Land", feature: "Ruins" }
  return {
    ...base,
    units,
    tiles,
    treasury: { ...base.treasury, B: 987654 },
    science: { ...base.science, B: 876543 },
    exploredRuinsCount: { ...base.exploredRuinsCount, B: 4321 },
    objectives: {
      A: { drawn: true, chosen: null, discarded: SECRET_CARD("SECRET_OWN_DISCARD"), completed: false, completedTurn: null, vpBonusAwarded: 0 },
      B: { drawn: true, chosen: SECRET_CARD("SECRET_OPP_CHOSEN"), discarded: SECRET_CARD("SECRET_OPP_DISCARD"), completed: false, completedTurn: null, vpBonusAwarded: 0 },
    },
    chosenRuinsRewards: { A: [{ rewardId: "SECRET_OWN_REWARD", warPrepGranted: false }], B: [{ rewardId: "SECRET_OPP_REWARD", warPrepGranted: true }] },
    factionEmblems: {
      A: base.factionEmblems?.A ?? [],
      B: [{ emblemId: "SECRET_EMBLEM", labelKey: "SECRET_EMBLEM_LABEL", effect: (base.factionEmblems?.A?.[0]?.effect ?? { kind: "Modifier" }) as never }],
    },
  }
}

/** 公開状態として、A から見える位置（マス 8）に敵部隊 B5 を置いた盤面。 */
function withVisibleEnemy(base: EngineState): EngineState {
  const b0 = base.units.B0 as TurnUnit
  return { ...base, units: { ...base.units, B5: { ...b0, id: "B5", pos: 8, hp: 5 } } }
}

function allPayloads(state: EngineState): string[] {
  const ctx = buildAiDecisionContext(state, "A")
  const out: string[] = []
  for (const g of ["a", "b"] as const) {
    for (const maxChoices of [24, 3]) {
      const base = buildSystemOneRequest(ctx, g, { model: "m", maxChoices })
      for (const order of permutationOrders(base.choices.length, 3)) {
        out.push(JSON.stringify(buildSystemOneRequest(ctx, g, { model: "m", maxChoices, order }).request))
      }
      if (base.stage === "actor") {
        for (const c of base.choices) out.push(JSON.stringify(buildSystemOneRequest(ctx, g, { model: "m", maxChoices, actor: c.group }).request))
      }
    }
  }
  return out
}

describe("Issue #10 systemone アダプタ: 霧非漏洩", () => {
  it("隠れた情報を書き換えても、送る JSON（state・instructions・criteria）は1文字も変わらない", () => {
    const pub = withVisibleEnemy(initial())
    const secret = withSecrets(pub)
    // 前提: 書き換えた項目は A の観測では本当に隠れている。
    const ctx = buildAiDecisionContext(secret, "A")
    expect(ctx.observation.tiles[4]?.visibility).toBe("Unexplored")
    expect(ctx.observation.tiles[22]?.visibility).toBe("Unexplored")
    expect(ctx.observation.units.B9).toBeUndefined()
    expect(ctx.observation.units.B5).toBeDefined()
    expect(allPayloads(secret)).toEqual(allPayloads(pub))
  })

  it("相手資金・科学・遺跡数・お題・捨てお題・報酬履歴・紋章・戦支度・隠し部隊を JSON に含めない", () => {
    const payloads = allPayloads(withSecrets(withVisibleEnemy(initial()))).join("\n")
    for (const needle of ["987654", "876543", "4321", "SECRET", '"B9"', "warPrep", "discarded", "rewardId", "Emblem", "emblem"]) {
      expect(payloads).not.toContain(needle)
    }
    // 見える敵部隊は位置と HP だけ。
    const req = buildSystemOneRequest(buildAiDecisionContext(withVisibleEnemy(initial()), "A"), "a", { model: "m" }).request
    expect(req.state.visibleEnemyUnits).toEqual([{ id: "B5", tile: 8, hp: 5 }])
    // state のキーは許可リストどおり。
    expect(Object.keys(req.state).sort()).toEqual(
      ["board", "enemyCapital", "enemy_public", "maxTurns", "me", "me_status", "myCapital", "myUnits", "phase", "turn", "visibleEnemyUnits"].sort(),
    )
    expect(Object.keys(req.state.enemy_public as object).sort()).toEqual(["defeatedEnemies", "techs"])
  })

  it("盤面要約は未探索マスを数だけにし、未探索マスへの手の説明に地形を書かない", () => {
    const ctx = buildAiDecisionContext(initial(), "A")
    const req = buildSystemOneRequest(ctx, "a", { model: "m" }).request
    const board = req.state.board as { knownTiles: { id: TileId }[]; unexploredTileCount: number }
    const unexplored = ctx.topology.tileIds.filter((t) => ctx.observation.tiles[t]?.visibility === "Unexplored")
    expect(board.unexploredTileCount).toBe(unexplored.length)
    for (const t of board.knownTiles) expect(unexplored).not.toContain(t.id)
    for (const [key, text] of Object.entries(req.questions.action.criteria)) {
      const m = /_to_(\d+)$/.exec(key)
      if (m !== null && unexplored.includes(Number(m[1]))) {
        expect(text).toContain("未探索")
        expect(text).not.toMatch(/海|山|陸\//)
      }
    }
  })

  it("アダプタは EngineState・エンジン本体を import しない", () => {
    const src = readFileSync(new URL("../../scripts/balance-research/lib/systemone-adapter.ts", import.meta.url), "utf8")
    expect(src).not.toMatch(/from "[^"]*core\/engine\.ts"/)
    expect(src).not.toMatch(/import[^\n]*EngineState/)
    expect(src).toMatch(/sanitizeAiDecisionContext\(/)
    expect(src).not.toMatch(/https?:\/\/[a-z0-9]/i)
  })
})

// ---- 粒度 a / b ----

describe("Issue #10 systemone アダプタ: 合法手だけから選ぶ", () => {
  it("粒度 a: criteria は観測上の合法手そのもので、モデルが渡していないキーを最大にしても合法手から選ぶ", async () => {
    const ctx = buildAiDecisionContext(initial(), "A")
    const legalKeys = enumerateObservationLegalCommands(ctx).map(commandKey)
    const built = buildSystemOneRequest(ctx, "a", { model: "m" })
    expect(built.stage).toBe("action")
    expect(Object.keys(built.request.questions.action.criteria)).toEqual(legalKeys)
    const want = legalKeys[legalKeys.length - 2] as string
    const stats = createSystemOneStats()
    const d = await decideViaSystemOne(ctx, "a", {
      env: ENV,
      stats,
      fetchImpl: makeFetch(() => answer({ move_A0_to_99: 0.99, hack: 5, [want]: 0.01 }, "move_A0_to_99")),
    })
    expect(d.kind).toBe("command")
    expect(d.key).toBe(want)
    expect(legalKeys).toContain(d.key)
    expect(d.fallback).toBe(false)
  })

  it("粒度 a: 応答が壊れていたら数えて、合法手へフォールバックする", async () => {
    const ctx = buildAiDecisionContext(initial(), "A")
    const legalKeys = enumerateObservationLegalCommands(ctx).map(commandKey)
    for (const bad of ["HTTP500", { nope: 1 }, answer({ unknown_key: 1 }, "unknown_key"), answer({ [legalKeys[0] as string]: Number.NaN })]) {
      const stats = createSystemOneStats()
      const d = await decideViaSystemOne(ctx, "a", { env: ENV, stats, fetchImpl: makeFetch(() => bad) })
      expect(legalKeys).toContain(d.key)
      expect(d.fallback).toBe(true)
      expect(stats.invalidResponses).toBe(2)
      expect(stats.fallbacks).toBe(1)
    }
  })

  it("粒度 a の 2 段フォールバック: 上限超過なら主体 → 主体の手の順に聞き、選んだ主体の合法手を返す", async () => {
    const ctx = buildAiDecisionContext(initial(), "A")
    const legal = enumerateObservationLegalCommands(ctx)
    const maxChoices = 3
    expect(legal.length).toBeGreaterThan(maxChoices)
    const first = buildSystemOneRequest(ctx, "a", { model: "m", maxChoices })
    expect(first.stage).toBe("actor")
    expect(first.choices.map((c) => c.group)).toContain(GLOBAL_ACTOR)
    const calls: Recorded[] = []
    const stats = createSystemOneStats()
    const d = await decideViaSystemOne(ctx, "a", {
      env: ENV,
      stats,
      maxChoices,
      fetchImpl: makeFetch(contentPreferring((keys) => keys.find((k) => k === "actor_A0") ?? keys.find((k) => k.includes("A0")) ?? (keys[0] as string)), calls),
    })
    expect(d.kind).toBe("command")
    if (d.kind !== "command") return
    expect(legal.map(commandKey)).toContain(d.key)
    expect("unitId" in d.command && d.command.unitId).toBe("A0")
    expect(stats.twoStageDecisions).toBe(1)
    expect(stats.questions).toBe(2)
    expect(calls).toHaveLength(4) // 2 段 × 2 順
    expect(Object.keys(calls[2]?.body.questions.action.criteria ?? {}).every((k) => k.includes("A0"))).toBe(true)
    for (const c of calls) expect(Object.keys(c.body.questions.action.criteria).length).toBeLessThanOrEqual(maxChoices)
  })

  it("粒度 b: 候補は heuristic プロファイルの方針＋手番終了で、選んだ方針を返す（壊れた応答は balanced へ）", async () => {
    const ctx = buildAiDecisionContext(initial(), "A")
    const built = buildSystemOneRequest(ctx, "b", { model: "m" })
    expect(built.stage).toBe("plan")
    const keys = Object.keys(built.request.questions.action.criteria)
    expect(keys).toContain("plan_aggressive")
    expect(keys).toContain("plan_end_turn")
    const d = await decideViaSystemOne(ctx, "b", { env: ENV, fetchImpl: makeFetch(contentPreferring(() => "plan_aggressive")) })
    expect(d).toMatchObject({ kind: "plan", key: "plan_aggressive", plan: { kind: "profile", profile: "aggressive" }, fallback: false })
    const fb = await decideViaSystemOne(ctx, "b", { env: ENV, fetchImpl: makeFetch(() => answer({ plan_cheat: 1 })) })
    expect(fb).toMatchObject({ kind: "plan", key: "plan_balanced", fallback: true })
    expect(keys).toContain(fb.key)
  })

  it("ランダムな応答で多数の局面を回しても、返す手は常に観測上の合法手", async () => {
    let rng = 12345
    const rand = (): number => ((rng = (Math.imul(rng, 1103515245) + 12345) >>> 0) / 2 ** 32)
    const fetchImpl = makeFetch((keys) => {
      const probs: Record<string, number> = { bogus: rand() * 3 }
      for (const k of keys) if (rand() < 0.7) probs[k] = rand()
      return answer(probs)
    })
    const seen: string[] = []
    const check: FetchLike = async (url, init) => fetchImpl(url, init)
    // 対局を進めながら、systemone 席の各局面の判断を合法手集合と照合する。
    const rec = await playSystemOneMatch({
      islandId: "astral_sanctuary",
      civ: "astral_none",
      seed: 20480003,
      modelSeat: "A",
      granularity: "a",
      decide: {
        env: ENV,
        maxChoices: 6,
        fetchImpl: async (url, init) => {
          const body = JSON.parse(init.body) as SystemOneRequest
          seen.push(...Object.keys(body.questions.action.criteria))
          return check(url, init)
        },
      },
    })
    expect(rec.engineRejections).toBe(0)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen).not.toContain("bogus")
  })
})

// ---- 並び替え ----

describe("Issue #10 systemone アダプタ: 並び替えの平均化と一致率", () => {
  it("permutationOrders は元順・逆順・回転の置換を重複なしで返す", () => {
    expect(permutationOrders(3, 1)).toEqual([[0, 1, 2]])
    expect(permutationOrders(3, 2)).toEqual([[0, 1, 2], [2, 1, 0]])
    expect(permutationOrders(3, 4)).toEqual([[0, 1, 2], [2, 1, 0], [1, 2, 0], [2, 0, 1]])
    expect(permutationOrders(1, 3)).toEqual([[0]])
  })

  it("2 順目は criteria を逆順で送り、確率を平均する。先頭偏りのモデルは不一致として数える", async () => {
    const ctx = buildAiDecisionContext(initial(), "A")
    const calls: Recorded[] = []
    const stats = createSystemOneStats()
    const { question, result } = await askWithPermutations(ctx, "a", { env: ENV, stats, fetchImpl: makeFetch(positional, calls) })
    const keys = question.choices.map((c) => c.key)
    expect(Object.keys(calls[0]?.body.questions.action.criteria ?? {})).toEqual(keys)
    expect(Object.keys(calls[1]?.body.questions.action.criteria ?? {})).toEqual([...keys].reverse())
    expect(calls.every((c) => c.url === "http://systemone.test/v1/systemone")).toBe(true)
    expect(result.perOrderArgmax).toEqual([keys[0], keys[keys.length - 1]])
    expect(result.agreement).toBe(false)
    // 位置ごとの重みは n..1、平均すると全キーが (n+1)/2 / Σ で等しい → 同点は元順の先頭。
    const total = Object.values(result.averaged).reduce((a, b) => a + b, 0)
    expect(total).toBeCloseTo(1, 10)
    for (const k of keys) expect(result.averaged[k]).toBeCloseTo(1 / keys.length, 10)
    expect(result.key).toBe(keys[0])
    expect(stats.permutedQuestions).toBe(1)
    expect(stats.permutationAgreements).toBe(0)
  })

  it("内容で選ぶモデルは全順で一致し、一致率 100%。平均確率の値も正しい", async () => {
    const ctx = buildAiDecisionContext(initial(), "A")
    const stats = createSystemOneStats()
    const fetchImpl = makeFetch((keys, call) => {
      // 1 順目 {k0: .8, end: .2}、2 順目 {k0: .4, end: .6} → 平均 k0 .6・end .4。
      const k0 = [...keys].filter((k) => k !== "end_turn").sort()[0] as string
      return call === 0 ? answer({ [k0]: 0.8, end_turn: 0.2 }) : answer({ [k0]: 0.4, end_turn: 0.6 })
    })
    const { result } = await askWithPermutations(ctx, "a", { env: ENV, stats, fetchImpl })
    const nonEnd = Object.keys(result.averaged).filter((k) => (result.averaged[k] ?? 0) > 0 && k !== "end_turn")
    expect(nonEnd).toHaveLength(1)
    expect(result.averaged[nonEnd[0] as string]).toBeCloseTo(0.6, 10)
    expect(result.averaged.end_turn).toBeCloseTo(0.4, 10)
    expect(result.key).toBe(nonEnd[0])
    expect(result.agreement).toBe(false) // 2 順目は end_turn が最大

    const stats2 = createSystemOneStats()
    for (let i = 0; i < 3; i++) {
      await decideViaSystemOne(ctx, "a", { env: ENV, stats: stats2, permutations: 3, fetchImpl: makeFetch(contentPreferring(() => "end_turn")) })
    }
    expect(stats2.httpCalls).toBe(9)
    expect(summarizeStats(stats2).agreementRate).toBe(1)
    expect(stats2.decisionMs).toHaveLength(3)
  })

  it("extractProbabilities は渡したキーだけに正規化し、probabilities がなければ合法な choice を使う", () => {
    expect(extractProbabilities(answer({ a: 2, b: 2, x: 100 }), ["a", "b"])).toEqual({ a: 0.5, b: 0.5 })
    expect(extractProbabilities({ answers: { action: { choice: "b" } } }, ["a", "b"])).toEqual({ b: 1 })
    expect(extractProbabilities({ answers: { action: { choice: "x" } } }, ["a", "b"])).toBeNull()
    expect(extractProbabilities(null, ["a"])).toBeNull()
    expect(extractProbabilities(answer({ a: -1 }), ["a"])).toBeNull()
  })
})

// ---- 環境変数 ----

describe("Issue #10 systemone アダプタ: 環境変数", () => {
  it("未設定なら変数名を挙げた SystemOneConfigError を投げる", () => {
    expect(() => readSystemOneEnv({})).toThrow(SystemOneConfigError)
    expect(() => readSystemOneEnv({})).toThrow(/SYSTEMONE_URL・SYSTEMONE_MODEL/)
    expect(() => readSystemOneEnv({ SYSTEMONE_URL: "http://x.test" })).toThrow(/SYSTEMONE_MODEL/)
    expect(() => readSystemOneEnv({ SYSTEMONE_MODEL: "m", SYSTEMONE_URL: "  " })).toThrow(/SYSTEMONE_URL/)
    expect(() => readSystemOneEnv({ SYSTEMONE_MODEL: "m", SYSTEMONE_URL: "x.test:1" })).toThrow(/http/)
  })

  it("設定済みなら末尾のスラッシュを落として返す", () => {
    expect(readSystemOneEnv({ SYSTEMONE_URL: "http://x.test:8080/", SYSTEMONE_MODEL: " laya " })).toEqual({ url: "http://x.test:8080", model: "laya" })
  })
})

// ---- 対局 ----

describe("Issue #10 systemone ランナー: モック応答で完走", () => {
  for (const granularity of ["a", "b"] as const) {
    for (const modelSeat of ["A", "B"] as const) {
      it(`粒度 ${granularity}・モデル ${modelSeat} 席で 1 局が決着まで進む`, async () => {
        const stats = createSystemOneStats()
        const calls: Recorded[] = []
        const rec = await playSystemOneMatch({
          islandId: "astral_sanctuary",
          civ: "astral_none",
          seed: 20480000,
          modelSeat,
          granularity,
          decide: { env: ENV, stats, fetchImpl: makeFetch(positional, calls) },
        })
        expect(["WinnerA", "WinnerB", "Draw"]).toContain(rec.winner)
        expect(rec.truncated).toBe(false)
        expect(rec.engineRejections).toBe(0)
        expect(stats.fallbacks).toBe(0)
        expect(stats.invalidResponses).toBe(0)
        expect(stats.decisions).toBeGreaterThan(0)
        expect(calls.every((c) => c.body.model === "test-model" && c.url === "http://systemone.test/v1/systemone")).toBe(true)
        if (granularity === "b") {
          expect(calls.some((c) => c.body.questions.action.criteria.plan_balanced !== undefined)).toBe(true)
        }
        const md = formatMarkdown([{ label: "test", granularity, games: [rec], stats }], {
          island: "astral_sanctuary",
          seeds: 1,
          baseSeed: 20480000,
          permutations: 2,
          maxChoices: 24,
          command: "test",
          mock: true,
        })
        expect(md).toContain("| モデル | 粒度 | 局数 | 勝率 | 決着の内訳 | 敵首都を狙った局 | 1手の平均時間 | 並び替えで同じ手を選ぶ割合 |")
        expect(md).toContain(`| test | ${granularity === "a" ? "1行動ごと" : "手番まとめ"} | 1 |`)
      })
    }
  }

  it("内蔵の mockFetch でも決着まで進む（--mock の配線）", async () => {
    const rec = await playSystemOneMatch({
      islandId: "astral_sanctuary",
      civ: "astral_none",
      seed: 20480001,
      modelSeat: "B",
      granularity: "b",
      decide: { env: ENV, fetchImpl: mockFetch },
    })
    expect(rec.truncated).toBe(false)
  })

  it("敵首都の判定: 敵首都の隣に入ったら狙ったとみなす", () => {
    const s = initial()
    const capB = s.board.capitals.B
    const adj = s.board.graph.neighbors(capB).find((t) => s.units.B1?.pos !== t && s.tiles[t]?.terrain === "Land") as TileId
    const moved = { ...s, units: { ...s.units, A0: { ...(s.units.A0 as TurnUnit), pos: adj } } }
    expect(targetsEnemyCapital(s, s, "A")).toBe(false)
    expect(targetsEnemyCapital(s, moved, "A")).toBe(true)
  })
})

