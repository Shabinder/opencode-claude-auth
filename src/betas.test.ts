import assert from "node:assert/strict"
import { afterEach, beforeEach, describe, it } from "node:test"
import {
  getModelBetas,
  isLongContextError,
  isModelDisabledFor1m,
  supports1mContext,
} from "./betas.ts"
import { config, getModelOverride } from "./model-config.ts"
import { applyOpencodeConfig, resetPluginSettings } from "./plugin-config.ts"

describe("betas", () => {
  it("getModelBetas includes all baseBetas from config for sonnet 4.6", () => {
    const saved = process.env.ANTHROPIC_ENABLE_1M_CONTEXT
    delete process.env.ANTHROPIC_ENABLE_1M_CONTEXT
    try {
      const sonnetBetas = getModelBetas("claude-sonnet-4-6")
      for (const beta of config.baseBetas) {
        assert.ok(
          sonnetBetas.includes(beta),
          `sonnet 4.6 should include base beta: ${beta}`,
        )
      }
      // Model-specific overrides should also be applied
      const override = getModelOverride("claude-sonnet-4-6")
      if (override?.add) {
        for (const beta of override.add) {
          assert.ok(
            sonnetBetas.includes(beta),
            `sonnet 4.6 should include override beta: ${beta}`,
          )
        }
      }
      assert.ok(
        !sonnetBetas.includes("context-1m-2025-08-07"),
        "context-1m should NOT be auto-added",
      )
    } finally {
      if (saved !== undefined) process.env.ANTHROPIC_ENABLE_1M_CONTEXT = saved
    }
  })

  it("getModelBetas includes non-excluded baseBetas for haiku", () => {
    const haikuBetas = getModelBetas("claude-haiku-4-5")
    const override = getModelOverride("claude-haiku-4-5")
    for (const beta of config.baseBetas) {
      if (override?.exclude?.includes(beta)) {
        assert.ok(
          !haikuBetas.includes(beta),
          `haiku should exclude overridden beta: ${beta}`,
        )
      } else {
        assert.ok(
          haikuBetas.includes(beta),
          `haiku should include base beta: ${beta}`,
        )
      }
    }
  })

  it("getModelBetas excludes interleaved-thinking for haiku models", () => {
    const models = ["claude-haiku-4-5", "claude-haiku-4-5-20251001"]
    for (const model of models) {
      const betas = getModelBetas(model)
      assert.ok(
        !betas.includes("interleaved-thinking-2025-05-14"),
        `${model} should not include interleaved-thinking beta`,
      )
      assert.ok(
        betas.includes("claude-code-20250219"),
        `${model} should still include claude-code beta`,
      )
      assert.ok(
        betas.includes("oauth-2025-04-20"),
        `${model} should still include oauth beta`,
      )
    }
  })

  it("getModelOverride sets disableEffort for haiku models", () => {
    for (const model of ["claude-haiku-4-5", "claude-haiku-4-5-20251001"]) {
      const override = getModelOverride(model)
      assert.ok(override, `${model} should have a model override`)
      assert.equal(
        override!.disableEffort,
        true,
        `${model} should have disableEffort set`,
      )
    }
  })

  it("getModelOverride does not set disableEffort for non-haiku models", () => {
    for (const model of [
      "claude-sonnet-4-6",
      "claude-opus-4-6",
      "claude-opus-4-7",
    ]) {
      const override = getModelOverride(model)
      assert.ok(
        !override?.disableEffort,
        `${model} should not have disableEffort`,
      )
    }
  })

  it("getModelBetas applies model overrides from config", () => {
    for (const [pattern, override] of Object.entries(config.modelOverrides)) {
      // Use a realistic model ID that matches the pattern
      const modelId = `claude-${pattern}-test`
      const betas = getModelBetas(modelId)
      if (override.exclude) {
        for (const ex of override.exclude) {
          assert.ok(!betas.includes(ex), `${modelId} should exclude: ${ex}`)
        }
      }
      if (override.add) {
        for (const add of override.add) {
          assert.ok(betas.includes(add), `${modelId} should include: ${add}`)
        }
      }
    }
  })

  it("getModelBetas does not auto-add context-1m for any model by default", () => {
    const saved = process.env.ANTHROPIC_ENABLE_1M_CONTEXT
    delete process.env.ANTHROPIC_ENABLE_1M_CONTEXT
    try {
      const models = [
        "claude-sonnet-4-6",
        "claude-opus-4-6",
        "claude-opus-4-7",
        "claude-sonnet-4-5-20250514",
        "claude-opus-4-5-20250514",
        "claude-opus-4-20250514",
        "sonnet",
        "opus",
      ]
      for (const model of models) {
        const betas = getModelBetas(model)
        assert.ok(
          !betas.includes("context-1m-2025-08-07"),
          `${model} should not get 1M beta by default`,
        )
      }
    } finally {
      if (saved !== undefined) process.env.ANTHROPIC_ENABLE_1M_CONTEXT = saved
    }
  })

  it("getModelBetas adds context-1m when ANTHROPIC_ENABLE_1M_CONTEXT=true for 4.6+ models", () => {
    process.env.ANTHROPIC_ENABLE_1M_CONTEXT = "true"
    try {
      const sonnet = getModelBetas("claude-sonnet-4-6")
      assert.ok(
        sonnet.includes("context-1m-2025-08-07"),
        "sonnet 4.6 should get 1M beta when opted in",
      )

      const opus = getModelBetas("claude-opus-4-6")
      assert.ok(
        opus.includes("context-1m-2025-08-07"),
        "opus 4.6 should get 1M beta when opted in",
      )

      const opus47 = getModelBetas("claude-opus-4-7")
      assert.ok(
        opus47.includes("context-1m-2025-08-07"),
        "opus 4.7 should get 1M beta when opted in",
      )

      const opus48 = getModelBetas("claude-opus-4-8")
      assert.ok(
        opus48.includes("context-1m-2025-08-07"),
        "opus 4.8 should get 1M beta when opted in",
      )

      const fable = getModelBetas("claude-fable-5")
      assert.ok(
        fable.includes("context-1m-2025-08-07"),
        "fable 5 should get 1M beta when opted in",
      )

      const mythos = getModelBetas("claude-mythos-5")
      assert.ok(
        mythos.includes("context-1m-2025-08-07"),
        "mythos 5 should get 1M beta when opted in",
      )
    } finally {
      delete process.env.ANTHROPIC_ENABLE_1M_CONTEXT
    }
  })

  it("getModelBetas does not add context-1m with opt-in for pre-4.6 models", () => {
    process.env.ANTHROPIC_ENABLE_1M_CONTEXT = "true"
    try {
      const sonnet45 = getModelBetas("claude-sonnet-4-5-20250514")
      assert.ok(
        !sonnet45.includes("context-1m-2025-08-07"),
        "sonnet 4.5 should not get 1M beta even when opted in",
      )

      const opus45 = getModelBetas("claude-opus-4-5-20250514")
      assert.ok(
        !opus45.includes("context-1m-2025-08-07"),
        "opus 4.5 should not get 1M beta even when opted in",
      )

      const bare = getModelBetas("sonnet")
      assert.ok(
        !bare.includes("context-1m-2025-08-07"),
        "bare alias should not get 1M beta even when opted in",
      )
    } finally {
      delete process.env.ANTHROPIC_ENABLE_1M_CONTEXT
    }
  })

  it("supports1mContext identifies eligible models", () => {
    assert.ok(supports1mContext("claude-sonnet-4-6"), "sonnet 4.6 supports 1M")
    assert.ok(supports1mContext("claude-opus-4-6"), "opus 4.6 supports 1M")
    assert.ok(supports1mContext("claude-opus-4-7"), "opus 4.7 supports 1M")
    assert.ok(supports1mContext("claude-opus-4-8"), "opus 4.8 supports 1M")
    assert.ok(supports1mContext("claude-fable-5"), "fable 5 supports 1M")
    assert.ok(supports1mContext("claude-mythos-5"), "mythos 5 supports 1M")
    assert.ok(
      supports1mContext("claude-mythos-preview"),
      "mythos preview supports 1M",
    )
    assert.ok(
      !supports1mContext("claude-sonnet-4-5-20250514"),
      "sonnet 4.5 does not support 1M",
    )
    assert.ok(
      !supports1mContext("claude-opus-4-20250514"),
      "opus 4 with date suffix does not support 1M",
    )
    assert.ok(!supports1mContext("sonnet"), "bare alias does not support 1M")
    assert.ok(
      !supports1mContext("claude-haiku-4-5"),
      "haiku does not support 1M",
    )
  })

  it("getModelBetas filters out excluded betas when provided", () => {
    const betaToExclude = config.baseBetas[config.baseBetas.length - 1]
    const betaToKeep = config.baseBetas[0]
    const excluded = new Set([betaToExclude])
    const betas = getModelBetas("claude-sonnet-4-6", excluded)

    assert.ok(
      !betas.includes(betaToExclude),
      `excluded beta ${betaToExclude} should be filtered out`,
    )
    assert.ok(
      betas.includes(betaToKeep),
      `non-excluded beta ${betaToKeep} should remain`,
    )
  })

  it("getModelBetas filters out multiple excluded betas", () => {
    process.env.ANTHROPIC_ENABLE_1M_CONTEXT = "true"
    try {
      const excluded = new Set(config.longContextBetas)
      const betas = getModelBetas("claude-sonnet-4-6", excluded)

      for (const ex of config.longContextBetas) {
        assert.ok(
          !betas.includes(ex),
          `excluded beta ${ex} should be filtered out`,
        )
      }
      assert.ok(
        betas.includes(config.baseBetas[0]),
        `non-excluded beta ${config.baseBetas[0]} should remain`,
      )
    } finally {
      delete process.env.ANTHROPIC_ENABLE_1M_CONTEXT
    }
  })

  it("isLongContextError detects the specific error messages", () => {
    assert.ok(
      isLongContextError("Extra usage is required for long context requests"),
      "should detect extra usage error",
    )
    assert.ok(
      isLongContextError(
        "The long context beta is not yet available for this subscription.",
      ),
      "should detect subscription error",
    )
    assert.ok(
      isLongContextError(
        '{"error": {"message": "Extra usage is required for long context requests"}}',
      ),
      "should detect extra usage error in JSON",
    )
    assert.ok(
      isLongContextError(
        '{"error": {"message": "The long context beta is not yet available for this subscription."}}',
      ),
      "should detect subscription error in JSON",
    )
    assert.ok(
      !isLongContextError("Some other error message"),
      "should not match other errors",
    )
    assert.ok(!isLongContextError(""), "should not match empty string")
  })

  it("isLongContextError detects out-of-extra-usage error (Max subscription quota)", () => {
    assert.ok(
      isLongContextError("You're out of extra usage"),
      "should detect out-of-extra-usage error",
    )
    assert.ok(
      isLongContextError(
        "You're out of extra usage. Add more at claude.ai/settings/usage and keep going.",
      ),
      "should detect full out-of-extra-usage message",
    )
    assert.ok(
      isLongContextError(
        '{"error": {"message": "You\'re out of extra usage. Add more at claude.ai/settings/usage and keep going."}}',
      ),
      "should detect out-of-extra-usage error in JSON",
    )
  })

  it("getModelBetas uses ANTHROPIC_BETA_FLAGS when set", () => {
    process.env.ANTHROPIC_BETA_FLAGS = "custom-beta-1,custom-beta-2"
    try {
      const betas = getModelBetas("claude-sonnet-4-6")
      assert.ok(betas.includes("custom-beta-1"), "Expected custom-beta-1")
      assert.ok(betas.includes("custom-beta-2"), "Expected custom-beta-2")
      assert.ok(
        !betas.includes("context-1m-2025-08-07"),
        "context-1m should not be auto-added even with custom flags",
      )
    } finally {
      delete process.env.ANTHROPIC_BETA_FLAGS
    }
  })

  it("getModelBetas adds context-1m with ANTHROPIC_BETA_FLAGS and opt-in combined", () => {
    process.env.ANTHROPIC_BETA_FLAGS = "custom-beta-1"
    process.env.ANTHROPIC_ENABLE_1M_CONTEXT = "true"
    try {
      const betas = getModelBetas("claude-sonnet-4-6")
      assert.ok(betas.includes("custom-beta-1"), "Expected custom beta")
      assert.ok(
        betas.includes("context-1m-2025-08-07"),
        "Expected 1M beta with opt-in",
      )
    } finally {
      delete process.env.ANTHROPIC_BETA_FLAGS
      delete process.env.ANTHROPIC_ENABLE_1M_CONTEXT
    }
  })

  describe("per-model 1M gating (disable1mFor)", () => {
    let savedEnable: string | undefined
    let savedDisable: string | undefined

    beforeEach(() => {
      savedEnable = process.env.ANTHROPIC_ENABLE_1M_CONTEXT
      savedDisable = process.env.ANTHROPIC_DISABLE_1M_FOR
      delete process.env.ANTHROPIC_ENABLE_1M_CONTEXT
      delete process.env.ANTHROPIC_DISABLE_1M_FOR
      resetPluginSettings()
    })

    afterEach(() => {
      if (savedEnable !== undefined) {
        process.env.ANTHROPIC_ENABLE_1M_CONTEXT = savedEnable
      } else {
        delete process.env.ANTHROPIC_ENABLE_1M_CONTEXT
      }
      if (savedDisable !== undefined) {
        process.env.ANTHROPIC_DISABLE_1M_FOR = savedDisable
      } else {
        delete process.env.ANTHROPIC_DISABLE_1M_FOR
      }
      resetPluginSettings()
    })

    it("isModelDisabledFor1m returns false when no disable list", () => {
      assert.equal(isModelDisabledFor1m("claude-sonnet-4-6"), false)
      assert.equal(isModelDisabledFor1m("claude-opus-4-7"), false)
    })

    it("isModelDisabledFor1m matches via case-insensitive substring", () => {
      applyOpencodeConfig({
        agent: { build: { disable1mFor: ["Sonnet"] } },
      })
      assert.equal(isModelDisabledFor1m("claude-sonnet-4-6"), true)
      assert.equal(isModelDisabledFor1m("claude-sonnet-4-5"), true)
      assert.equal(isModelDisabledFor1m("claude-opus-4-7"), false)
      assert.equal(isModelDisabledFor1m("claude-haiku-4-5"), false)
    })

    it("disable1mFor strips 1M beta for Sonnet, keeps for Opus 4.7 + 4.8 + Fable", () => {
      applyOpencodeConfig({
        agent: {
          build: { enable1mContext: true, disable1mFor: ["sonnet"] },
        },
      })

      const sonnet = getModelBetas("claude-sonnet-4-6")
      assert.ok(
        !sonnet.includes("context-1m-2025-08-07"),
        "sonnet 4.6 should NOT get 1M when disable1mFor=['sonnet']",
      )

      const opus47 = getModelBetas("claude-opus-4-7")
      assert.ok(
        opus47.includes("context-1m-2025-08-07"),
        "opus 4.7 should STILL get 1M when only sonnet is disabled",
      )

      const opus48 = getModelBetas("claude-opus-4-8")
      assert.ok(
        opus48.includes("context-1m-2025-08-07"),
        "opus 4.8 should STILL get 1M when only sonnet is disabled",
      )

      const fable = getModelBetas("claude-fable-5")
      assert.ok(
        fable.includes("context-1m-2025-08-07"),
        "fable 5 should STILL get 1M when only sonnet is disabled",
      )
    })

    it("disable1mFor: ['fable'] strips beta for Fable while keeping Opus", () => {
      applyOpencodeConfig({
        agent: {
          build: { enable1mContext: true, disable1mFor: ["fable"] },
        },
      })

      assert.ok(
        !getModelBetas("claude-fable-5").includes("context-1m-2025-08-07"),
        "fable 5 should NOT get 1M when disable1mFor=['fable']",
      )
      assert.ok(
        getModelBetas("claude-opus-4-8").includes("context-1m-2025-08-07"),
        "opus 4.8 should keep 1M",
      )
      assert.ok(
        getModelBetas("claude-mythos-5").includes("context-1m-2025-08-07"),
        "mythos 5 should keep 1M (substring 'fable' does not match 'mythos')",
      )
    })

    it("ANTHROPIC_DISABLE_1M_FOR env var overrides config", () => {
      applyOpencodeConfig({
        agent: {
          build: { enable1mContext: true, disable1mFor: ["haiku"] },
        },
      })
      process.env.ANTHROPIC_DISABLE_1M_FOR = "sonnet"

      const sonnet = getModelBetas("claude-sonnet-4-6")
      assert.ok(
        !sonnet.includes("context-1m-2025-08-07"),
        "env var should disable sonnet 1M (overriding config that disabled haiku)",
      )

      const opus = getModelBetas("claude-opus-4-7")
      assert.ok(
        opus.includes("context-1m-2025-08-07"),
        "opus should keep 1M",
      )
    })

    it("disable1mFor accepts multiple model substrings", () => {
      applyOpencodeConfig({
        agent: {
          build: {
            enable1mContext: true,
            disable1mFor: ["sonnet", "haiku"],
          },
        },
      })

      assert.ok(
        !getModelBetas("claude-sonnet-4-6").includes("context-1m-2025-08-07"),
      )
      assert.ok(
        !getModelBetas("claude-haiku-4-5").includes("context-1m-2025-08-07"),
      )
      assert.ok(
        getModelBetas("claude-opus-4-7").includes("context-1m-2025-08-07"),
      )
    })

    it("disable1mFor has no effect when enable1mContext is false", () => {
      applyOpencodeConfig({
        agent: {
          build: { enable1mContext: false, disable1mFor: ["sonnet"] },
        },
      })

      const opus = getModelBetas("claude-opus-4-7")
      assert.ok(
        !opus.includes("context-1m-2025-08-07"),
        "1M should NOT be added when enable1mContext=false even for Opus",
      )
    })

    it("disable1mFor with exact model id substring", () => {
      applyOpencodeConfig({
        agent: {
          build: {
            enable1mContext: true,
            disable1mFor: ["claude-sonnet-4-6"],
          },
        },
      })

      assert.ok(
        !getModelBetas("claude-sonnet-4-6").includes("context-1m-2025-08-07"),
        "exact sonnet-4-6 should be disabled",
      )
    })
  })
})
