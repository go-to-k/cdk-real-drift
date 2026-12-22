// Cert must be in ACM before deploy; set CDKRD_HUNT_VPN_CERT_ARN for deploy and every cdkrd run.
import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnClientVpnEndpoint } from "aws-cdk-lib/aws-ec2";

const certArn = process.env.CDKRD_HUNT_VPN_CERT_ARN;
if (!certArn) throw new Error("CDKRD_HUNT_VPN_CERT_ARN must be set (see verify.sh)");

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHuntClientVpn0712c");

new CfnClientVpnEndpoint(stack, "Endpoint", {
  clientCidrBlock: "10.100.0.0/22",
  serverCertificateArn: certArn,
  authenticationOptions: [
    {
      type: "certificate-authentication",
      mutualAuthentication: { clientRootCertificateChainArn: certArn },
    },
  ],
  connectionLogOptions: { enabled: false },
});

app.synth();
