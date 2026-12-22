import { App, Stack } from "aws-cdk-lib";
import { CfnBudget } from "aws-cdk-lib/aws-budgets";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegBudget");
new CfnBudget(stack, "Budget", {
  budget: {
    budgetType: "COST",
    timeUnit: "MONTHLY",
    budgetLimit: { amount: 100, unit: "USD" },
    costFilters: { Service: ["Amazon Simple Storage Service"] },
  },
});
app.synth();
