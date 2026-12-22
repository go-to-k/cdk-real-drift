import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnResponseHeadersPolicy } from "aws-cdk-lib/aws-cloudfront";
import { CfnTaskDefinition } from "aws-cdk-lib/aws-ecs";
import { CfnRegexPatternSet } from "aws-cdk-lib/aws-wafv2";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const rev = app.node.tryGetContext("rev");
if (rev) Tags.of(app).add("cdkrd:rev", String(rev));

const s = new Stack(app, "CdkrdHunt0717FpMisc");

// Keep non-sorted: order probe for the regex list.
new CfnRegexPatternSet(s, "RegexSet", {
  scope: "REGIONAL",
  regularExpressionList: ["zzz.*", "aaa[0-9]+", "mmm-.*"],
});

// Keep CORS headers mixed-case and non-sorted: case and order probe.
new CfnResponseHeadersPolicy(s, "RhpCors", {
  responseHeadersPolicyConfig: {
    name: "CdkrdHunt0717RhpCors",
    corsConfig: {
      accessControlAllowCredentials: false,
      accessControlAllowHeaders: {
        items: ["X-Zebra-Header", "authorization", "Content-Type"],
      },
      accessControlAllowMethods: { items: ["POST", "GET"] },
      accessControlAllowOrigins: { items: ["https://example.com"] },
      accessControlExposeHeaders: {
        items: ["X-Zulu-Expose", "content-length", "ETag"],
      },
      originOverride: false,
    },
  },
});

new CfnTaskDefinition(s, "HostTaskDef", {
  family: "cdkrd-hunt0717-host",
  requiresCompatibilities: ["EC2"],
  networkMode: "host",
  containerDefinitions: [
    {
      name: "app",
      image: "public.ecr.aws/docker/library/busybox:latest",
      memory: 128,
    },
  ],
});
