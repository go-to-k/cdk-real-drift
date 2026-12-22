import { App, Stack } from "aws-cdk-lib";
import { CfnPortfolio } from "aws-cdk-lib/aws-servicecatalog";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegServiceCatalogPortfolioRich");

new CfnPortfolio(stack, "Portfolio", {
  displayName: "cdkrd-portfolio-rich",
  providerName: "cdkrd",
  description: "cdkrd service catalog portfolio rich",
});

app.synth();
