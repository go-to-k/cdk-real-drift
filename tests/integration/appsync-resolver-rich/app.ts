import { fileURLToPath } from "node:url";
import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import {
  AttributeType,
  BillingMode,
  Table,
} from "aws-cdk-lib/aws-dynamodb";
import {
  AppsyncFunction,
  Definition,
  GraphqlApi,
  MappingTemplate,
  PrimaryKey,
  Values,
} from "aws-cdk-lib/aws-appsync";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAppsyncResolverRich");

const schemaPath = fileURLToPath(new URL("./schema.graphql", import.meta.url));

const api = new GraphqlApi(stack, "Api", {
  name: "cdkrd-appsync-resolver-rich",
  definition: Definition.fromFile(schemaPath),
});

const table = new Table(stack, "Items", {
  partitionKey: { name: "id", type: AttributeType.STRING },
  billingMode: BillingMode.PAY_PER_REQUEST,
  removalPolicy: RemovalPolicy.DESTROY,
});

const ds = api.addDynamoDbDataSource("ItemsDs", table);

ds.createResolver("GetItemResolver", {
  typeName: "Query",
  fieldName: "getItem",
  requestMappingTemplate: MappingTemplate.dynamoDbGetItem("id", "id"),
  responseMappingTemplate: MappingTemplate.dynamoDbResultItem(),
});

ds.createResolver("PutItemResolver", {
  typeName: "Mutation",
  fieldName: "putItem",
  requestMappingTemplate: MappingTemplate.dynamoDbPutItem(
    PrimaryKey.partition("id").auto(),
    Values.projecting(),
  ),
  responseMappingTemplate: MappingTemplate.dynamoDbResultItem(),
});

// In the ListItemsResolver VTL below, keep the leading indentation and trailing newline: they
// probe whitespace coercion.
const fn = new AppsyncFunction(stack, "ListFn", {
  api,
  dataSource: ds,
  name: "listItemsFn",
  requestMappingTemplate: MappingTemplate.dynamoDbScanTable(),
  responseMappingTemplate: MappingTemplate.dynamoDbResultList(),
});

api.createResolver("ListItemsResolver", {
  typeName: "Query",
  fieldName: "listItems",
  pipelineConfig: [fn],
  requestMappingTemplate: MappingTemplate.fromString(
    "## before pipeline\n{\n  \"version\": \"2018-05-29\"\n}\n",
  ),
  responseMappingTemplate: MappingTemplate.fromString(
    "## after pipeline\n$util.toJson($ctx.result)\n",
  ),
});

app.synth();
