// F1のWitness反例ITFの中身を、Quintの式を使わずに確かめる。
// 最終状態の「枠の解決前の写し」と「解決後の盤面」の差から、事象が実際に起きたかを判定する。

/** @typedef {{ pos: number, hp: number }} UnitView */
/** @typedef {{ unit: string, path: number[] }} Command */
/**
 * @typedef {object} Scene
 * @property {number} turn
 * @property {number} slot
 * @property {string} status
 * @property {string} winner
 * @property {Record<string, UnitView>} pre
 * @property {Record<string, UnitView>} units
 * @property {Record<string, Command | null>} commands
 * @property {Record<string, string | null>} preOwners
 * @property {Record<string, string | null>} owners
 * @property {Record<string, number>} preTraffic
 * @property {Record<string, number>} traffic
 * @property {string[]} moved
 * @property {number} postFinishSteps
 * @property {{ sameDest: string[], headOn: string[], mutual: string[], fellToMelee: string[], d11: number, second: boolean }} events
 */

const ATK = 2
const INITIAL_HP = 4
/** @type {Record<string, string>} */
const PARTNER = { A0: "B0", A1: "B1", B0: "A0", B1: "A1" }

/** @param {any} raw @returns {any} */
function decode(raw) {
  if (raw === null || typeof raw !== "object") return raw
  if (Array.isArray(raw)) return raw.map(decode)
  if ("#bigint" in raw) return Number(raw["#bigint"])
  if ("#set" in raw) return raw["#set"].map(decode)
  if ("#tup" in raw) return raw["#tup"].map(decode)
  if ("#map" in raw) {
    return Object.fromEntries(raw["#map"].map((/** @type {any[]} */ [key, value]) => [String(decode(key)), decode(value)]))
  }
  return Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, decode(value)]))
}

/** @param {Record<string, any>} state @param {string} name */
function variable(state, name) {
  const key = Object.keys(state).find((candidate) => candidate === name || candidate.endsWith(`::${name}`))
  if (key === undefined) throw new Error(`変数 ${name} がありません`)
  return decode(state[key])
}

/** @param {any} owner */
const ownerName = (owner) => (owner.tag === "Some" ? owner.value : null)

/** @template T, U @param {Record<string, T>} record @param {(value: T) => U} fn @returns {Record<string, U>} */
const mapValues = (record, fn) => Object.fromEntries(Object.entries(record).map(([key, value]) => [key, fn(value)]))

/** @param {any} unit @returns {UnitView} */
const unitView = (unit) => ({ pos: unit.pos, hp: unit.hp })

/** @param {Record<string, any>[]} states @param {number} [fromEnd] @returns {Scene} */
export function decodeFinalScene(states, fromEnd = 1) {
  const state = states.at(-fromEnd)
  if (!state) throw new Error("状態がありません")
  const events = variable(state, "lastStepEvents")
  const tiles = variable(state, "tiles")
  return {
    turn: variable(state, "turn"),
    slot: events.slot,
    status: variable(state, "status").tag,
    winner: variable(state, "winner").tag,
    pre: mapValues(events.lastPreSlotUnits, unitView),
    units: mapValues(variable(state, "units"), unitView),
    commands: mapValues(events.lastCommands, (/** @type {any} */ command) =>
      command.tag === "Move" ? { unit: command.value.unit, path: command.value.path } : null),
    preOwners: mapValues(events.lastPreSlotOwners, ownerName),
    owners: mapValues(tiles, (/** @type {any} */ tile) => ownerName(tile.owner)),
    preTraffic: events.lastPreSlotTraffic,
    traffic: mapValues(tiles, (/** @type {any} */ tile) => tile.traffic),
    moved: variable(state, "movedThisTurn"),
    postFinishSteps: variable(state, "postFinishSteps"),
    events: {
      sameDest: events.sameDestConflicts,
      headOn: events.headOnConflicts,
      mutual: events.mutualKills,
      fellToMelee: events.dependentMovesFailedToMelee,
      d11: events.d11BlockedCount,
      second: events.d13SecondCombatOccurred,
    },
  }
}

/** @param {UnitView} unit */
const unitText = (unit) => (unit.hp > 0 ? `${unit.pos}(HP${unit.hp})` : "消滅")

/** 反例の最終状態で起きたことを1行で書く。 @param {Record<string, any>[]} states */
export function describeScene(states) {
  const s = decodeFinalScene(states)
  const head = `反例${states.length}状態`
  if (s.slot === 0) return `${head}、T${s.turn}、${s.status}/${s.winner}、決着後のステップ${s.postFinishSteps}`
  const commands = Object.entries(s.commands).map(([, command]) =>
    command === null ? null : `${command.unit}: ${[s.pre[command.unit]?.pos, ...command.path].join("→")}`)
  const changes = Object.keys(s.units).flatMap((id) => {
    const before = unitText(/** @type {UnitView} */ (s.pre[id]))
    const after = unitText(/** @type {UnitView} */ (s.units[id]))
    return before === after ? [] : [`${id} ${before}→${after}`]
  })
  return [
    head,
    `T${s.turn}枠${s.slot}`,
    `命令 ${commands.filter((text) => text !== null).join(" / ") || "なし"}`,
    `結果 ${changes.join(" / ") || "変化なし"}`,
  ].join("、")
}

/** @param {Scene} s */
function facts(s) {
  /** @param {string} id */
  const before = (id) => /** @type {UnitView} */ (s.pre[id])
  /** @param {string} id */
  const after = (id) => /** @type {UnitView} */ (s.units[id])
  const ids = Object.keys(s.units)
  return {
    ids,
    /** @param {string} id */
    hpBefore: (id) => before(id).hp,
    /** @param {string} id */
    died: (id) => before(id).hp > 0 && after(id).hp <= 0,
    /** @param {string} id */
    entered: (id) => after(id).hp > 0 && after(id).pos !== before(id).pos,
    /** @param {string} id */
    pushedBack: (id) => after(id).hp > 0 && after(id).pos === before(id).pos && after(id).hp === before(id).hp - ATK,
    tilesUntouched: Object.keys(s.owners).every((tile) =>
      s.owners[tile] === s.preOwners[tile] && s.traffic[tile] === s.preTraffic[tile]),
    sameDst: s.commands["A"]?.path.at(-1) !== undefined && s.commands["A"]?.path.at(-1) === s.commands["B"]?.path.at(-1),
  }
}

/** 一列（i→6−i）の左右反転と勢力の入れ替えで、部隊の配置・HPが写り合うか。 @param {Record<string, UnitView>} units */
const isLineSymmetric = (units) => Object.entries(units).every(([id, unit]) => {
  const other = /** @type {UnitView} */ (units[/** @type {string} */ (PARTNER[id])])
  return unit.hp === other.hp && (unit.hp <= 0 || unit.pos === 6 - other.pos)
})

/** 解決前の配置・両勢力の命令・解決後の配置が、どれも左右対称か。 @param {Scene} s */
function isSymmetricSlot(s) {
  const a = s.commands["A"]
  const b = s.commands["B"]
  return a != null && b != null && PARTNER[a.unit] === b.unit && a.path.length === b.path.length &&
    a.path.every((tile, i) => tile === 6 - /** @type {number} */ (b.path[i])) && isLineSymmetric(s.pre) && isLineSymmetric(s.units)
}

/** @type {Record<string, (s: Scene, states: Record<string, any>[]) => boolean>} */
const WITNESSES = {
  "W-01a": (s) => {
    const f = facts(s)
    const entered = s.events.sameDest.filter(f.entered)
    return f.sameDst && s.events.sameDest.filter(f.died).length === 1 && entered.length === 1 &&
      s.units[/** @type {string} */ (entered[0])]?.pos === s.commands["A"]?.path.at(-1)
  },
  "W-01b": (s) => {
    const f = facts(s)
    return f.sameDst && s.events.sameDest.length === 2 && s.events.sameDest.every(f.pushedBack) && f.tilesUntouched
  },
  "W-01c": (s) => {
    const f = facts(s)
    return s.events.fellToMelee.some((id) => {
      const own = Object.values(s.commands).find((command) => command?.unit === id)
      const other = Object.values(s.commands).find((command) => command && command.unit !== id)
      // 行き先が、動く予定だった敵の出発元であり、その敵は別のマスへ出られていない。
      return own && other && s.pre[other.unit]?.pos === own.path.at(-1) && !f.entered(other.unit)
    })
  },
  "W-02": (s) => ["A", "B"].some((player) => s.moved.filter((id) => id.startsWith(player)).length === 2),
  "W-03": (s) => {
    const f = facts(s)
    return Object.entries(s.commands).some(([player, command]) => {
      if (!command || command.path.length !== 2 || !f.entered(command.unit)) return false
      const [mid, dst] = /** @type {[number, number]} */ (command.path)
      return s.preOwners[mid] === null && s.owners[mid] === null && s.owners[dst] === player &&
        s.traffic[mid] === /** @type {number} */ (s.preTraffic[mid]) + 1 && s.units[command.unit]?.pos === dst
    })
  },
  "W-08": (s) => s.events.sameDest.length + s.events.headOn.length === 2 && isSymmetricSlot(s),
  "W-08s": (s) => s.events.sameDest.length === 2 && isSymmetricSlot(s),
  "W-08h": (s) => s.events.headOn.length === 2 && isSymmetricSlot(s),
  "W-09": (s) => {
    const f = facts(s)
    return s.events.mutual.length === 2 && s.events.mutual.every((id) => f.died(id) && f.hpBefore(id) <= ATK) && f.tilesUntouched
  },
  "W-11": (s, states) => {
    if (states.length < 2 || s.status !== "Finished" || !["WinnerA", "WinnerB"].includes(s.winner) || s.postFinishSteps !== 1) return false
    const previous = decodeFinalScene(states, 2)
    /** @param {Scene} scene */
    const board = (scene) => JSON.stringify([scene.turn, scene.status, scene.winner, scene.units, scene.owners, scene.traffic])
    return board(previous) === board(s)
  },
  "W-D11": (s) => {
    const f = facts(s)
    const winner = s.events.headOn.find(f.pushedBack)
    const command = Object.values(s.commands).find((candidate) => candidate?.unit === winner)
    return s.events.d11 === 1 && s.events.headOn.filter(f.died).length === 1 && command != null && f.tilesUntouched &&
      // 行き先に、競合に参加していない部隊が無傷で残っている。
      f.ids.some((id) => !s.events.headOn.includes(id) && s.units[id]?.pos === command.path.at(-1) && s.units[id]?.hp === s.pre[id]?.hp)
  },
  "W-D13": (s) => {
    const f = facts(s)
    return s.events.second && s.events.fellToMelee.some(f.entered) &&
      f.ids.some((id) => f.died(id) && f.hpBefore(id) === INITIAL_HP)
  },
}

/** 反例の最終状態でWitnessの事象が起きていなければ例外にする。 @param {string} name @param {Record<string, any>[]} states */
export function checkWitness(name, states) {
  const check = WITNESSES[name]
  if (!check) throw new Error(`${name} は定義されていません`)
  if (!check(decodeFinalScene(states), states)) throw new Error(`${name} の事象が反例の最終状態で確認できません`)
}
