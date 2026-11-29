/**
 * web-selfhosted-relay 模块清单（architecture-governance managed 模块）。
 * 层：app。修改 requires 时同步更新 architecture-policy.yaml（检查器会校验两者一致）。
 */
export const webSelfhostedRelayModule = {
  id: "web-selfhosted-relay",
  requires: ["client", "shared", "ui"],
  provides: ["web-selfhosted-relay"],
  publicEntrypoints: ["index.ts", "contract.ts"],
} as const;
