import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnService, CfnServiceNetwork } from "aws-cdk-lib/aws-vpclattice";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegVpcLatticeRich");

new CfnServiceNetwork(stack, "Sn", {
  name: "cdkrd-lattice-sn",
  authType: "AWS_IAM",
});

const svc = new CfnService(stack, "Svc", {
  name: "cdkrd-lattice-svc",
  authType: "AWS_IAM",
});

Tags.of(svc).add("team", "platform");

app.synth();
