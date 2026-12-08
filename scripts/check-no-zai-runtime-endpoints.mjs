#!/usr/bin/env node
// 上游同步回潜门禁（见 specs/upstream-sync-policy.md「状态所有者与接口」）。
// 目的：每次从 zai-org/ZCode 合并后，防止 REMOVALS.md 已剔除的 z.ai 平台链路
// 借上游改动重新回到运行时代码。只扫描源码，不扫描构建产物与文档。
//
// 允许清单（产品保留项，见 REMOVALS.md「保留说明」与 specs/upstream-sync-policy.md）：
// - 模型 Provider 端点（api.z.ai / open.bigmodel.cn）随内置 provider 配置保留，不扫描；
// - cdn-zcode.z.ai（远程资源与插件市场 CDN）为保留项；
// - zcode.z.ai 仅允许出现在下列文件（默认常量、测试、记录性注释、构建脚本）。
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const SCAN_ROOTS = ["packages", "apps", "scripts", "config"];
// fork：补上 .json（§八 provider 配置回潜通道）与 packages/android 的 .kt/.kts/.xml
// （远控壳基线休眠目录，上游演进 Android 时曾带 zcode.z.ai 平台端点）。
const SCAN_EXTENSIONS = new Set([".ts", ".tsx", ".mjs", ".js", ".cjs", ".json", ".kt", ".kts", ".xml"]);
const SKIP_DIR_NAMES = new Set([
  "node_modules",
  "dist",
  "out",
  "dist-types",
  "bundled-agents",
  "win-unpacked",
  "mock-cdn",
  ".turbo",
  "coverage",
  "test-results",
  // 桌面 E2E 的本地构建缓存与隔离 HOME/工件目录，属构建产物，不在源码扫描范围。
  ".e2e-cache",
  ".e2e-home",
  ".e2e-artifacts",
  ".e2e-network-capture",
]);

// 测试文件断言 URL 字面量但不发起网络调用，统一排除（fork+上游 3.16 测试量大增）。
const TEST_FILE_RE = /(?:\.test\.tsx?|\.test\.mjs|\.spec\.tsx?)$/u;

// JSON 文件按文件名豁免：依赖清单由依赖合规（licenses/inventory）另行把关，
// 不在端点哨兵的扫描范围。
const JSON_BASENAME_EXCLUSIONS = new Set([
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "pnpm-lock.json",
]);

// 记录性数据文件：内容是对上游文件路径/哈希的快照，含已删符号的名字属正常记录，
// 不参与哨兵判断（与 TEST_FILE_RE 同级的豁免机制）。
const RECORD_ONLY_FILES = new Set([
  "scripts/architecture/upstream-snapshot.json",
]);

// zcode.z.ai 平台 origin 的合法落点（相对仓库根）。新增合法落点必须先更新本清单与 spec。
const ZCODE_ORIGIN_ALLOWED_FILES = new Set([
  "packages/shared/src/zcodeEndpoint.ts", // 默认 origin 常量，仅用于身份标识与 URL 重写
  "packages/shared/test/zcode-source-headers.test.ts", // 模型请求 Referer 测试
  "packages/shared/test/pluginMarketplaces.test.ts", // 插件市场 CDN（cdn-zcode.z.ai）保留项的来源 fixture
  "packages/web/src/communityUrl.ts", // 注释记录：原 /api/v1/client/configs 拉取链路已删
  "packages/desktop/src/main/remoteCdn.ts", // cdn-zcode.z.ai 子串，CDN 保留项
  "packages/desktop/src/preinstalled-tools/catalog.ts", // 预装工具官方默认 CDN 基址（cdn-zcode.z.ai 保留项）
  "packages/desktop/test/e2e/helpers/plugin-cdn-zip-marketplace.ts", // E2E fixture：插件市场 CDN（cdn-zcode.z.ai）zip 清单地址
  "packages/desktop/scripts/ensure-e2e-desktop-build.mjs", // 注释记录：ZXCODE_BASE_URL 默认值会编译进 main/host 包
  "scripts/update-builtin-provider-config.mjs", // 构建脚本默认基址
  "scripts/fetch-official-marketplace.mjs", // 插件市场 CDN 保留项（cdn-zcode.z.ai）
  "packages/desktop/electron-builder.config.js", // 打包 homepage 元数据
  "scripts/check-no-zai-runtime-endpoints.mjs", // 本脚本自身的模式与注释
  // fork：JSON / Android 扫描面扩展后的基线存量豁免（只防新增，见 REMOVALS.md 保留说明）。
  "packages/desktop/resources/official-marketplace/manifest.json", // 插件市场 CDN（cdn-zcode.z.ai）保留项的离线清单
  "scripts/architecture/upstream-snapshot.json", // 上游文件哈希快照（记录性数据，非代码）
  "config/provider/zcode-builtin.test.json", // 基线既有 provider 合同测试 fixture（zcode.z.ai 计划网关 URL，仅测试解析）
  "packages/android/app/build.gradle.kts", // 远控壳默认 URL（基线休眠目录存量）
  "packages/android/app/src/main/AndroidManifest.xml", // deep link host（基线存量）
  "packages/android/app/src/main/res/values/strings.xml", // 远控 URL placeholder（基线存量）
  "packages/android/app/src/main/res/values-zh-rCN/strings.xml", // 同上（中文资源）
  "packages/android/app/src/main/java/com/example/zcode_mobile/remote/RemoteControlUrlPolicy.kt", // URL policy 白名单（基线存量）
]);

// REMOVALS.md 已剔除链路的哨兵符号：任何回潜都应直接失败。
const SENTINEL_PATTERNS = [
  { pattern: /@arms\/rum/u, label: "ARMS RUM 遥测（已移除）" },
  { pattern: /electron-updater/u, label: "自动更新链路（已移除）" },
  { pattern: /\/event\/report/u, label: "通用事件上报端点（已移除）" },
  { pattern: /bigmodel-oauth/u, label: "BigModel OAuth 登录（已移除）" },
  { pattern: /official-coding-plan-gateway/u, label: "Coding Plan 网关改写（已移除）" },
  { pattern: /useOnboardingTelemetry/u, label: "引导遥测（已移除）" },
  { pattern: /officialMarketplaceAutoRefresh/u, label: "插件市场在线刷新（已移除）" },
];
const ZCODE_ORIGIN_PATTERN = /zcode\.z\.ai/u;

async function* walk(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIR_NAMES.has(entry.name)) continue;
      yield* walk(fullPath);
      continue;
    }
    if (!SCAN_EXTENSIONS.has(path.extname(entry.name))) continue;
    yield fullPath;
  }
}

async function fileExists(filePath) {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

const violations = [];
const repoRoot = process.cwd();

for (const root of SCAN_ROOTS) {
  const rootDir = path.join(repoRoot, root);
  if (!(await fileExists(rootDir))) continue;
  for await (const filePath of walk(rootDir)) {
    const relativePath = path.relative(repoRoot, filePath).split(path.sep).join("/");
    if (relativePath === "scripts/check-no-zai-runtime-endpoints.mjs") continue;
    if (
      path.extname(relativePath) === ".json" &&
      JSON_BASENAME_EXCLUSIONS.has(path.basename(relativePath))
    ) {
      continue;
    }
    let content;
    try {
      content = await readFile(filePath, "utf8");
    } catch {
      continue;
    }
    const lines = content.split("\n");
    const checkLine = (lineIndex, pattern, label) => {
      if (pattern.test(lines[lineIndex])) {
        violations.push(
          `${relativePath}:${lineIndex + 1}: ${label}\n    ${lines[lineIndex].trim().slice(0, 160)}`,
        );
      }
    };
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      if (RECORD_ONLY_FILES.has(relativePath)) continue;
      if (ZCODE_ORIGIN_PATTERN.test(lines[lineIndex])) {
        if (TEST_FILE_RE.test(relativePath)) continue;
        if (!ZCODE_ORIGIN_ALLOWED_FILES.has(relativePath)) {
          checkLine(
            lineIndex,
            ZCODE_ORIGIN_PATTERN,
            "zcode.z.ai 平台端点字面量（须先更新允许清单与 spec）",
          );
        }
        continue;
      }
      for (const { pattern, label } of SENTINEL_PATTERNS) {
        checkLine(lineIndex, pattern, label);
      }
    }
  }
}

if (violations.length > 0) {
  console.error(`[check-no-zai-runtime-endpoints] 发现 ${violations.length} 处回潜：\n`);
  for (const violation of violations) {
    console.error(`  - ${violation}`);
  }
  console.error(
    "\n处置判据见 REMOVALS.md 与 specs/upstream-sync-policy.md：属 REMOVALS 领域的维持剔除；\n确属新保留项的，先更新本脚本的允许清单并同步 spec。",
  );
  process.exit(1);
}

console.log("[check-no-zai-runtime-endpoints] OK：无 z.ai 平台链路回潜");
