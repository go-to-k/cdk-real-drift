// GetTemplate masks each non-ASCII char as `?`; substitute synth values only where they mask to
// exactly the deployed string.
import { isCfnTemplateNonAsciiMask } from '../normalize/noise.js';

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function recoverNonAsciiMasks(deployed: unknown, recovery: unknown): unknown {
  if (typeof deployed === 'string') {
    return typeof recovery === 'string' && isCfnTemplateNonAsciiMask(deployed, recovery)
      ? recovery
      : deployed;
  }
  if (Array.isArray(deployed) && Array.isArray(recovery)) {
    for (let i = 0; i < deployed.length; i++) {
      deployed[i] = recoverNonAsciiMasks(deployed[i], recovery[i]);
    }
    return deployed;
  }
  if (isObject(deployed) && isObject(recovery)) {
    for (const k of Object.keys(deployed)) {
      deployed[k] = recoverNonAsciiMasks(deployed[k], recovery[k]);
    }
    return deployed;
  }
  return deployed;
}
