import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { compileModelOptionMaps } from "@zcode/model-option-map";
import {
  ModelConfig,
  ModelOptionSpecsConfig,
  validateModelSelectionOptions,
} from "@zcode/provider";
import { NodeZCodeBuiltinProviderConfigSource } from "../src/index.js";

const source = new NodeZCodeBuiltinProviderConfigSource({
  bundledFilePath: fileURLToPath(
    new URL("../../../config/provider/zxcode-builtin.json", import.meta.url),
  ),
  watch: false,
});
let snapshot: Awaited<ReturnType<typeof source.read>>;
type Rule = {
  modelMatch: string;
  apiTypeMatch: string;
  baseUrlMatch?: string;
  config: { optionSpecs?: { reasoningLevel?: { map?: string } } };
};
let rules: Record<string, Rule[]>;
beforeAll(async () => {
  snapshot = await source.read();
  rules = JSON.parse(
    await readFile(
      new URL("../../../config/provider/zxcode-builtin.json", import.meta.url),
      "utf8",
    ),
  ).config.modelConfigRules;
});
afterAll(() => source.dispose());

// Todo95 专用 Map 基线（reasoning-map-before-todo95.json）已随上游 v3.16+ 同步退役：
// 当前配置仅存 5/58 条历史规则身份，其余被 v4.2.0 清洗与新型号规则取代，
// 基线等价与「不遗漏」断言失去对照物，随上游处置一并移除；
// 关闭档位改名迁移由 reasoning-level-migration.test.ts 承接，
// 新型号档位与请求映射由 zcode-builtin-integrity / opencode-go / mimo-templates 等用例覆盖。

describe("Todo95 API Schema 兜底", () => {
  for (const apiType of [
    "anthropic-messages",
    "openai-chat-completions",
    "openai-responses",
  ] as const) {
    it(`${apiType} 未知模型仅加档位即可继承 Map，Personal Map 保持权威`, () => {
      const original = snapshot.models.resolve({
        providerId: "unknown",
        modelId: "future-unknown-model",
        apiType,
        baseUrl: "https://example.test/v1",
      });
      expect(original.optionSpecs!.reasoningLevel!.values).toEqual(["disabled", "enabled"]);
      const configured = original.overlay(
        new ModelConfig({
          optionSpecs: new ModelOptionSpecsConfig({
            reasoningLevel: {
              values: [
                "disabled",
                "enabled",
                "low",
                "high",
                "max",
                ...(apiType === "anthropic-messages" ? [] : ["none"]),
              ],
            },
          }),
        }),
      );
      expect(configured.validateComplete()).toEqual([]);
      const selectionModel = {
        config: {
          optionSpecs: {
            reasoningLevel: { values: configured.optionSpecs!.reasoningLevel!.values! },
          },
        },
      };
      expect(
        validateModelSelectionOptions(selectionModel, {
          providerId: "unknown",
          modelId: "future-unknown-model",
          options: { reasoningLevel: "not-declared" },
        }),
      ).toMatchObject({ ok: false, code: "reasoning-level-not-supported" });
      const apply = (config: ModelConfig, reasoningLevel: string) =>
        compileModelOptionMaps({
          reasoningLevel: { map: config.optionSpecs!.reasoningLevel!.map! },
          maxOutputTokens: { map: config.optionSpecs!.maxOutputTokens!.map! },
        }).apply(
          { model: "future-unknown-model", messages: [] },
          { reasoningLevel, maxOutputTokens: 32000 },
        );
      for (const level of configured.optionSpecs!.reasoningLevel!.values!) {
        const effort = level === "disabled" ? "none" : level === "enabled" ? "high" : level;
        const disabled = level === "disabled" || level === "none";
        const expected =
          apiType === "anthropic-messages"
            ? level === "disabled"
              ? { thinking: { type: "disabled" } }
              : { thinking: { type: "adaptive" }, output_config: { effort } }
            : apiType === "openai-responses"
              ? { reasoning: { effort } }
              : {
                  thinking: { type: disabled ? "disabled" : "enabled" },
                  enable_thinking: !disabled,
                  reasoning_effort: effort,
                  reasoning: { effort },
                };
        const outputField =
          apiType === "anthropic-messages"
            ? "max_tokens"
            : apiType === "openai-responses"
              ? "max_output_tokens"
              : "max_completion_tokens";
        expect(apply(configured, level)).toEqual({
          model: "future-unknown-model",
          messages: [],
          ...expected,
          [outputField]: 32000,
        });
      }
      const custom = configured.overlay(
        new ModelConfig({
          optionSpecs: new ModelOptionSpecsConfig({
            reasoningLevel: { map: '{"custom_effort":reasoningLevel}' },
          }),
        }),
      );
      const request = apply(custom, "high");
      expect(request.custom_effort).toBe("high");
      expect(request).not.toHaveProperty("thinking");
      expect(request).not.toHaveProperty("reasoning");
      expect(original.optionSpecs!.reasoningLevel!.values).toEqual(["disabled", "enabled"]);
    });
  }
});

describe("Todo138 Model 层兜底与专用档位", () => {
  it("没有 API 信息也有 Model 两档；API 通用规则不声明档位", () => {
    const result = snapshot.models.resolve({
      providerId: "unknown",
      modelId: "future-unknown-model",
    });
    expect(result.optionSpecs!.reasoningLevel!.values).toEqual(["disabled", "enabled"]);
    expect(result.optionSpecs!.reasoningLevel!.map).toBe("{}");
    for (const rule of rules.modelApiRules!.filter((rule) => rule.modelMatch === ".*")) {
      expect(rule.config.optionSpecs?.reasoningLevel).not.toHaveProperty("values");
    }
  });
  it.each([
    ["gpt-5.4", ["none", "low", "medium", "high", "xhigh"]],
    ["GLM-5.3", ["low", "high", "max"]],
  ])("%s 专用档位在三种 API 下保持", (modelId, values) => {
    for (const apiType of [
      "anthropic-messages",
      "openai-chat-completions",
      "openai-responses",
    ] as const) {
      expect(
        snapshot.models.resolve({
          providerId: "unknown",
          modelId,
          apiType,
          baseUrl: "https://example.test/v1",
        }).optionSpecs!.reasoningLevel!.values,
      ).toEqual(values);
    }
  });
});
