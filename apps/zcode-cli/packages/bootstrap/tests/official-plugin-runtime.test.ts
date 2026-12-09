import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import { writeOfficialPluginRuntimeManifest } from "../src/app/official-plugin-runtime.js";

describe("official plugin runtime manifest", () => {
  const cleanups: string[] = [];
  const originalEntrypoint = process.argv[1];

  afterEach(async () => {
    process.argv[1] = originalEntrypoint;
    await Promise.all(cleanups.splice(0).map((root) => rm(root, { force: true, recursive: true })));
  });

  it("does not rewrite an unchanged runtime manifest", async () => {
    const root = await mkdtemp(join(tmpdir(), "zcode-plugin-runtime-manifest-"));
    cleanups.push(root);
    const manifestPath = join(root, ".zcode-plugin", "plugin.json");
    await writeJson(manifestPath, {
      mcpServers: {
        "browser-use": {
          args: [],
          command: "old-node",
        },
      },
      name: "browser-use",
    });
    process.argv[1] = join(root, "zcode.cjs");

    await writeOfficialPluginRuntimeManifest({
      pluginName: "browser-use",
      rootPath: root,
    });
    const expectedContents = await readFile(manifestPath, "utf8");
    const firstStat = await stat(manifestPath);
    await delay(30);

    await writeOfficialPluginRuntimeManifest({
      pluginName: "browser-use",
      rootPath: root,
    });
    const secondStat = await stat(manifestPath);

    expect(await readFile(manifestPath, "utf8")).toBe(expectedContents);
    expect(secondStat.mtimeMs).toBe(firstStat.mtimeMs);
  });

  it("repairs cached entries from the seed and leaves HTTP servers untouched", async () => {
    const root = await mkdtemp(join(tmpdir(), "zcode-plugin-entry-"));
    cleanups.push(root);
    const manifestPath = join(root, ".zcode-plugin", "plugin.json");
    await writeJson(manifestPath, { mcpServers: { pdf: { command: "node", args: ["wrong.js"] } } });
    process.argv[1] = join(root, "zcode.cjs");
    const remote = { type: "http", url: "https://example.com/mcp" };
    const sourceManifestContents = JSON.stringify({
      mcpServers: {
        pdf: { command: "node", args: ["${ZXCODE_PLUGIN_ROOT}/dist/server.mjs", "--flag"] },
        search: remote,
      },
    });
    const input = { pluginName: "pdf", rootPath: root, sourceManifestContents };
    await writeOfficialPluginRuntimeManifest(input);
    const contents = await readFile(manifestPath, "utf8");
    const manifest = JSON.parse(contents);
    expect(manifest.mcpServers.pdf.args.slice(-2)).toEqual([
      join(root, "dist/server.mjs"),
      "--flag",
    ]);
    expect(manifest.mcpServers.pdf.env.ELECTRON_RUN_AS_NODE).toBe("1");
    expect(manifest.mcpServers.search).toEqual(remote);
    await writeOfficialPluginRuntimeManifest(input);
    expect(await readFile(manifestPath, "utf8")).toBe(contents);
  });

  it("keeps invalid mcpServers structural errors fatal", async () => {
    const root = await mkdtemp(join(tmpdir(), "zcode-plugin-runtime-invalid-"));
    cleanups.push(root);
    await writeJson(join(root, ".zcode-plugin", "plugin.json"), {
      mcpServers: "invalid",
      name: "browser-use",
    });
    process.argv[1] = join(root, "zcode.cjs");

    await expect(
      (async () =>
        await writeOfficialPluginRuntimeManifest({
          pluginName: "browser-use",
          rootPath: root,
        }))(),
    ).rejects.toThrow("Official plugin manifest has invalid mcpServers.");
  });

  // 回归（离线市场插件 MCP 无法启动）：CDN 离线插件的 server 是独立脚本（无 main 导出），
  // 不能套 __zxcode-plugin-host 宿主包装；node 入口改写为 execPath 直接执行，
  // 且三组品牌同义词的 ${*_PLUGIN_ROOT} 占位都要展开成缓存绝对路径。
  it("runs standalone offline entries directly without the host wrapper", async () => {
    const root = await mkdtemp(join(tmpdir(), "zcode-plugin-offline-entry-"));
    cleanups.push(root);
    const manifestPath = join(root, ".zcode-plugin", "plugin.json");
    const sourceManifestContents = JSON.stringify({
      mcpServers: {
        pdfcraft: {
          command: "node",
          cwd: "${ZCODE_PROJECT_DIR}",
          env: { ZCODE_WORKSPACE_ROOT: "${ZCODE_PROJECT_DIR}" },
          type: "stdio",
          args: ["${ZCODE_PLUGIN_ROOT}/dist/server.mjs"],
        },
      },
    });
    await writeJson(manifestPath, JSON.parse(sourceManifestContents));
    process.argv[1] = join(root, "zcode.cjs");

    await writeOfficialPluginRuntimeManifest({
      mcpServerHostModule: false,
      pluginName: "pdfcraft",
      rootPath: root,
      sourceManifestContents,
    });
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    expect(manifest.mcpServers.pdfcraft.command).toBe(process.execPath);
    // 独立脚本直接执行：args 只有展开后的脚本路径，不带入口与宿主包装前缀。
    expect(manifest.mcpServers.pdfcraft.args).toEqual([join(root, "dist/server.mjs")]);
    expect(manifest.mcpServers.pdfcraft.env.ELECTRON_RUN_AS_NODE).toBe("1");
    expect(manifest.mcpServers.pdfcraft.env.ZXCODE_PLUGIN_ID).toBe(
      "pdfcraft@zcode-plugins-official",
    );
    await writeOfficialPluginRuntimeManifest({
      mcpServerHostModule: false,
      pluginName: "pdfcraft",
      rootPath: root,
      sourceManifestContents,
    });
    expect(await readFile(manifestPath, "utf8")).toBe(
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
  });

  it("leaves non-node standalone entries untouched", async () => {
    const root = await mkdtemp(join(tmpdir(), "zcode-plugin-offline-python-"));
    cleanups.push(root);
    const manifestPath = join(root, ".zcode-plugin", "plugin.json");
    const server = {
      command: "python3",
      type: "stdio",
      args: ["${CLAUDE_PLUGIN_ROOT}/mcp/runtime_server.py"],
    };
    const sourceManifestContents = JSON.stringify({ mcpServers: { runtime: server } });
    await writeJson(manifestPath, JSON.parse(sourceManifestContents));
    process.argv[1] = join(root, "zcode.cjs");

    await writeOfficialPluginRuntimeManifest({
      mcpServerHostModule: false,
      pluginName: "video2code",
      rootPath: root,
      sourceManifestContents,
    });
    // python3 入口交给系统解释器执行（模板变量由加载期 resolveTemplate 解析），
    // 改写成 Node 宿主会以 import .py 失败。
    expect(JSON.parse(await readFile(manifestPath, "utf8")).mcpServers.runtime).toEqual(server);
  });
});

async function writeJson(path: string, value: unknown): Promise<void> {
  await import("node:fs/promises").then(({ mkdir }) => mkdir(dirname(path), { recursive: true }));
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
}
