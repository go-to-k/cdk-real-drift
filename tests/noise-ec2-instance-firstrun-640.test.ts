import { describe, expect, it } from 'vite-plus/test';
import { classifyResource } from '../src/diff/classify.js';
import type { DesiredResource, Finding, SchemaInfo } from '../src/types.js';

const schema = (createOnly: string[] = []): SchemaInfo => ({
  readOnly: new Set(),
  writeOnly: new Set(),
  createOnly: new Set(createOnly),
  readOnlyPaths: [],
  writeOnlyPaths: [],
  createOnlyPaths: createOnly,
  defaults: {},
  defaultPaths: {},
});

const tier = (fs: Finding[], t: string) =>
  fs
    .filter((f) => f.tier === t)
    .map((f) => f.path)
    .sort();

const mk = (declared: Record<string, unknown>): DesiredResource => ({
  logicalId: 'Host',
  resourceType: 'AWS::EC2::Instance',
  physicalId: 'i-0abc',
  declared,
});

describe('#640 EC2 Instance first-run undeclared folds (value-independent)', () => {
  const declared = { ImageId: 'ami-1', InstanceType: 't3.micro' };
  const live = {
    ImageId: 'ami-1',
    InstanceType: 't3.micro',
    CpuOptions: { CoreCount: 1, ThreadsPerCore: 2 },
    SecurityGroups: ['MyStack-Sg-nA4Jj877L60k'],
    SecurityGroupIds: ['sg-027bb24dfa8eb1b48'],
    SubnetId: 'subnet-012053df57a833e72',
    NetworkInterfaces: [
      { NetworkInterfaceId: 'eni-0a9b2c526ff5b36ae', DeviceIndex: '0', DeleteOnTermination: true },
    ],
    Volumes: [{ VolumeId: 'vol-094cd4ee2e33c8e54', Device: '/dev/xvda' }],
  };

  const defaultSgIds = new Set(['sg-027bb24dfa8eb1b48']);

  it('folds the whole first-run undeclared batch on a clean deploy — ZERO potential drift', () => {
    const fs = classifyResource(mk(declared), structuredClone(live), schema(), { defaultSgIds });
    expect(tier(fs, 'atDefault')).toEqual([
      'CpuOptions',
      'NetworkInterfaces',
      'SecurityGroupIds',
      'SecurityGroups',
      'SubnetId',
      'Volumes',
    ]);
    expect(tier(fs, 'undeclared')).toEqual([]);
  });

  it('NetworkInterfaces SURFACES an out-of-band ENI attach (non-primary DeviceIndex) — detection preserved', () => {
    const attached = {
      ...structuredClone(live),
      NetworkInterfaces: [
        { NetworkInterfaceId: 'eni-primary', DeviceIndex: '0' },
        { NetworkInterfaceId: 'eni-rogue', DeviceIndex: '1' },
      ],
    };
    const fs = classifyResource(mk(declared), attached, schema(), { defaultSgIds });
    expect(tier(fs, 'undeclared')).toContain('NetworkInterfaces');
    expect(tier(fs, 'atDefault')).not.toContain('NetworkInterfaces');
  });

  it('SecurityGroupIds SURFACES on an out-of-band swap to a NON-default SG (detection preserved)', () => {
    const swapped = { ...structuredClone(live), SecurityGroupIds: ['sg-0deadbeef00000000'] };
    const fs = classifyResource(mk(declared), swapped, schema(), { defaultSgIds });
    expect(tier(fs, 'undeclared')).toContain('SecurityGroupIds');
  });

  it('WITHOUT the folds every value would surface (guards the regression this fixes)', () => {
    const fs = classifyResource(
      mk(declared),
      structuredClone({ ...live, SomeNovelOutOfBandKey: 'x' }),
      schema(),
      {}
    );
    expect(tier(fs, 'undeclared')).toContain('SomeNovelOutOfBandKey');
  });

  it('a DECLARED SubnetId / SecurityGroupIds is compared in the declared loop, not folded here', () => {
    const decl = {
      ...declared,
      SubnetId: 'subnet-declared',
      SecurityGroupIds: ['sg-declared'],
    };
    const drifted = {
      ...live,
      SubnetId: 'subnet-OUT-OF-BAND',
      SecurityGroupIds: ['sg-OUT-OF-BAND'],
    };
    const fs = classifyResource(mk(decl), structuredClone(drifted), schema(), {});
    expect(tier(fs, 'declared')).toEqual(['SecurityGroupIds', 'SubnetId']);
  });
});
