import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import {
  AttributeType,
  Billing,
  ProjectionType,
  StreamViewType,
  TableClass,
  TableEncryptionV2,
  TableV2,
} from "aws-cdk-lib/aws-dynamodb";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegDdbGlobalTableRich");

const table = new TableV2(stack, "Data", {
  partitionKey: { name: "pk", type: AttributeType.STRING },
  sortKey: { name: "sk", type: AttributeType.STRING },
  billing: Billing.onDemand(),
  tableClass: TableClass.STANDARD_INFREQUENT_ACCESS,
  pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
  contributorInsightsSpecification: { enabled: true },
  dynamoStream: StreamViewType.NEW_AND_OLD_IMAGES,
  timeToLiveAttribute: "ttl",
  deletionProtection: false,
  encryption: TableEncryptionV2.dynamoOwnedKey(),
  removalPolicy: RemovalPolicy.DESTROY,
  localSecondaryIndexes: [
    {
      indexName: "lsi1",
      sortKey: { name: "lsi1sk", type: AttributeType.NUMBER },
      projectionType: ProjectionType.ALL,
    },
  ],
  globalSecondaryIndexes: [
    {
      indexName: "gsi1",
      partitionKey: { name: "gsi1pk", type: AttributeType.STRING },
      sortKey: { name: "gsi1sk", type: AttributeType.NUMBER },
    },
    {
      indexName: "gsi2",
      partitionKey: { name: "gsi2pk", type: AttributeType.STRING },
      projectionType: ProjectionType.KEYS_ONLY,
    },
  ],
});

Tags.of(table).add("team", "platform");
Tags.of(table).add("cost-center", "1234");

app.synth();
