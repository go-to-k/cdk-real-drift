// Catalog stays undeclared. LakeFormation::Tag is omitted: creating it requires a data lake admin.
import { App, Aws, Stack, Tags } from "aws-cdk-lib";
import { CfnDatabase } from "aws-cdk-lib/aws-glue";
import { Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnPrincipalPermissions } from "aws-cdk-lib/aws-lakeformation";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegLakeFormationHunt");

const db = new CfnDatabase(stack, "HuntLfDb", {
  catalogId: Aws.ACCOUNT_ID,
  databaseInput: { name: "cdkrd_hunt_lf_db" },
});

const grantee = new Role(stack, "HuntLfRole", {
  assumedBy: new ServicePrincipal("glue.amazonaws.com"),
});

const perms = new CfnPrincipalPermissions(stack, "HuntLfPerms", {
  principal: { dataLakePrincipalIdentifier: grantee.roleArn },
  resource: { database: { catalogId: Aws.ACCOUNT_ID, name: "cdkrd_hunt_lf_db" } },
  permissions: ["DESCRIBE"],
  permissionsWithGrantOption: [],
});
perms.addDependency(db);

app.synth();
