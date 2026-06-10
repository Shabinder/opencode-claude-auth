import assert from "node:assert/strict"
import { describe, it, beforeEach, afterEach } from "node:test"
import {
  applyOpencodeConfig,
  getDisable1mFor,
  isEnable1mContext,
  resetPluginSettings,
  getPluginSettings,
} from "./plugin-config.ts"

describe("plugin-config", () => {
  let savedEnableEnv: string | undefined
  let savedDisableEnv: string | undefined

  beforeEach(() => {
    savedEnableEnv = process.env.ANTHROPIC_ENABLE_1M_CONTEXT
    savedDisableEnv = process.env.ANTHROPIC_DISABLE_1M_FOR
    delete process.env.ANTHROPIC_ENABLE_1M_CONTEXT
    delete process.env.ANTHROPIC_DISABLE_1M_FOR
    resetPluginSettings()
  })

  afterEach(() => {
    if (savedEnableEnv !== undefined) {
      process.env.ANTHROPIC_ENABLE_1M_CONTEXT = savedEnableEnv
    } else {
      delete process.env.ANTHROPIC_ENABLE_1M_CONTEXT
    }
    if (savedDisableEnv !== undefined) {
      process.env.ANTHROPIC_DISABLE_1M_FOR = savedDisableEnv
    } else {
      delete process.env.ANTHROPIC_DISABLE_1M_FOR
    }
    resetPluginSettings()
  })

  describe("isEnable1mContext", () => {
    it("returns false by default when neither env nor config is set", () => {
      assert.equal(isEnable1mContext(), false)
    })

    it("returns true when env var is set to 'true'", () => {
      process.env.ANTHROPIC_ENABLE_1M_CONTEXT = "true"
      assert.equal(isEnable1mContext(), true)
    })

    it("returns false when env var is set to 'false'", () => {
      process.env.ANTHROPIC_ENABLE_1M_CONTEXT = "false"
      assert.equal(isEnable1mContext(), false)
    })

    it("returns true when config sets enable1mContext", () => {
      applyOpencodeConfig({
        agent: { build: { enable1mContext: true } },
      })
      assert.equal(isEnable1mContext(), true)
    })

    it("env var overrides config (env=false, config=true)", () => {
      applyOpencodeConfig({
        agent: { build: { enable1mContext: true } },
      })
      process.env.ANTHROPIC_ENABLE_1M_CONTEXT = "false"
      assert.equal(isEnable1mContext(), false)
    })

    it("env var overrides config (env=true, config=false)", () => {
      applyOpencodeConfig({
        agent: { build: { enable1mContext: false } },
      })
      process.env.ANTHROPIC_ENABLE_1M_CONTEXT = "true"
      assert.equal(isEnable1mContext(), true)
    })
  })

  describe("applyOpencodeConfig", () => {
    it("reads enable1mContext from agent.build", () => {
      applyOpencodeConfig({
        agent: { build: { enable1mContext: true } },
      })
      assert.equal(getPluginSettings().enable1mContext, true)
    })

    it("reads enable1mContext from any agent config", () => {
      applyOpencodeConfig({
        agent: { plan: { enable1mContext: true } },
      })
      assert.equal(getPluginSettings().enable1mContext, true)
    })

    it("ignores non-object config", () => {
      applyOpencodeConfig(null)
      applyOpencodeConfig(undefined)
      applyOpencodeConfig("string")
      applyOpencodeConfig(42)
      assert.equal(getPluginSettings().enable1mContext, undefined)
    })

    it("ignores config without agent field", () => {
      applyOpencodeConfig({ plugin: ["opencode-claude-auth"] })
      assert.equal(getPluginSettings().enable1mContext, undefined)
    })

    it("ignores non-boolean enable1mContext values", () => {
      applyOpencodeConfig({
        agent: { build: { enable1mContext: "true" } },
      })
      assert.equal(getPluginSettings().enable1mContext, undefined)
    })

    it("takes first boolean value found in iteration order", () => {
      applyOpencodeConfig({
        agent: {
          build: { enable1mContext: true },
          plan: { enable1mContext: false },
        },
      })
      assert.equal(getPluginSettings().enable1mContext, true)
    })
  })

  describe("resetPluginSettings", () => {
    it("clears all settings", () => {
      applyOpencodeConfig({
        agent: {
          build: { enable1mContext: true, disable1mFor: ["sonnet"] },
        },
      })
      assert.equal(getPluginSettings().enable1mContext, true)
      assert.deepEqual(getPluginSettings().disable1mFor, ["sonnet"])
      resetPluginSettings()
      assert.equal(getPluginSettings().enable1mContext, undefined)
      assert.equal(getPluginSettings().disable1mFor, undefined)
    })
  })

  describe("getDisable1mFor", () => {
    it("returns empty array by default", () => {
      assert.deepEqual(getDisable1mFor(), [])
    })

    it("reads from config when env unset", () => {
      applyOpencodeConfig({
        agent: { build: { disable1mFor: ["sonnet", "haiku"] } },
      })
      assert.deepEqual(getDisable1mFor(), ["sonnet", "haiku"])
    })

    it("lowercases values from config", () => {
      applyOpencodeConfig({
        agent: { build: { disable1mFor: ["Sonnet", "HAIKU"] } },
      })
      assert.deepEqual(getDisable1mFor(), ["sonnet", "haiku"])
    })

    it("reads from env var (comma-separated, trimmed, lowercased)", () => {
      process.env.ANTHROPIC_DISABLE_1M_FOR = "Sonnet, HAIKU , opus-4-5"
      assert.deepEqual(getDisable1mFor(), ["sonnet", "haiku", "opus-4-5"])
    })

    it("env empty string yields empty array", () => {
      process.env.ANTHROPIC_DISABLE_1M_FOR = ""
      assert.deepEqual(getDisable1mFor(), [])
    })

    it("env var overrides config", () => {
      applyOpencodeConfig({
        agent: { build: { disable1mFor: ["sonnet"] } },
      })
      process.env.ANTHROPIC_DISABLE_1M_FOR = "haiku"
      assert.deepEqual(getDisable1mFor(), ["haiku"])
    })
  })

  describe("applyOpencodeConfig - disable1mFor", () => {
    it("reads disable1mFor from agent.build", () => {
      applyOpencodeConfig({
        agent: { build: { disable1mFor: ["sonnet"] } },
      })
      assert.deepEqual(getPluginSettings().disable1mFor, ["sonnet"])
    })

    it("reads disable1mFor from agent.options fallback", () => {
      applyOpencodeConfig({
        agent: { build: { options: { disable1mFor: ["sonnet"] } } },
      })
      assert.deepEqual(getPluginSettings().disable1mFor, ["sonnet"])
    })

    it("ignores non-array disable1mFor", () => {
      applyOpencodeConfig({
        agent: { build: { disable1mFor: "sonnet" } },
      })
      assert.equal(getPluginSettings().disable1mFor, undefined)
    })

    it("ignores arrays containing non-string elements", () => {
      applyOpencodeConfig({
        agent: { build: { disable1mFor: ["sonnet", 42] } },
      })
      assert.equal(getPluginSettings().disable1mFor, undefined)
    })

    it("collects enable1mContext and disable1mFor from same agent", () => {
      applyOpencodeConfig({
        agent: {
          build: { enable1mContext: true, disable1mFor: ["sonnet"] },
        },
      })
      assert.equal(getPluginSettings().enable1mContext, true)
      assert.deepEqual(getPluginSettings().disable1mFor, ["sonnet"])
    })

    it("collects enable1mContext and disable1mFor from different agents", () => {
      applyOpencodeConfig({
        agent: {
          build: { enable1mContext: true },
          plan: { disable1mFor: ["sonnet"] },
        },
      })
      assert.equal(getPluginSettings().enable1mContext, true)
      assert.deepEqual(getPluginSettings().disable1mFor, ["sonnet"])
    })

    it("first agent with disable1mFor wins", () => {
      applyOpencodeConfig({
        agent: {
          build: { disable1mFor: ["sonnet"] },
          plan: { disable1mFor: ["haiku"] },
        },
      })
      assert.deepEqual(getPluginSettings().disable1mFor, ["sonnet"])
    })
  })
})
