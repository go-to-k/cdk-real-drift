import { App, Stack } from "aws-cdk-lib";
import {
  AllowedMethods,
  Distribution,
  PriceClass,
  ViewerProtocolPolicy,
} from "aws-cdk-lib/aws-cloudfront";
import { HttpOrigin } from "aws-cdk-lib/aws-cloudfront-origins";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCloudfrontMulti");

const apiOrigin = new HttpOrigin("api.example.com");
const imgOrigin = new HttpOrigin("img.example.com");

new Distribution(stack, "Cdn", {
  comment: "cdkrd cloudfront multi-behavior",
  priceClass: PriceClass.PRICE_CLASS_100,
  defaultBehavior: {
    origin: new HttpOrigin("origin.example.com"),
    viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
    allowedMethods: AllowedMethods.ALLOW_GET_HEAD,
  },
  additionalBehaviors: {
    "/api/*": {
      origin: apiOrigin,
      viewerProtocolPolicy: ViewerProtocolPolicy.HTTPS_ONLY,
      allowedMethods: AllowedMethods.ALLOW_ALL,
    },
    "/images/*": {
      origin: imgOrigin,
      viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      compress: true,
    },
    "/static/*": {
      origin: imgOrigin,
      viewerProtocolPolicy: ViewerProtocolPolicy.ALLOW_ALL,
    },
  },
});

app.synth();
