// 共通プロフィールの localStorage 読み書き（M16 Issue #5 / Issue #25 で main.ts から分離）。壊れた保存値・保存失敗は握りつぶして安全に復旧する。
import { PROFILE_STORAGE_KEY, createEmptyPlayerProfile, parsePlayerProfile, serializePlayerProfile } from "../core/civ-abilities.ts"
import type { PlayerProfile } from "../core/civ-abilities.ts"

export function loadPlayerProfile(): PlayerProfile {
  try {
    return parsePlayerProfile(window.localStorage.getItem(PROFILE_STORAGE_KEY))
  } catch {
    return createEmptyPlayerProfile()
  }
}

export function savePlayerProfile(profile: PlayerProfile): void {
  try {
    window.localStorage.setItem(PROFILE_STORAGE_KEY, serializePlayerProfile(profile))
  } catch {
    // ストレージ制限やプライベートモードは無視する
  }
}
