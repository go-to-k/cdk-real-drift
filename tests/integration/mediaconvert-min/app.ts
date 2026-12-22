import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnJobTemplate, CfnQueue } from "aws-cdk-lib/aws-mediaconvert";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegMediaConvertMin");

new CfnQueue(stack, "HuntQueue", {
  name: "cdkrd-hunt-mc-queue",
});

new CfnJobTemplate(stack, "HuntJobTemplate", {
  name: "cdkrd-hunt-mc-jobtemplate",
  // MediaConvert create requires at least one output group, even in a partial template.
  settingsJson: {
    OutputGroups: [
      {
        Name: "File Group",
        OutputGroupSettings: {
          Type: "FILE_GROUP_SETTINGS",
          FileGroupSettings: {},
        },
        // Each output needs video, audio, or captions; audio-only AAC is the smallest valid one.
        Outputs: [
          {
            ContainerSettings: { Container: "MP4" },
            AudioDescriptions: [
              {
                CodecSettings: {
                  Codec: "AAC",
                  AacSettings: {
                    Bitrate: 96000,
                    CodingMode: "CODING_MODE_2_0",
                    SampleRate: 48000,
                  },
                },
              },
            ],
          },
        ],
      },
    ],
  },
});
