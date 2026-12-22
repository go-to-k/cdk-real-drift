import { App, Stack } from "aws-cdk-lib";
import { CfnClassifier } from "aws-cdk-lib/aws-glue";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegGlueClassifierReadgap");

new CfnClassifier(stack, "CsvClassifier", {
  csvClassifier: {
    name: "cdkrd-csv-classifier",
    delimiter: ",",
    quoteSymbol: '"',
    containsHeader: "PRESENT",
    header: ["id", "name", "value"],
  },
});

new CfnClassifier(stack, "GrokClassifier", {
  grokClassifier: {
    name: "cdkrd-grok-classifier",
    classification: "syslog",
    grokPattern: "%{TIMESTAMP_ISO8601:timestamp} %{GREEDYDATA:message}",
  },
});

new CfnClassifier(stack, "JsonClassifier", {
  jsonClassifier: {
    name: "cdkrd-json-classifier",
    jsonPath: "$.records[*]",
  },
});

app.synth();
