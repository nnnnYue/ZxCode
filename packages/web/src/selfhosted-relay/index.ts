/**
 * web-selfhosted-relay 公开入口：只暴露 contract 声明的入口函数与类型。
 */
export {
  bootstrapSelfHostedRelayRemoteControl,
  type SelfHostedRelayFlowDeps,
  type SelfHostedRelayGrantFacts,
  type SelfHostedServices,
} from "./selfHostedRelayRemoteControl.js";
