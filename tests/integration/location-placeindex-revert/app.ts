import { App, Stack } from "aws-cdk-lib";
import { CfnPlaceIndex } from "aws-cdk-lib/aws-location";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegLocationPlaceIndexRevert");

new CfnPlaceIndex(stack, "PlaceIndex", {
  dataSource: "Esri",
  indexName: "cdkrd-placeindex-revert",
  description: "cdkrd location place index revert test",
});

app.synth();
