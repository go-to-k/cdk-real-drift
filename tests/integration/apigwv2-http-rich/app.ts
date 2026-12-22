import { App, Duration, Stack } from "aws-cdk-lib";
import {
  CorsHttpMethod,
  HttpApi,
  HttpMethod,
} from "aws-cdk-lib/aws-apigatewayv2";
import { HttpUrlIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegApigwv2HttpRich");

const api = new HttpApi(stack, "Api", {
  apiName: "cdkrd-httpapi-rich",
  description: "cdkrd http api rich",
  corsPreflight: {
    allowOrigins: ["https://example.com"],
    allowMethods: [CorsHttpMethod.GET, CorsHttpMethod.POST],
    allowHeaders: ["Content-Type", "Authorization"],
    maxAge: Duration.days(1),
  },
});

api.addRoutes({
  path: "/items",
  methods: [HttpMethod.GET],
  integration: new HttpUrlIntegration("ItemsProxy", "https://example.com"),
});

app.synth();
