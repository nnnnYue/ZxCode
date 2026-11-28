import { describe, expect, it } from "vitest";
import {
  DEFAULT_PREINSTALLED_TOOLS_CDN_BASE_URL,
  resolvePreinstalledToolsCdnBaseUrls,
} from "@desktop/preinstalled-tools/catalog.js";

describe("预装工具下载基址解析", () => {
  it("未设置覆盖变量时使用官方默认基址", () => {
    expect(resolvePreinstalledToolsCdnBaseUrls(undefined)).toEqual([
      DEFAULT_PREINSTALLED_TOOLS_CDN_BASE_URL,
    ]);
    expect(DEFAULT_PREINSTALLED_TOOLS_CDN_BASE_URL).toBe(
      "https://cdn-zcode.z.ai/zcode/preinstalled-tools",
    );
  });

  it("显式空串禁用下载", () => {
    expect(resolvePreinstalledToolsCdnBaseUrls("")).toEqual([]);
    expect(resolvePreinstalledToolsCdnBaseUrls("  ")).toEqual([]);
  });

  it("覆盖候选按书写顺序拆分、trim 并滤空", () => {
    expect(resolvePreinstalledToolsCdnBaseUrls(" https://a.example/x , https://b.example/y ,,"))
      .toEqual(["https://a.example/x", "https://b.example/y"]);
  });
});
