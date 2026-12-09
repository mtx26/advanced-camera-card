import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dispatchActionExecutionRequest } from '../../../src/card-controller/actions/utils/execution-request';
import { PushToTalkController } from '../../../src/components-lib/live/push-to-talk-controller';
import { createLitElement } from '../../test-utils';

vi.mock('../../../src/card-controller/actions/utils/execution-request');

const actionsDispatched = (): string[] =>
  vi
    .mocked(dispatchActionExecutionRequest)
    .mock.calls.map(
      ([, request]) =>
        (request.actions as { advanced_camera_card_action: string })
          .advanced_camera_card_action,
    );

// Places the host inside a card, behind a shadow root as in the real card.
const createCardWithHost = () => {
  const card = document.createElement('advanced-camera-card');
  card.tabIndex = 0;
  const container = document.createElement('div');
  card.appendChild(container);
  const shadowRoot = container.attachShadow({ mode: 'open' });
  const host = createLitElement();
  shadowRoot.appendChild(host);
  document.body.appendChild(card);
  return { card, host };
};

const pressKey = (
  target: EventTarget,
  type: 'keydown' | 'keyup',
  init?: KeyboardEventInit,
): KeyboardEvent => {
  const event = new KeyboardEvent(type, {
    key: ' ',
    bubbles: true,
    composed: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
};

const connectedControllers: PushToTalkController[] = [];

const setup = (options?: {
  type?: 'momentary' | 'toggle';
  microphoneMuted?: boolean;
  enabled?: boolean;
}) => {
  const { card, host } = createCardWithHost();
  const controller = new PushToTalkController(host);
  controller.setOptions({
    enabled: options?.enabled ?? true,
    type: options?.type ?? 'momentary',
    microphoneMuted: options?.microphoneMuted ?? true,
  });
  controller.hostConnected();
  connectedControllers.push(controller);
  return { card, host, controller };
};

// @vitest-environment jsdom
describe('PushToTalkController', () => {
  beforeEach(() => {
    vi.mocked(dispatchActionExecutionRequest).mockClear();
  });

  afterEach(() => {
    connectedControllers
      .splice(0)
      .forEach((controller) => controller.hostDisconnected());
    document.body.replaceChildren();
  });

  it('should register with its host', () => {
    const host = createLitElement();
    const controller = new PushToTalkController(host);
    expect(host.addController).toHaveBeenCalledWith(controller);
  });

  describe('momentary', () => {
    it('should talk while held and stop on release', () => {
      const { controller, host } = setup();

      controller.press();
      expect(controller.isPressed()).toBe(true);
      expect(host.requestUpdate).toHaveBeenCalled();

      controller.release();
      expect(controller.isPressed()).toBe(false);

      expect(actionsDispatched()).toEqual(['microphone_unmute', 'microphone_mute']);
      expect(dispatchActionExecutionRequest).toHaveBeenCalledWith(
        host,
        expect.anything(),
      );
    });

    it('should not repeat a press already held', () => {
      const { controller } = setup();

      controller.press();
      controller.press();

      expect(actionsDispatched()).toEqual(['microphone_unmute']);
    });

    it('should ignore a release without a press', () => {
      const { controller } = setup();

      controller.release();

      expect(actionsDispatched()).toEqual([]);
    });
  });

  describe('toggle', () => {
    it('should start talking when muted', () => {
      const { controller } = setup({ type: 'toggle', microphoneMuted: true });

      controller.press();
      controller.release();

      expect(actionsDispatched()).toEqual(['microphone_unmute']);
      expect(controller.isPressed()).toBe(false);
    });

    it('should stop talking when unmuted', () => {
      const { controller } = setup({ type: 'toggle', microphoneMuted: false });

      controller.press();

      expect(actionsDispatched()).toEqual(['microphone_mute']);
    });
  });

  describe('when disabled', () => {
    it('should ignore presses', () => {
      const { controller } = setup({ enabled: false });

      controller.press();

      expect(actionsDispatched()).toEqual([]);
    });

    it('should ignore presses before any options are set', () => {
      const controller = new PushToTalkController(createLitElement());

      controller.press();

      expect(actionsDispatched()).toEqual([]);
    });

    it('should forget a held press without sending a mute', () => {
      const { controller } = setup();
      controller.press();

      controller.setOptions({
        enabled: false,
        type: 'momentary',
        microphoneMuted: true,
      });

      expect(controller.isPressed()).toBe(false);
      expect(actionsDispatched()).toEqual(['microphone_unmute']);
    });
  });

  describe('space bar', () => {
    it('should talk while space is held with the card focused', () => {
      const { card } = setup();

      const down = pressKey(card, 'keydown');
      pressKey(card, 'keydown', { repeat: true });
      pressKey(card, 'keyup');

      expect(down.defaultPrevented).toBe(true);
      expect(actionsDispatched()).toEqual(['microphone_unmute', 'microphone_mute']);
    });

    it('should ignore space pressed outside the card', () => {
      setup();
      const outside = document.createElement('button');
      document.body.appendChild(outside);

      const down = pressKey(outside, 'keydown');

      expect(down.defaultPrevented).toBe(false);
      expect(actionsDispatched()).toEqual([]);
    });

    it('should ignore space typed into a text field in the card', () => {
      const { card } = setup();
      const input = document.createElement('input');
      card.appendChild(input);

      pressKey(input, 'keydown');

      expect(actionsDispatched()).toEqual([]);
    });

    it.each([
      ['textarea', () => document.createElement('textarea')],
      ['select', () => document.createElement('select')],
      [
        'editable content',
        () => {
          const div = document.createElement('div');
          div.contentEditable = 'true';
          // jsdom does not derive this from `contentEditable`.
          Object.defineProperty(div, 'isContentEditable', { value: true });
          return div;
        },
      ],
    ])('should ignore space in a %s', (_name, createElement) => {
      const { card } = setup();
      const element = createElement();
      card.appendChild(element);

      pressKey(element, 'keydown');

      expect(actionsDispatched()).toEqual([]);
    });

    it('should ignore other keys and keys already handled', () => {
      const { card } = setup();

      pressKey(card, 'keydown', { key: 'a' });
      const handled = new KeyboardEvent('keydown', {
        key: ' ',
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      handled.preventDefault();
      card.dispatchEvent(handled);
      pressKey(card, 'keydown', { isComposing: true });
      pressKey(card, 'keyup', { key: 'a' });

      expect(actionsDispatched()).toEqual([]);
    });

    it('should ignore space when disabled', () => {
      const { card } = setup({ enabled: false });

      pressKey(card, 'keydown');

      expect(actionsDispatched()).toEqual([]);
    });

    it('should ignore space for a host outside any card', () => {
      const host = createLitElement();
      document.body.appendChild(host);
      const controller = new PushToTalkController(host);
      controller.setOptions({ enabled: true, type: 'momentary', microphoneMuted: true });
      controller.hostConnected();

      pressKey(host, 'keydown');

      expect(actionsDispatched()).toEqual([]);
      controller.hostDisconnected();
    });
  });

  describe('releasing automatically', () => {
    it('should stop talking when the window loses focus', () => {
      const { controller } = setup();
      controller.press();

      window.dispatchEvent(new Event('blur'));

      expect(actionsDispatched()).toEqual(['microphone_unmute', 'microphone_mute']);
    });

    it('should stop talking and listening when the host disconnects', () => {
      const { controller, card } = setup();
      controller.press();

      controller.hostDisconnected();
      pressKey(card, 'keydown');

      expect(actionsDispatched()).toEqual(['microphone_unmute', 'microphone_mute']);
    });
  });
});
