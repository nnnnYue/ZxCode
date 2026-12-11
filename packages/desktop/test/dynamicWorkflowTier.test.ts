// 动态工作流本地 offer 的构建档位：对齐上游 4.2.0（dev 覆盖 / preview alwaysOn / production 不写）。
import { expect, it } from "vitest";
import { resolveDynamicWorkflowModeHostEnv } from "../src/main/desktopDynamicWorkflowTier.js";

const ENV_KEY = "ZXCODE_DYNAMIC_WORKFLOW_MODE";

it("dev：shell 合法覆盖优先，透传不改动", () => {
  for (const mode of ["alwaysOn", "onDemand", "disabled"]) {
    expect(
      resolveDynamicWorkflowModeHostEnv({
        inheritedValue: mode,
        isPackaged: false,
        isPreview: false,
      }),
    ).toEqual({ [ENV_KEY]: mode });
  }
});

it("dev：无覆盖或非法覆盖都不写", () => {
  for (const inheritedValue of [undefined, "bogus"]) {
    expect(
      resolveDynamicWorkflowModeHostEnv({
        inheritedValue,
        isPackaged: false,
        isPreview: false,
      }),
    ).toEqual({});
  }
});

it("preview：固定 alwaysOn，忽略 shell", () => {
  expect(
    resolveDynamicWorkflowModeHostEnv({
      inheritedValue: "disabled",
      isPackaged: true,
      isPreview: true,
    }),
  ).toEqual({ [ENV_KEY]: "alwaysOn" });
});

it("production：不写，继承值由调用方删除", () => {
  expect(
    resolveDynamicWorkflowModeHostEnv({
      inheritedValue: "alwaysOn",
      isPackaged: true,
      isPreview: false,
    }),
  ).toEqual({});
});
