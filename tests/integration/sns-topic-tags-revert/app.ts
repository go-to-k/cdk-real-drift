// Declare no Tags: verify.sh adds a user tag out of band next to the aws:* managed tags.
import { App, Stack } from 'aws-cdk-lib';
import { Topic } from 'aws-cdk-lib/aws-sns';

const app = new App();
const stack = new Stack(app, 'CdkRealDriftIntegSnsTagsRevert');
new Topic(stack, 'AlarmTopic', { displayName: 'integ-tags-revert' });
app.synth();
