import { config, getModelOverride } from "./model-config.ts"
import { getDisable1mFor, isEnable1mContext } from "./plugin-config.ts"

// Beta flags to try removing in order when "long context" errors occur
export const LONG_CONTEXT_BETAS = config.longContextBetas

function getRequiredBetas(): string[] {
  return (process.env.ANTHROPIC_BETA_FLAGS ?? config.baseBetas.join(","))
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
}

// Session-level cache of excluded beta flags per model (resets on process restart)
const excludedBetas: Map<string, Set<string>> = new Map()

// Track the last-seen beta flags env var and model to detect changes
let lastBetaFlagsEnv: string | undefined = process.env.ANTHROPIC_BETA_FLAGS
let lastModelId: string | undefined

export function getExcludedBetas(modelId: string): Set<string> {
  // Reset exclusions if user changed ANTHROPIC_BETA_FLAGS
  const currentBetaFlags = process.env.ANTHROPIC_BETA_FLAGS
  if (currentBetaFlags !== lastBetaFlagsEnv) {
    excludedBetas.clear()
    lastBetaFlagsEnv = currentBetaFlags
  }

  // Reset exclusions if user switched models (new model may support different betas)
  if (lastModelId !== undefined && lastModelId !== modelId) {
    excludedBetas.clear()
  }
  lastModelId = modelId

  return excludedBetas.get(modelId) ?? new Set()
}

export function addExcludedBeta(modelId: string, beta: string): void {
  const existing = excludedBetas.get(modelId) ?? new Set()
  existing.add(beta)
  excludedBetas.set(modelId, existing)
}

export function resetExcludedBetas(): void {
  excludedBetas.clear()
  lastModelId = undefined
}

export function isLongContextError(responseBody: string): boolean {
  return (
    responseBody.includes(
      "Extra usage is required for long context requests",
    ) ||
    responseBody.includes("long context beta is not yet available") ||
    responseBody.includes("You're out of extra usage")
  )
}

export function getNextBetaToExclude(modelId: string): string | null {
  const excluded = getExcludedBetas(modelId)
  for (const beta of LONG_CONTEXT_BETAS) {
    if (!excluded.has(beta)) {
      return beta
    }
  }
  return null // All long-context betas already excluded
}

export function supports1mContext(modelId: string): boolean {
  const lower = modelId.toLowerCase()
  // Mythos-class models (Fable 5, Mythos 5, Mythos Preview) all support
  // 1M context. On OAuth/subscription auth (this plugin's path), the
  // `context-1m-2025-08-07` beta header is what enables the 1M variant —
  // even on models that document "1M default" for direct API priority
  // tier. So we still want to send the beta when enable1mContext is on.
  if (lower.includes("fable") || lower.includes("mythos")) return true
  if (!lower.includes("opus") && !lower.includes("sonnet")) return false
  const versionMatch = lower.match(/(opus|sonnet)-(\d+)-(\d+)/)
  if (!versionMatch) return false
  const major = parseInt(versionMatch[2], 10)
  const minor = parseInt(versionMatch[3], 10)
  // Date suffixes like 20250514 are not minor versions — treat as x.0
  const effectiveMinor = minor > 99 ? 0 : minor
  return major > 4 || (major === 4 && effectiveMinor >= 6)
}

/**
 * Whether the user has opted this model OUT of the 1M context beta via
 * `disable1mFor` config or `ANTHROPIC_DISABLE_1M_FOR` env var.
 *
 * Use case: Claude Max covers Opus 1M but not Sonnet 1M (extra-usage
 * required). Setting `disable1mFor: ["sonnet"]` prevents the plugin from
 * sending `context-1m-2025-08-07` for Sonnet variants while keeping it
 * for Opus. Fixes upstream issue #230.
 */
export function isModelDisabledFor1m(modelId: string): boolean {
  const patterns = getDisable1mFor()
  if (patterns.length === 0) return false
  const lower = modelId.toLowerCase()
  return patterns.some((pattern) => lower.includes(pattern))
}

export function getModelBetas(
  modelId: string,
  excluded?: Set<string>,
): string[] {
  const betas = [...getRequiredBetas()]

  // context-1m is OPT-IN only, matching the official Claude CLI behavior.
  // The CLI only sends this beta when the model ID has a [1m] suffix.
  // Without it, the API enforces a 200k context limit. Sending the beta
  // without a subscription that covers long context billing causes
  // "Extra usage is required for long context requests" errors.
  //
  // Users who want 1M context should set ANTHROPIC_ENABLE_1M_CONTEXT=true
  // (requires a Claude Max subscription or a plan that covers extra usage).
  //
  // Claude Max covers Opus 1M (4.7, 4.8) and Fable/Mythos 1M but NOT
  // Sonnet 1M (extra-usage gated). Use `disable1mFor: ["sonnet"]` in
  // opencode.json or `ANTHROPIC_DISABLE_1M_FOR=sonnet` env var to skip
  // the beta for Sonnet while keeping it active for Opus / Fable.
  // Closes upstream issue #230.
  if (
    isEnable1mContext() &&
    supports1mContext(modelId) &&
    !isModelDisabledFor1m(modelId)
  ) {
    betas.push(config.longContextBetas[0])
  }

  // Apply per-model overrides (e.g. haiku excludes claude-code-20250219)
  const override = getModelOverride(modelId)
  if (override) {
    if (override.exclude) {
      for (const ex of override.exclude) {
        const idx = betas.indexOf(ex)
        if (idx !== -1) betas.splice(idx, 1)
      }
    }
    if (override.add) {
      for (const add of override.add) {
        if (!betas.includes(add)) betas.push(add)
      }
    }
  }

  // Filter out excluded betas (from previous failed requests due to long context errors)
  if (excluded && excluded.size > 0) {
    return betas.filter((beta) => !excluded.has(beta))
  }

  return betas
}
