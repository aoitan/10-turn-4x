#!/usr/bin/env node
/**
 * M14-WP8 決定論的アセット加工ラッパー CLI。
 * 使い方: node scripts/assets/process-pack.mjs
 */
import { execFileSync } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const pyScript = join(__dirname, "process-pack.py")

const out = execFileSync(process.env.PYTHON ?? "python3", [pyScript], { encoding: "utf8" })
process.stdout.write(out)
