import { App, Stack } from "aws-cdk-lib";
import {
  CfnBrowserCustom,
  CfnCodeInterpreterCustom,
  CfnMemory,
  CfnWorkloadIdentity,
} from "aws-cdk-lib/aws-bedrockagentcore";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAgentCore");

new CfnMemory(stack, "Memory", {
  name: "cdkrd_agentcore_memory",
  description: "cdkrd agentcore-rich fixture memory",
  eventExpiryDuration: 30,
});

new CfnWorkloadIdentity(stack, "WorkloadIdentity", {
  name: "cdkrd_agentcore_workload",
});

new CfnCodeInterpreterCustom(stack, "CodeInterpreter", {
  name: "cdkrd_agentcore_codeint",
  description: "cdkrd agentcore-rich fixture code interpreter",
  networkConfiguration: { networkMode: "PUBLIC" },
});

new CfnBrowserCustom(stack, "Browser", {
  name: "cdkrd_agentcore_browser",
  description: "cdkrd agentcore-rich fixture browser",
  networkConfiguration: { networkMode: "PUBLIC" },
});

app.synth();
