import { describe, expect, it, vi } from 'vitest';

import type { CallSession } from '../../../src/card-controller/call/types';
import type { CardController } from '../../../src/card-controller/controller';
import { LockManager } from '../../../src/card-controller/lock/manager';
import {
  createCameraAction,
  createDisplayModeAction,
  createGeneralAction,
  createLogAction,
  createMediaPlayerAction,
  createSubstreamOffAction,
  createSubstreamOnAction,
  createViewAction,
} from '../../../src/utils/action';
import { View } from '../../../src/view/view';
import { createConfig } from '../../config/test-utils';
import { createCardAPI } from '../../test-utils';

const createCall = (options?: { answered?: boolean }): CallSession => ({
  cameraID: 'camera.office',
  previousView: new View({ view: 'live', camera: 'camera.office' }),
  inbound: false,
  answered: options?.answered ?? true,
});

const setCallActive = (api: CardController, active: boolean): void => {
  vi.mocked(api.getCallManager().getCall).mockReturnValue(active ? createCall() : null);
};

const setCallLock = (api: CardController, lock: boolean): void => {
  vi.mocked(api.getConfigManager().getConfig).mockReturnValue(
    createConfig({ live: { controls: { call: { lock } } } }),
  );
};

describe('LockManager', () => {
  it('should report unlocked when no lock source is active', () => {
    const api = createCardAPI();
    setCallLock(api, true);
    setCallActive(api, false);

    expect(new LockManager(api).isLocked()).toBeFalsy();
  });

  it('should report locked when a call is active', () => {
    const api = createCardAPI();
    setCallLock(api, true);
    setCallActive(api, true);

    expect(new LockManager(api).isLocked()).toBeTruthy();
  });

  it('should report unlocked when a call is active but the lock is disabled', () => {
    const api = createCardAPI();
    setCallLock(api, false);
    setCallActive(api, true);

    expect(new LockManager(api).isLocked()).toBeFalsy();
  });

  describe('in half-duplex microphone mode', () => {
    const setHalfDuplex = (api: CardController): void => {
      vi.mocked(api.getConfigManager().getConfig).mockReturnValue(
        createConfig({
          live: {
            controls: { call: { lock: true } },
            microphone: { mode: 'half_duplex' },
          },
        }),
      );
    };

    it('should report unlocked during an answered call', () => {
      const api = createCardAPI();
      setHalfDuplex(api);
      setCallActive(api, true);

      expect(new LockManager(api).isLocked()).toBeFalsy();
    });

    it('should report locked while an inbound call rings', () => {
      const api = createCardAPI();
      setHalfDuplex(api);
      vi.mocked(api.getCallManager().getCall).mockReturnValue(
        createCall({ answered: false }),
      );

      expect(new LockManager(api).isLocked()).toBeTruthy();
    });
  });

  it('should reuse lock manager epoch until the lock state changes', () => {
    const api = createCardAPI();
    setCallLock(api, true);
    setCallActive(api, false);
    const manager = new LockManager(api);

    const unlockedEpoch = manager.getEpoch();
    expect(manager.getEpoch()).toBe(unlockedEpoch);
    expect(unlockedEpoch.locked).toBeFalsy();

    setCallActive(api, true);
    const lockedEpoch = manager.getEpoch();
    expect(lockedEpoch).not.toBe(unlockedEpoch);
    expect(lockedEpoch.locked).toBeTruthy();
    expect(manager.getEpoch()).toBe(lockedEpoch);
  });

  it('should not filter actions when unlocked', () => {
    const api = createCardAPI();
    setCallLock(api, true);
    setCallActive(api, false);

    const actions = [createGeneralAction('reload'), createLogAction('Allowed')];

    expect(new LockManager(api).getAllowedActions(actions)).toBe(actions);
  });

  it('should reject call-disruptive actions when locked', () => {
    const api = createCardAPI();
    setCallLock(api, true);
    setCallActive(api, true);
    const manager = new LockManager(api);

    for (const action of [
      createViewAction('clips'),
      createCameraAction('cam-1'),
      createSubstreamOnAction({ stream: 'cam-1' }),
      createSubstreamOnAction(),
      createSubstreamOffAction(),
      createGeneralAction('default'),
      createGeneralAction('pause'),
      createGeneralAction('reload'),
      createMediaPlayerAction('media_player.living_room', 'play'),
    ]) {
      expect(manager.getAllowedActions(action)).toEqual([]);
    }
  });

  it('should preserve non-disruptive actions when locked', () => {
    const api = createCardAPI();
    setCallLock(api, true);
    setCallActive(api, true);
    const manager = new LockManager(api);

    for (const action of [
      createGeneralAction('play'),
      createGeneralAction('fullscreen'),
      createGeneralAction('expand'),
      createGeneralAction('pip'),
      createGeneralAction('screenshot'),
      createGeneralAction('mute'),
      createGeneralAction('unmute'),
      createGeneralAction('microphone_unmute'),
      createDisplayModeAction('grid'),
      { action: 'none' as const },
    ]) {
      expect(manager.getAllowedActions(action)).toEqual([action]);
    }
  });

  it('should preserve non-disruptive actions from a mixed action list when locked', () => {
    const api = createCardAPI();
    setCallLock(api, true);
    setCallActive(api, true);

    const manager = new LockManager(api);
    const allowedAction = createLogAction('Allowed');

    expect(
      manager.getAllowedActions([createGeneralAction('reload'), allowedAction]),
    ).toEqual([allowedAction]);
  });

  it('should report whether all configured actions are blocked', () => {
    const api = createCardAPI();
    setCallLock(api, true);
    setCallActive(api, true);

    const manager = new LockManager(api);

    expect(
      manager.areAllActionsBlocked({
        tap_action: createGeneralAction('reload'),
        hold_action: createGeneralAction('pause'),
      }),
    ).toBeTruthy();
    expect(
      manager.areAllActionsBlocked({
        tap_action: createGeneralAction('reload'),
        hold_action: createLogAction('Allowed'),
      }),
    ).toBeFalsy();
    expect(manager.areAllActionsBlocked({})).toBeFalsy();
  });

  it('should never report all-actions-blocked when unlocked', () => {
    const api = createCardAPI();
    setCallLock(api, true);
    setCallActive(api, false);

    const manager = new LockManager(api);

    // Even when every action would be blocked under an active policy, an
    // inactive lock short-circuits to false.
    expect(
      manager.areAllActionsBlocked({
        tap_action: createGeneralAction('reload'),
        hold_action: createGeneralAction('pause'),
      }),
    ).toBeFalsy();
  });
});
