import { log } from "./logger.ts"

/**
 * Plugin settings that can be set via opencode.json as an alternative
 * to environment variables.
 *
 * Priority: environment variable > opencode.json config > hardcoded default
 *
 * In opencode.json (project-level or ~/.config/opencode/opencode.json):
 *
 * ```json
 * {
 *   "agent": {
 *     "build": {
 *       "enable1mContext": true,
 *       "disable1mFor": ["sonnet"]
 *     }
 *   }
 * }
 * ```
 *
 * `disable1mFor` is a list of case-insensitive substrings matched against
 * the model ID. When `enable1mContext` is true and the model would
 * otherwise receive the `context-1m-2025-08-07` beta, any model whose ID
 * contains one of these substrings is excluded. This fixes the asymmetry
 * where Claude Max covers Opus 1M but not Sonnet 1M (extra-usage required),
 * which surfaces as 429 "Usage credits are required for long context
 * requests" — see upstream issue #230.
 */
export interface PluginSettings {
  enable1mContext?: boolean
  disable1mFor?: string[]
}

let settings: PluginSettings = {}

/**
 * Extract plugin settings from the opencode Config object.
 *
 * Scans all agent configs for our plugin-specific keys. AgentConfig has
 * a catch-all `[key: string]: unknown` index signature, so arbitrary
 * keys placed in agent configs are preserved through OpenCode's
 * config parser and passed to the plugin via the `config` hook.
 *
 * NOTE: OpenCode's Zod schema may relocate unknown top-level agent keys
 * into `agent.options`. We check both locations defensively so this
 * survives future config parser changes.
 *
 * The first boolean value found (in any agent) wins — even if `false`.
 */
export function applyOpencodeConfig(config: unknown): void {
  if (!config || typeof config !== "object") return

  const cfg = config as Record<string, unknown>
  const agents = cfg.agent as Record<string, unknown> | undefined

  if (!agents || typeof agents !== "object") return

  for (const agentConfig of Object.values(agents)) {
    if (!agentConfig || typeof agentConfig !== "object") continue
    const agent = agentConfig as Record<string, unknown>
    const opts = agent.options as Record<string, unknown> | undefined

    // Check top-level first, then fall back to options (where OpenCode's
    // Zod transform may relocate unknown keys)
    if (settings.enable1mContext === undefined) {
      const val = agent.enable1mContext ?? opts?.enable1mContext
      if (typeof val === "boolean") {
        settings.enable1mContext = val
        log("config_loaded", { enable1mContext: val })
      } else if (val !== undefined) {
        log("config_invalid_type", {
          key: "enable1mContext",
          expectedType: "boolean",
          actualType: typeof val,
        })
      }
    }

    if (settings.disable1mFor === undefined) {
      const raw = agent.disable1mFor ?? opts?.disable1mFor
      if (Array.isArray(raw) && raw.every((s) => typeof s === "string")) {
        settings.disable1mFor = raw as string[]
        log("config_loaded", { disable1mFor: settings.disable1mFor })
      } else if (raw !== undefined) {
        log("config_invalid_type", {
          key: "disable1mFor",
          expectedType: "string[]",
          actualType: Array.isArray(raw) ? "array(non-string)" : typeof raw,
        })
      }
    }

    if (
      settings.enable1mContext !== undefined &&
      settings.disable1mFor !== undefined
    ) {
      return
    }
  }

  if (
    settings.enable1mContext === undefined &&
    settings.disable1mFor === undefined
  ) {
    log("config_no_plugin_keys", {
      agentCount: Object.keys(agents).length,
    })
  }
}

/**
 * Whether 1M context should be enabled.
 *
 * Priority: ANTHROPIC_ENABLE_1M_CONTEXT env var > opencode.json > false
 */
export function isEnable1mContext(): boolean {
  const envVal = process.env.ANTHROPIC_ENABLE_1M_CONTEXT
  if (envVal !== undefined) return envVal === "true"
  return settings.enable1mContext === true
}

/**
 * Model-ID substrings that should NOT receive the 1M context beta even
 * when {@link isEnable1mContext} is true. Comparison is case-insensitive.
 *
 * Priority: ANTHROPIC_DISABLE_1M_FOR env var (comma-separated) >
 *           opencode.json disable1mFor array > empty list
 */
export function getDisable1mFor(): string[] {
  const envVal = process.env.ANTHROPIC_DISABLE_1M_FOR
  if (envVal !== undefined) {
    return envVal
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  }
  return (settings.disable1mFor ?? []).map((s) => s.toLowerCase())
}

export function resetPluginSettings(): void {
  settings = {}
}

export function getPluginSettings(): Readonly<PluginSettings> {
  return { ...settings }
}
