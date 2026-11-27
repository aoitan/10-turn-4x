import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

export function f1TurnTypesSource(): string {
  return readFileSync(fileURLToPath(new URL("../../../formal/f1_turn_types.qnt", import.meta.url)), "utf8")
}
