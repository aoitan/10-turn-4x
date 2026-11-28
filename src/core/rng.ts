// 決定論の純粋 PRNG（Mulberry32）。状態は uint32 の number 1つ。
// Math.random・時刻・IO を使わない。formal 側と同じ系列を再現できるよう、状態は呼び出し側が持ち回る。

/** シードから初期状態を作る（uint32 へ丸める）。 */
export function initRngState(seed: number): number {
  return seed >>> 0
}

/** 次の uint32 と次状態を返す。入力状態は変更しない。 */
export function nextRngUint32(rngState: number): { readonly value: number; readonly nextState: number } {
  const nextState = ((rngState >>> 0) + 0x6d2b79f5) >>> 0
  let t = Math.imul(nextState ^ (nextState >>> 15), 1 | nextState)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  const value = (t ^ (t >>> 14)) >>> 0
  return { value, nextState }
}

/**
 * ratePercent% の判定。結果にかかわらず状態をちょうど1回進める（0以下・100以上でも同じ）。
 * 0以下は常に外れ、100以上は常に当たり、通常は (value % 100) < ratePercent。
 */
export function rollPercent(
  rngState: number,
  ratePercent: number,
): { readonly hit: boolean; readonly nextState: number } {
  const { value, nextState } = nextRngUint32(rngState)
  if (ratePercent <= 0) return { hit: false, nextState }
  if (ratePercent >= 100) return { hit: true, nextState }
  return { hit: value % 100 < ratePercent, nextState }
}
