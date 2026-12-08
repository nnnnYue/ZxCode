import type {
  ProjectRowAction,
  RemoteProjectDirectory,
  VirtualProject,
} from "@/project-sidebar/contract.js";

/**
 * fork 适配：上游本 hook 是数据同步（skills/mcp/plugins）菜单入口，依赖 data-sync 域
 * （useDataSyncEntry）。data-sync 属 fork 剔除域（REMOVALS 八），remoteProjectService 也是
 * 空目录桩（远端项目不可达），故保留接口形状、恒返回空动作与无弹窗，消费方无需分支。
 */
// ProjectSidebarNode 按属性浅比较做 memo；actions 换引用会让目录刷新重绘所有项目节点
// （上游 useProjectRemoteSync 同样以 useCallback 固定 actions 引用）。恒空动作没有依赖，
// 提升为模块常量保持引用稳定。
const EMPTY_ACTIONS = (): ProjectRowAction[] => [];

export function useProjectRemoteSync(_directory: RemoteProjectDirectory): {
  actions: (project: VirtualProject) => ProjectRowAction[];
  dialog: null;
} {
  return { actions: EMPTY_ACTIONS, dialog: null };
}
