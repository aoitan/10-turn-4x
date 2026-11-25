import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import fc from "fast-check"

type ItfTrace = {
  vars?: string[]
  states?: Array<Record<string, unknown>>
}

function decodeItfInteger(value: unknown): number {
  if (typeof value === "number" && Number.isInteger(value)) return value
  if (
    typeof value === "object" &&
    value !== null &&
    "#bigint" in value
  ) {
    const bigintValue = (value as Record<string, unknown>)["#bigint"]
    if (typeof bigintValue === "string") {
      const parsed = Number(bigintValue)
      if (Number.isSafeInteger(parsed)) return parsed
    }
  }
  throw new Error(`Expected an ITF integer, got ${JSON.stringify(value)}`)
}

function readSmokeTrace(): ItfTrace {
  const path = fileURLToPath(new URL("../artifacts/toolchain-smoke.itf.json", import.meta.url))
  return JSON.parse(readFileSync(path, "utf8")) as ItfTrace
}

describe("formal toolchain smoke test", () => {
  it("replays the generated ITF counter trace", () => {
    const trace = readSmokeTrace()
    expect(trace.vars).toContain("counter")
    expect(trace.states).toBeDefined()
    expect(trace.states!.length).toBeGreaterThanOrEqual(2)

    const counters = trace.states!.map((state) => decodeItfInteger(state.counter))
    expect(counters[0]).toBe(0)
    for (let index = 0; index < counters.length; index += 1) {
      expect(counters[index]).toBeGreaterThanOrEqual(0)
      expect(counters[index]).toBeLessThanOrEqual(3)
      if (index > 0) {
        expect(counters[index]).toBe((counters[index - 1] + 1) % 4)
      }
    }
  })

  it("checks generated non-negative operation sequences with fast-check", () => {
    const operationSequences = fc.array(fc.nat({ max: 12 }), {
      minLength: 1,
      maxLength: 16,
    })

    fc.assert(
      fc.property(operationSequences, (operations) => {
        let actual = 0
        for (const operationCount of operations) {
          for (let step = 0; step < operationCount; step += 1) {
            actual = (actual + 1) % 4
          }
        }
        const expected = operations.reduce((state, count) => (state + count) % 4, 0)
        expect(actual).toBe(expected)
        expect(actual).toBeGreaterThanOrEqual(0)
        expect(actual).toBeLessThanOrEqual(3)
      }),
      { numRuns: 100 },
    )
  })
})
