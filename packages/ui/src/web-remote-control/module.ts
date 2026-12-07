// 依赖与 architecture-policy.yaml 同步；新增文件必须属于此 managed 边界。
// fork 最小落地：手机远控走自部署 relay（mobile-remote-entry-relay-only），剔除上游 Dialog、
// app/domain 与 OAuth 面板（IOAuthService 属剔除的账号登录域），仅保留设备导航 header 与类型合同。
export const webRemoteControlUiModule = {
  id: "web-remote-control-ui",
  requires: ["shared", "ui"],
  provides: ["web-remote-control-ui"],
  publicEntrypoints: ["contract.ts", "WebRemoteControlDeviceHeader.tsx"],
} as const;
