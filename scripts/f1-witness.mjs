// F1のWitness反例ITFの中身を、Quintの式を使わずに確かめる。
// 「枠の解決前の写し」と「解決後の盤面」の差から、事象が実際に起きたかを判定する。
// 複数のステップにわたる事象（W-02・W-11）は、連続する状態どうしを比べる。
// モデルの検査用の補助変数（movedThisTurn・frozen・postFinishSteps）は判定に使わない。

/** @typedef {{ owner: string, pos: number, hp: number }} UnitView */
/** @typedef {{ owner: string | null, traffic: number, hasRoad: boolean }} TileView */
/** @typedef {{ unit: string, path: number[] }} Command */
/**
 * @typedef {object} Scene
 * @property {number} turn
 * @property {number} slot 直前のステップで解決した枠（枠の解決でなければ 0）
 * @property {string} phase
 * @property {number} nextSlot 次に解決する枠
 * @property {string} status
 * @property {string} winner
 * @property {Record<string, UnitView>} pre
 * @property {Record<string, UnitView>} units
 * @property {Record<string, Command | null>} commands
 * @property {Record<string, string | null>} preOwners
 * @property {Record<string, string | null>} owners
 * @property {Record<string, number>} preTraffic
 * @property {Record<string, number>} traffic
 * @property {Record<string, TileView>} tiles タイルの全項目（領有・通行回数・道路）
 * @property {string[]} acted
 * @property {Record<string, (Command | null)[]>} plots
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
    // ITFのmapは状態ごとに並びが違い得るので、キーでそろえる。
    /** @type {[string, any][]} */
    const entries = raw["#map"].map((/** @type {any[]} */ [key, value]) => [String(decode(key)), decode(value)])
    return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)))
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
const unitView = (unit) => ({ owner: unit.owner, pos: unit.pos, hp: unit.hp })

/** @param {any} tile @returns {TileView} */
const tileView = (tile) => ({ owner: ownerName(tile.owner), traffic: tile.traffic, hasRoad: tile.hasRoad })

/** @param {any} command @returns {Command | null} */
const commandView = (command) => (command.tag === "Move" ? { unit: command.value.unit, path: command.value.path } : null)

/** @param {Record<string, any>} state @returns {Scene} */
function decodeScene(state) {
  const events = variable(state, "lastStepEvents")
  const tiles = variable(state, "tiles")
  return {
    turn: variable(state, "turn"),
    slot: events.slot,
    phase: variable(state, "phase").tag,
    nextSlot: variable(state, "slot"),
    status: variable(state, "status").tag,
    winner: variable(state, "winner").tag,
    pre: mapValues(events.lastPreSlotUnits, unitView),
    units: mapValues(variable(state, "units"), unitView),
    commands: mapValues(events.lastCommands, commandView),
    preOwners: mapValues(events.lastPreSlotOwners, ownerName),
    owners: mapValues(tiles, (/** @type {any} */ tile) => ownerName(tile.owner)),
    preTraffic: events.lastPreSlotTraffic,
    traffic: mapValues(tiles, (/** @type {any} */ tile) => tile.traffic),
    tiles: mapValues(tiles, tileView),
    acted: variable(state, "actedThisTurn").sort(),
    plots: mapValues(variable(state, "plots"), (/** @type {any[]} */ plot) => plot.map(commandView)),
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

/** @param {Record<string, any>[]} states @returns {Scene} */
export function decodeFinalScene(states) {
  const state = states.at(-1)
  if (!state) throw new Error("状態がありません")
  return decodeScene(state)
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

/** 2つの命令が、部隊も経路も同じか。 @param {Command | null | undefined} a @param {Command | null | undefined} b */
const sameCommand = (a, b) => a != null && b != null && a.unit === b.unit &&
  a.path.length === b.path.length && a.path.every((tile, i) => tile === b.path[i])

/**
 * 連続する2状態の差から、枠の解決で実際に進入した部隊を挙げる。
 * 命令は、直前の状態に残っていた予約 plots[勢力][枠−1] を一次の根拠とし、
 * 解決後の要約 lastCommands とも部隊・経路が一致するものだけを使う（R2-01）。
 * そのうえで、直前の状態と位置が違い、予約の行き先に生きている部隊だけを数える。
 * @param {Scene[]} scenes
 */
function actualEntries(scenes) {
  return scenes.slice(1).flatMap((curr, i) => {
    const prev = /** @type {Scene} */ (scenes[i])
    if (curr.slot === 0 || prev.phase !== "ResolvingSlot" || prev.nextSlot !== curr.slot || prev.turn !== curr.turn) return []
    return Object.entries(curr.commands).flatMap(([player, command]) => {
      const plotCmd = prev.plots[player]?.[prev.nextSlot - 1]
      if (!command || !sameCommand(plotCmd, command) || !command.unit.startsWith(player)) return []
      const before = prev.units[command.unit]
      const after = curr.units[command.unit]
      const entered = before && after && before.hp > 0 && after.hp > 0 &&
        after.pos === command.path.at(-1) && after.pos !== before.pos
      return entered ? [{ turn: curr.turn, slot: curr.slot, player, unit: command.unit }] : []
    })
  })
}

/**
 * 空くはずのマスが空かず、追従側が近接になった組（#3）を、予約・位置・HPから特定する。
 * - leader: 追従側の行き先にいて、別のマスへの予約を持つ敵。blocker を攻撃し、反撃を受けて動けない。
 * - blocker: leader の行き先にいた追従側の味方。第1戦闘で ATK を受けて、そこに残る。
 * - follower: 出発元から leader を攻撃する。撃破すれば無傷で進入し、残れば反撃を受けて出発元に残る。
 * @param {Scene} s
 */
function failedFollows(s) {
  const f = facts(s)
  /** @param {string} id */
  const ownerOf = (id) => id.charAt(0)
  /** @param {string} id */
  const orderOf = (id) => {
    const command = s.commands[ownerOf(id)]
    return command?.unit === id ? command.path.at(-1) : undefined
  }
  /** @param {string} id */
  const before = (id) => /** @type {UnitView} */ (s.pre[id])
  /** @param {string} id */
  const after = (id) => /** @type {UnitView} */ (s.units[id])
  return s.events.fellToMelee.flatMap((follower) => f.ids.flatMap((leader) => f.ids.flatMap((blocker) => {
    const isCast = ownerOf(leader) !== ownerOf(follower) && ownerOf(blocker) === ownerOf(follower) && blocker !== follower &&
      [follower, leader, blocker].every((id) => before(id).hp > 0) &&
      orderOf(follower) === before(leader).pos && orderOf(leader) === before(blocker).pos
    if (!isCast) return []
    // 第1戦闘: leader の攻撃に blocker が耐えて、その場に残り、反撃する。
    const leaderHp = before(leader).hp - ATK
    if (!f.pushedBack(blocker) || leaderHp <= 0) return []
    // 第2戦闘: leader は反撃後の残HPで、follower の攻撃を受ける。
    const isKill = leaderHp <= ATK
    const isSettled = isKill
      ? f.died(leader) && after(follower).pos === before(leader).pos && after(follower).hp === before(follower).hp
      : after(leader).pos === before(leader).pos && after(leader).hp === leaderHp - ATK && f.pushedBack(follower)
    return isSettled ? [{ follower, leader, blocker, isKill }] : []
  })))
}

/**
 * 決着後に変わってはならない、観測できる状態のすべて（R1-02）。
 * 部隊は所有者・位置・HP、タイルは領有・通行回数・道路の全項目を比べる。
 * @param {Scene} s
 */
const observable = (s) => JSON.stringify([
  s.turn, s.phase, s.nextSlot, s.status, s.winner, s.units, s.tiles, s.acted, s.plots,
])

/** 決着した状態の形: GameOver、次の枠なし、Finished、予約が空。 @param {Scene} s */
const isSettledShape = (s) => s.phase === "GameOver" && s.nextSlot === 0 && s.status === "Finished" &&
  Object.values(s.plots).every((plot) => plot.every((command) => command === null))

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
  "W-01c": (s) => failedFollows(s).length > 0,
  "W-02": (_s, states) => {
    const entries = actualEntries(states.map(decodeScene))
    return entries.some((a) => entries.some((b) =>
      a.turn === b.turn && a.slot !== b.slot && a.player === b.player && a.unit !== b.unit))
  },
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
  "W-11": (_s, states) => {
    const scenes = states.map(decodeScene)
    const first = scenes.findIndex((scene) => scene.status === "Finished")
    const [decided, ...later] = first === -1 ? [] : scenes.slice(first)
    return decided !== undefined && later.length > 0 && ["WinnerA", "WinnerB"].includes(decided.winner) &&
      isSettledShape(decided) && later.every((scene) => observable(scene) === observable(decided))
  },
  "W-D11": (s) => {
    const f = facts(s)
    const winner = s.events.headOn.find(f.pushedBack)
    const command = Object.values(s.commands).find((candidate) => candidate?.unit === winner)
    return s.events.d11 === 1 && s.events.headOn.filter(f.died).length === 1 && command != null && f.tilesUntouched &&
      // 行き先に、競合に参加していない部隊が無傷で残っている。
      f.ids.some((id) => !s.events.headOn.includes(id) && s.units[id]?.pos === command.path.at(-1) && s.units[id]?.hp === s.pre[id]?.hp)
  },
  // 攻撃力2なので、HP4の leader が消滅するのは、第1戦闘の残HP2を第2戦闘へ引き継いだときだけ。
  "W-D13": (s) => s.events.second && failedFollows(s).some(({ leader, isKill }) => isKill && s.pre[leader]?.hp === INITIAL_HP),
}

/** 反例でWitnessの事象が起きていなければ例外にする。 @param {string} name @param {Record<string, any>[]} states */
export function checkWitness(name, states) {
  const check = WITNESSES[name]
  if (!check) throw new Error(`${name} は定義されていません`)
  if (!check(decodeFinalScene(states), states)) throw new Error(`${name} の事象が反例で確認できません`)
}
