import { describe, expect, it } from "vitest";
import {
  DEFAULT_DYNAMIC_WORKFLOW_MODE,
  ZXCODE_DYNAMIC_WORKFLOW_MODE_ENV,
  applyDynamicWorkflowUserMode,
  createDynamicWorkflowClientConfig,
  isDynamicWorkflowModeEnabled,
  normalizeDynamicWorkflowMode,
  readDynamicWorkflowOfferedMode,
  resolveDynamicWorkflowClientConfig,
} from "../src/dynamic-workflow-feature.js";

describe("dynamic workflow offer", () => {
  it("normalizeDynamicWorkflowMode 只接受三态合法值", () => {
    expect(normalizeDynamicWorkflowMode("disabled")).toBe("disabled");
    expect(normalizeDynamicWorkflowMode(" onDemand ")).toBe("onDemand");
    expect(normalizeDynamicWorkflowMode("alwaysOn")).toBe("alwaysOn");
    for (const value of ["true", "", undefined, 42]) {
      expect(normalizeDynamicWorkflowMode(value)).toBeUndefined();
    }
  });

  it("isDynamicWorkflowModeEnabled 折叠为布尔开关", () => {
    expect(isDynamicWorkflowModeEnabled("disabled")).toBe(false);
    expect(isDynamicWorkflowModeEnabled("onDemand")).toBe(true);
    expect(isDynamicWorkflowModeEnabled("alwaysOn")).toBe(true);
  });

  it("无远端、无 env 时 offer 为 disabled", () => {
    expect(DEFAULT_DYNAMIC_WORKFLOW_MODE).toBe("disabled");
    expect(resolveDynamicWorkflowClientConfig({ remote: undefined })).toEqual({
      mode: "disabled",
      enabled: false,
      source: "default",
      offeredMode: "disabled",
    });
  });

  it("本地 env 覆盖优先于远端", () => {
    expect(
      resolveDynamicWorkflowClientConfig({
        remote: { mode: "disabled" },
        env: { [ZXCODE_DYNAMIC_WORKFLOW_MODE_ENV]: "alwaysOn" },
      }),
    ).toEqual({
      mode: "alwaysOn",
      enabled: true,
      source: "override",
      offeredMode: "alwaysOn",
    });
  });

  it("用户选择永远压过 offer，disabled 也能打开", () => {
    const offer = createDynamicWorkflowClientConfig("disabled", "default");
    expect(applyDynamicWorkflowUserMode(offer, "alwaysOn")).toEqual({
      mode: "alwaysOn",
      enabled: true,
      source: "default",
      offeredMode: "disabled",
      userMode: "alwaysOn",
    });
    expect(applyDynamicWorkflowUserMode(offer, "disabled")).toEqual({
      mode: "disabled",
      enabled: false,
      source: "default",
      offeredMode: "disabled",
      userMode: "disabled",
    });
  });

  it("非法用户选择回落跟随 offer", () => {
    const offer = createDynamicWorkflowClientConfig("onDemand", "override");
    expect(applyDynamicWorkflowUserMode(offer, "bogus")).toEqual(offer);
  });

  it("readDynamicWorkflowOfferedMode 把 disabled 也视为可读默认值", () => {
    expect(
      readDynamicWorkflowOfferedMode(createDynamicWorkflowClientConfig("disabled", "default")),
    ).toBe("disabled");
    expect(
      readDynamicWorkflowOfferedMode(createDynamicWorkflowClientConfig("alwaysOn", "override")),
    ).toBe("alwaysOn");
  });
});
