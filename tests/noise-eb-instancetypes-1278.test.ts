import { describe, expect, it } from 'vite-plus/test';
import { ebOptionSettingTier } from '../src/normalize/noise.js';

const NS = 'aws:ec2:instances';
const OPT = 'InstanceTypes';

function tier(value: string, supportedArchitectures?: string): 'atDefault' | 'undeclared' {
  const siblingOption = (ns: string, opt: string): unknown =>
    ns === 'aws:ec2:instances' && opt === 'SupportedArchitectures'
      ? supportedArchitectures
      : undefined;
  return ebOptionSettingTier(NS, OPT, value, 'LoadBalanced', siblingOption);
}

describe('#1278 EB InstanceTypes folds against the architecture-derived default set', () => {
  it('folds the x86_64 default pair (sibling unset → x86_64)', () => {
    expect(tier('t3.micro, t3.small')).toBe('atDefault');
  });

  it('folds the single-element x86_64 default (harvested corpus form)', () => {
    expect(tier('t3.micro')).toBe('atDefault');
  });

  it('folds the x86_64 default when SupportedArchitectures is explicitly x86_64', () => {
    expect(tier('t3.micro, t3.small', 'x86_64')).toBe('atDefault');
  });

  it('SURFACES an out-of-band p4d.24xlarge resize (the silent cost bomb #1278)', () => {
    expect(tier('p4d.24xlarge')).toBe('undeclared');
    expect(tier('p4d.24xlarge', 'x86_64')).toBe('undeclared');
  });

  it('surfaces a bump even when only one element is non-default', () => {
    expect(tier('t3.micro, p4d.24xlarge')).toBe('undeclared');
  });

  it('surfaces a larger burstable bump away from the default (t3.2xlarge)', () => {
    expect(tier('t3.2xlarge')).toBe('undeclared');
  });

  it('folds the arm64 default pair when SupportedArchitectures is arm64', () => {
    expect(tier('t4g.micro, t4g.small', 'arm64')).toBe('atDefault');
  });

  it('folds the LIVE arm64 default pair t4g.micro,t4g.large (#1685)', () => {
    expect(tier('t4g.micro, t4g.large', 'arm64')).toBe('atDefault');
  });

  it('still SURFACES an arm64 family bump away from t4g burstables (#1685)', () => {
    expect(tier('m7g.large', 'arm64')).toBe('undeclared');
    expect(tier('t4g.micro, c7g.xlarge', 'arm64')).toBe('undeclared');
  });

  it('SURFACES an arm64 cost bomb (p4d) resize', () => {
    expect(tier('p4d.24xlarge', 'arm64')).toBe('undeclared');
  });

  it('surfaces the x86 default pair when the environment is arm64 (wrong-arch, not the default)', () => {
    expect(tier('t3.micro, t3.small', 'arm64')).toBe('undeclared');
  });

  it('fails open (folds) for an unknown/future architecture rather than false-positive', () => {
    expect(tier('anything.large', 'riscv128')).toBe('atDefault');
  });

  it('folds an unset/empty value', () => {
    expect(tier('')).toBe('atDefault');
  });
});

describe('#1263 InstanceType scalar gate anchors on the now-validated InstanceTypes option', () => {
  function instanceTypeTier(
    instanceType: string,
    instanceTypes: string
  ): 'atDefault' | 'undeclared' {
    const siblingOption = (ns: string, opt: string): unknown =>
      ns === 'aws:ec2:instances' && opt === 'InstanceTypes' ? instanceTypes : undefined;
    return ebOptionSettingTier(
      'aws:autoscaling:launchconfiguration',
      'InstanceType',
      instanceType,
      'LoadBalanced',
      siblingOption
    );
  }

  it('folds the mirrored scalar when it equals InstanceTypes[0] (bump reported once via InstanceTypes)', () => {
    expect(instanceTypeTier('p4d.24xlarge', 'p4d.24xlarge')).toBe('atDefault');
    expect(tier('p4d.24xlarge')).toBe('undeclared');
  });

  it('surfaces a legacy-only scalar bump that diverges from InstanceTypes[0]', () => {
    expect(instanceTypeTier('p4d.24xlarge', 't3.micro, t3.small')).toBe('undeclared');
  });
});
