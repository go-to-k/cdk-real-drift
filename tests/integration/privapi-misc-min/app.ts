import { App, Stack, Tags } from "aws-cdk-lib";
import { AnyPrincipal, Effect, PolicyDocument, PolicyStatement } from "aws-cdk-lib/aws-iam";
import { CfnIPAM, CfnIPAMPool } from "aws-cdk-lib/aws-ec2";
import { EndpointType, MockIntegration, PassthroughBehavior, RestApi } from "aws-cdk-lib/aws-apigateway";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0713bPrivApiMisc");

const api = new RestApi(stack, "HuntPrivateApi", {
  restApiName: "cdkrd-hunt-private-api",
  endpointConfiguration: { types: [EndpointType.PRIVATE] },
  policy: new PolicyDocument({
    statements: [
      new PolicyStatement({
        effect: Effect.ALLOW,
        principals: [new AnyPrincipal()],
        actions: ["execute-api:Invoke"],
        resources: ["execute-api:/*"],
      }),
    ],
  }),
  deploy: false,
});
api.root.addMethod(
  "GET",
  new MockIntegration({
    passthroughBehavior: PassthroughBehavior.NEVER,
    requestTemplates: { "application/json": '{"statusCode": 200}' },
    integrationResponses: [{ statusCode: "200" }],
  }),
  { methodResponses: [{ statusCode: "200" }] },
);

// The IPAM free tier rejects private-scope pools, so the advanced tier is required (billed per
// active IP).
const ipam = new CfnIPAM(stack, "HuntIpam", {
  tier: "advanced",
  operatingRegions: [{ regionName: "us-east-1" }],
});

new CfnIPAMPool(stack, "HuntIpamPool", {
  addressFamily: "ipv4",
  ipamScopeId: ipam.attrPrivateDefaultScopeId,
  locale: "us-east-1",
  provisionedCidrs: [{ cidr: "10.99.0.0/16" }],
});
