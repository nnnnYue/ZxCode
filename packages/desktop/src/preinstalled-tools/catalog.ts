import { readFile } from "node:fs/promises";
import {
  resolvePreinstalledToolsCatalog,
  type PreinstalledToolConfiguration,
} from "@zcode/shared/preinstalled-tools";
import preinstalledToolCatalog from "@desktop/preinstalled-tools/catalog.json" with { type: "json" };

declare const __ZCODE_PREINSTALL_TEST_BUILD__: boolean;

const PREINSTALLED_TOOLS_CDN_BASE_URL_ENV = "ZXCODE_PREINSTALLED_TOOLS_CDN_BASE_URL";
/** 官方默认基址；发布端把归档放在每个基址下的同一路径（见 docs/preinstalled-tools/README.md）。 */
export const DEFAULT_PREINSTALLED_TOOLS_CDN_BASE_URL =
  "https://cdn-zcode.z.ai/zcode/preinstalled-tools";

/**
 * 未设置覆盖变量时使用官方默认基址；显式设置（含空串）按逗号拆分、trim、滤空，
 * 空串即禁用下载。候选按书写顺序尝试，重复基址由装配层去重。
 */
export function resolvePreinstalledToolsCdnBaseUrls(override: string | undefined): string[] {
  if (override === undefined) return [DEFAULT_PREINSTALLED_TOOLS_CDN_BASE_URL];
  return override
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

/**
 * Main 只装配构建配置；Host 无需等待本次读取或工具初始化。
 * 返回 null 表示清单不可用：工具归属未知，预装进程不得按 catalog 回收任何入口或目录。
 * 修复原因：此前任何装配失败都在 Main 变成空列表，预装进程把它当作全部工具移出 catalog，
 * 撤销入口并删除已安装资源（含 Python 附加区）。
 */
export async function loadPreinstalledToolsCatalog(logger: {
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}): Promise<PreinstalledToolConfiguration[] | null> {
  try {
    const catalog: unknown =
      __ZCODE_PREINSTALL_TEST_BUILD__ && process.env.ZCODE_E2E_PREINSTALLED_TOOLS_CATALOG
        ? JSON.parse(await readFile(process.env.ZCODE_E2E_PREINSTALLED_TOOLS_CATALOG, "utf8"))
        : preinstalledToolCatalog;
    const cdnBaseUrls = resolvePreinstalledToolsCdnBaseUrls(
      process.env[PREINSTALLED_TOOLS_CDN_BASE_URL_ENV],
    );
    const { tools, downloadBaseUrlsError } = resolvePreinstalledToolsCatalog(
      catalog,
      process.platform,
      process.arch,
      cdnBaseUrls,
    );
    if (downloadBaseUrlsError) {
      // 显式禁用（空串）是预期状态，降级为 warn；显式配置非法才按错误记录。
      if (cdnBaseUrls.length === 0) {
        logger.warn(
          `[preinstalled-tools] ${PREINSTALLED_TOOLS_CDN_BASE_URL_ENV} 已禁用，预装工具不下发下载目标`,
        );
      } else {
        logger.error(
          `[preinstalled-tools] invalid ${PREINSTALLED_TOOLS_CDN_BASE_URL_ENV}; all tools have no target`,
          downloadBaseUrlsError,
        );
      }
    }
    return tools;
  } catch (error) {
    logger.error("[preinstalled-tools] invalid static target configuration", error);
    return null;
  }
}
