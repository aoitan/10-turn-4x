// M3 規則の既存テスト用。M3_RULE_CONFIG を土台に上書きする（既定値は M4a に切り替わったため）。
import { M3_RULE_CONFIG, createRuleConfig } from "../../../src/core/ruleset.ts"
import type { RuleConfig } from "../../../src/core/ruleset.ts"

export function createM3RuleConfig(overrides: Partial<RuleConfig> = {}): RuleConfig {
  return createRuleConfig({ ...M3_RULE_CONFIG, ...overrides })
}
