// 动态工作流的构建档位折叠：desktop main 在 fork Host / scheduler 前把
// 「构建档位 + shell 覆盖」折算成一个 env 决策。独立成叶子模块是为了直测——
// desktopRuntimeEnv.ts 拖着 electron 等启动期依赖。
// 规则见 specs/dynamic-workflow-local-offer.md。
import { normalizeDynamicWorkflowMode, ZXCODE_DYNAMIC_WORKFLOW_MODE_ENV } from "@zcode/shared";

/**
 * Dynamic Workflow 的「提供」档位按构建分层
 *
 *   - 未打包 dev：shell 里的合法取值优先（方便手工切档；非法值直接丢弃而不是转发给 Host，
 *     Host 因此不必再判一次来源）；
 *   - 打包 preview：固定写入 `alwaysOn`，忽略 shell，preview 用户始终拥有该功能；
 *   - 打包 production：不写入，且继承值必须被删除，否则本机环境变量就能自行改变默认档位。
 * 用户选择不走 env：它是 AppSettings.dynamicWorkflowMode，由 Host 在 offer 之上每次现读。
 * Main 是唯一决策者：对这个键只有「写」和「删」两种动作，绝不原样透传，
 * Host 端的 resolveDynamicWorkflowClientConfig 才能无条件相信读到的值。
 */
export function resolveDynamicWorkflowModeHostEnv(options: {
  inheritedValue: string | undefined;
  isPackaged: boolean;
  isPreview: boolean;
}): Record<string, string> {
  if (!options.isPackaged) {
    const mode = normalizeDynamicWorkflowMode(options.inheritedValue);
    return mode ? { [ZXCODE_DYNAMIC_WORKFLOW_MODE_ENV]: mode } : {};
  }
  if (options.isPreview) {
    return { [ZXCODE_DYNAMIC_WORKFLOW_MODE_ENV]: "alwaysOn" };
  }
  return {};
}
