// Default-prone props are deliberately left undeclared to probe first-run defaults.
import { App, Stack } from "aws-cdk-lib";
import {
  CfnGeofenceCollection,
  CfnMap,
  CfnPlaceIndex,
  CfnRouteCalculator,
  CfnTracker,
} from "aws-cdk-lib/aws-location";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegLocationRich");

new CfnPlaceIndex(stack, "PlaceIndex", {
  dataSource: "Esri",
  indexName: "cdkrd-place-index-rich",
  description: "cdkrd location place index rich",
});

new CfnMap(stack, "Map", {
  configuration: { style: "VectorEsriNavigation" },
  mapName: "cdkrd-map-rich",
  description: "cdkrd location map rich",
});

new CfnGeofenceCollection(stack, "GeofenceCollection", {
  collectionName: "cdkrd-geofence-rich",
  description: "cdkrd location geofence collection rich",
});

new CfnTracker(stack, "Tracker", {
  trackerName: "cdkrd-tracker-rich",
  description: "cdkrd location tracker rich",
});

new CfnRouteCalculator(stack, "RouteCalculator", {
  dataSource: "Esri",
  calculatorName: "cdkrd-route-calculator-rich",
  description: "cdkrd location route calculator rich",
});

app.synth();
