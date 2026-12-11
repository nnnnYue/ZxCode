import { describe, expect, it } from "vitest";
import {
  appSettingsPatchSchema,
  appSettingsSchema,
  migrateLegacyDynamicWorkflowSettings,
  needsLegacyDynamicWorkflowMigration,
} from "../src/validationAppSettings.js";

describe("appSettings：dynamicWorkflowMode", () => {
  it("缺省表示跟随 offer", () => {
    const parsed = appSettingsSchema.parse({});
    expect(parsed.dynamicWorkflowMode).toBeUndefined();
  });

  it("接受三个合法模式", () => {
    for (const mode of ["disabled", "onDemand", "alwaysOn"] as const) {
      expect(appSettingsSchema.parse({ dynamicWorkflowMode: mode }).dynamicWorkflowMode).toBe(mode);
      expect(appSettingsPatchSchema.parse({ dynamicWorkflowMode: mode }).dynamicWorkflowMode).toBe(
        mode,
      );
    }
  });

  it("存量文件的非法值按跟随 offer 处理", () => {
    expect(
      appSettingsSchema.parse({ dynamicWorkflowMode: "bogus" }).dynamicWorkflowMode,
    ).toBeUndefined();
  });

  it("patch 接受空串哨兵（删除选择）并拒绝未知模式", () => {
    expect(appSettingsPatchSchema.parse({ dynamicWorkflowMode: "" }).dynamicWorkflowMode).toBe("");
    expect(() => appSettingsPatchSchema.parse({ dynamicWorkflowMode: "bogus" })).toThrow();
  });

  it("旧 experimental 布尔已从 AppSettings 移除", () => {
    const parsed = appSettingsSchema.parse({
      dynamicWorkflowEnabled: true,
      dynamicWorkflowMode: "onDemand",
    });
    expect(parsed.dynamicWorkflowMode).toBe("onDemand");
    expect(parsed).not.toHaveProperty("dynamicWorkflowEnabled");
  });
});

describe("旧 dynamicWorkflowEnabled 迁移", () => {
  it("旧开关开启且没有模式时迁移为 alwaysOn", () => {
    expect(migrateLegacyDynamicWorkflowSettings({ dynamicWorkflowEnabled: true })).toEqual({
      dynamicWorkflowMode: "alwaysOn",
    });
  });

  it("旧开关关闭时只删除旧键", () => {
    expect(migrateLegacyDynamicWorkflowSettings({ dynamicWorkflowEnabled: false })).toEqual({});
  });

  it("已有合法模式时保留用户选择", () => {
    expect(
      migrateLegacyDynamicWorkflowSettings({
        dynamicWorkflowEnabled: true,
        dynamicWorkflowMode: "onDemand",
      }),
    ).toEqual({ dynamicWorkflowMode: "onDemand" });
  });

  it("没有旧键时原样返回（幂等）", () => {
    const value = { dynamicWorkflowMode: "disabled" };
    expect(migrateLegacyDynamicWorkflowSettings(value)).toBe(value);
    expect(needsLegacyDynamicWorkflowMigration(value)).toBe(false);
  });

  it("非对象输入不误判", () => {
    for (const value of [null, undefined, "alwaysOn", 42, []]) {
      expect(needsLegacyDynamicWorkflowMigration(value)).toBe(false);
      expect(migrateLegacyDynamicWorkflowSettings(value)).toBe(value);
    }
  });
});
