// M3-A01-S03 の否定テスト用: 生 JSON テキストの状態0にある …::turn（または turn）の直前へ、同じ名前のメンバーを1つ差し込む。
// 標準 JSON.parse は後勝ちで上書きするので、差し込んだテキストは JSON.parse すると元と同じ値になる（重複が見えなくなる）。

/** states 配列（TLC JSON なら counterexample.state）の最初の状態の turn キーを重複させる。 */
export function duplicateFirstTurn(text: string, value = '{"#bigint":"999"}'): string {
  const start = Math.max(text.indexOf('"states"'), text.indexOf('"state"'))
  if (start < 0) throw new Error("states / state が見つかりません")
  const re = /"((?:[A-Za-z0-9_]+(?:::|_))*turn)":/g
  re.lastIndex = start
  const match = re.exec(text)
  if (!match) throw new Error("turn のキーが見つかりません")
  return `${text.slice(0, match.index)}"${match[1]}":${value},${text.slice(match.index)}`
}
