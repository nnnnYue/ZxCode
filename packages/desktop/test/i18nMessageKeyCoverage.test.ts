import { expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const uiSrcDir = join(repoRoot, "packages/ui/src");
const localesDir = join(uiSrcDir, "i18n/locales");

function listUiSourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    // locale 定义自身是数据源不是消费方；测试文件不是 UI 面。
    if (dir === uiSrcDir && name === "i18n") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      listUiSourceFiles(path, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec)\./.test(name)) {
      out.push(path);
    }
  }
  return out;
}

function extractLocaleKeys(locale: string): Set<string> {
  const text = readFileSync(join(localesDir, `${locale}.ts`), "utf8");
  return new Set([...text.matchAll(/"((?:[^"\\]|\\.)+)"\s*:/g)].map((m) => m[1]!));
}

/**
 * 收集 formatMessage({ id: "..." }) 的字面量 id 及其引用位置。
 * IntlProvider.createIntl 对缺失 key 的行为是直接渲染 key 原文（messages[id] ?? id），
 * 所以引用了但没写进 locale 表的 id 就是用户可见的回显 bug。
 * `id: "prefix" + x` 与模板拼接是动态 key，无法静态枚举，不在此校验；
 * 动态族由 zh/en 对称性检查兜住单侧丢失。
 */
function collectReferencedIds(): Map<string, string[]> {
  const refs = new Map<string, string[]>();
  for (const file of listUiSourceFiles(uiSrcDir)) {
    const text = readFileSync(file, "utf8");
    const rel = relative(repoRoot, file);
    for (const call of text.matchAll(/formatMessage\(\s*\{[^}]*\}/g)) {
      for (const m of call[0]!.matchAll(/id:\s*"((?:[^"\\]|\\.)+)"(?!\s*\+)/g)) {
        const locations = refs.get(m[1]!) ?? [];
        const line = text.slice(0, (call.index ?? 0) + (m.index ?? 0)).split("\n").length;
        locations.push(`${rel}:${line}`);
        refs.set(m[1]!, locations);
      }
    }
  }
  return refs;
}

function formatMissing(ids: string[], refs: Map<string, string[]>): string {
  return ids.map((id) => `  ${id} <- ${(refs.get(id) ?? []).join(", ")}`).join("\n");
}

it("formatMessage 引用的字面量 id 在 zh-CN 与 en-US 都有文案", () => {
  const refs = collectReferencedIds();
  const zh = extractLocaleKeys("zh-CN");
  const en = extractLocaleKeys("en-US");
  const zhMissing = [...refs.keys()].filter((id) => !zh.has(id)).sort();
  const enMissing = [...refs.keys()].filter((id) => !en.has(id)).sort();
  expect(
    zhMissing,
    `缺 zh-CN 文案。上游同步整文件覆盖 locale 曾两次抹掉 fork 功能 key（a60ba6a7 的 plugins.scope、` +
      `82a618d4 的 mobileRelay/custom），界面直接显示 key 原文：\n${formatMissing(zhMissing, refs)}`,
  ).toEqual([]);
  expect(
    enMissing,
    `缺 en-US 文案（中英以外语言运行时先合并 en-US，en 缺则全部露 key）：\n${formatMissing(enMissing, refs)}`,
  ).toEqual([]);
});

it("zh-CN 与 en-US 的 key 集合保持一致", () => {
  const zh = extractLocaleKeys("zh-CN");
  const en = extractLocaleKeys("en-US");
  const zhOnly = [...zh].filter((k) => !en.has(k)).sort();
  const enOnly = [...en].filter((k) => !zh.has(k)).sort();
  expect(
    zhOnly,
    `仅 zh-CN 有的 key（en 及合并 en 的 8 个语言不会显示这些文案）：\n${zhOnly.join("\n")}`,
  ).toEqual([]);
  expect(enOnly, `仅 en-US 有的 key：\n${enOnly.join("\n")}`).toEqual([]);
});
