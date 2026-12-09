import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import type { PluginDiagnostic, PluginManifest } from "@zcode/contracts";
import { resolvePluginMcpServers } from "../src/plugins/mcp.js";
import type { LoadedPlugin } from "../src/plugins/types.js";

// 回归（离线市场插件 MCP 无法启动）：上游官方市场插件（pdfcraft 等）使用 ZCODE_ 前缀
// 模板变量。修复前 resolveTemplate 只认 ZXCODE_/CLAUDE_ 两组，env 中的 ${ZCODE_PROJECT_DIR}
// 落到普通环境变量解析并抛 plugin_variable_missing，整条 MCP 在发现期被丢弃；
// args/cwd 中的占位则原样残留，子进程路径不存在。
describe("plugin MCP template variables", () => {
  it("expands upstream ZCODE_-prefixed variables like the ZXCODE_/CLAUDE_ synonyms", () => {
    const rootPath = "/plugins/pdfcraft/0.2.4";
    const workingDirectory = "/workspaces/demo";
    const loaded: LoadedPlugin = {
      id: "pdfcraft@zcode-plugins-official",
      manifest: { name: "pdfcraft" } as PluginManifest,
      manifestPath: join(rootPath, ".zcode-plugin", "plugin.json"),
      marketplace: "zcode-plugins-official",
      rootPath,
      source: "official",
    };
    const diagnostics: PluginDiagnostic[] = [];
    const servers = resolvePluginMcpServers({
      dataPath: "/plugin-data/pdfcraft",
      definitions: {
        pdfcraft: {
          command: "node",
          cwd: "${ZCODE_PROJECT_DIR}",
          env: {
            ZCODE_WORKSPACE_ROOT: "${ZCODE_PROJECT_DIR}",
            ZCODE_DATA: "${ZCODE_PLUGIN_DATA}",
          },
          type: "stdio",
          args: ["${ZCODE_PLUGIN_ROOT}/dist/server.mjs"],
        },
      },
      diagnostics,
      env: {},
      loaded,
      options: {},
      workingDirectory,
    });

    expect(diagnostics).toEqual([]);
    expect(servers["plugin:pdfcraft:pdfcraft"]).toMatchObject({
      command: "node",
      cwd: workingDirectory,
      env: {
        ZCODE_WORKSPACE_ROOT: workingDirectory,
        ZCODE_DATA: "/plugin-data/pdfcraft",
      },
      type: "stdio",
      args: [join(rootPath, "dist/server.mjs")],
    });
  });
});
