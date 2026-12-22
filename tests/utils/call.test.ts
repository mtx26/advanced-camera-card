import { describe, expect, it } from 'vitest';

import type { CallSession } from '../../src/card-controller/call/types.js';
import { isShownAsCall } from '../../src/utils/call.js';
import { View } from '../../src/view/view.js';
import { createConfig } from '../config/test-utils.js';

const createCall = (answered: boolean): CallSession => ({
  cameraID: 'camera.office',
  previousView: new View({ view: 'live', camera: 'camera.office' }),
  inbound: !answered,
  answered,
});

const getMicrophoneConfig = (mode: 'full_duplex' | 'half_duplex') =>
  createConfig({ live: { microphone: { mode } } }).live.microphone;

describe('isShownAsCall', () => {
  it('should not show a call when there is none', () => {
    expect(isShownAsCall(null, getMicrophoneConfig('full_duplex'))).toBe(false);
  });

  it.each([
    ['an answered full-duplex call', true, 'full_duplex' as const, true],
    ['a ringing full-duplex call', false, 'full_duplex' as const, true],
    ['a ringing half-duplex call', false, 'half_duplex' as const, true],
    ['an answered half-duplex call', true, 'half_duplex' as const, false],
  ])(
    'should decide whether %s shows as a call',
    (_name: string, answered: boolean, mode, expected: boolean) => {
      expect(isShownAsCall(createCall(answered), getMicrophoneConfig(mode))).toBe(
        expected,
      );
    },
  );

  it('should show a call without a microphone configuration', () => {
    expect(isShownAsCall(createCall(true), null)).toBe(true);
  });
});
