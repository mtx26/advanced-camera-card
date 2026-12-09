import type { LitElement, ReactiveController } from 'lit';

import { dispatchActionExecutionRequest } from '../../card-controller/actions/utils/execution-request.js';
import type { MicrophoneHalfDuplexConfig } from '../../config/schema/live.js';
import { createGeneralAction } from '../../utils/action.js';

const CARD_ELEMENT_TAG = 'ADVANCED-CAMERA-CARD';

interface PushToTalkControllerOptions {
  // Whether push-to-talk is offered at all; when not, nothing is handled.
  enabled: boolean;
  type: MicrophoneHalfDuplexConfig['type'];
  microphoneMuted: boolean;
}

/**
 * Turns presses on a talk button -- pointer, touch, or the space bar while the
 * card has focus -- into microphone unmute/mute actions.
 *
 * `momentary` talks for as long as the press is held. `toggle` alternates
 * between talking and not on each press.
 */
export class PushToTalkController implements ReactiveController {
  private _host: LitElement;
  private _options: PushToTalkControllerOptions | null = null;

  // Whether a momentary press is currently held.
  private _pressed = false;

  constructor(host: LitElement) {
    this._host = host;
    host.addController(this);
  }

  public setOptions(options: PushToTalkControllerOptions): void {
    this._options = options;
    if (!options.enabled) {
      this._pressed = false;
    }
  }

  public isPressed(): boolean {
    return this._pressed;
  }

  public press(): void {
    if (!this._options?.enabled) {
      return;
    }
    if (this._options.type === 'toggle') {
      this._dispatch(
        this._options.microphoneMuted ? 'microphone_unmute' : 'microphone_mute',
      );
      return;
    }
    if (this._pressed) {
      return;
    }
    this._pressed = true;
    this._host.requestUpdate();
    this._dispatch('microphone_unmute');
  }

  public release(): void {
    if (!this._pressed) {
      return;
    }
    this._pressed = false;
    this._host.requestUpdate();
    this._dispatch('microphone_mute');
  }

  public hostConnected(): void {
    window.addEventListener('keydown', this._handleKeyDown);
    window.addEventListener('keyup', this._handleKeyUp);
    window.addEventListener('blur', this._handleWindowBlur);
  }

  public hostDisconnected(): void {
    window.removeEventListener('keydown', this._handleKeyDown);
    window.removeEventListener('keyup', this._handleKeyUp);
    window.removeEventListener('blur', this._handleWindowBlur);

    // Never leave the user talking with nothing left to let go of.
    this.release();
  }

  private _dispatch(action: 'microphone_mute' | 'microphone_unmute'): void {
    dispatchActionExecutionRequest(this._host, {
      actions: createGeneralAction(action),
    });
  }

  private _isSpaceForThisCard(ev: KeyboardEvent): boolean {
    if (ev.key !== ' ' || ev.defaultPrevented || ev.isComposing) {
      return false;
    }
    const path = ev.composedPath();
    const target = path[0];
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable)
    ) {
      return false;
    }

    // Keys only reach the card while it has focus, so the card being on the
    // event path means the user is interacting with it -- and with this card
    // rather than another on the same dashboard.
    const card = this._getCardElement();
    return !!card && path.includes(card);
  }

  private _getCardElement(): Element | null {
    let node: Node | null = this._host;
    while (node) {
      if (node instanceof Element && node.tagName === CARD_ELEMENT_TAG) {
        return node;
      }
      node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
    }
    return null;
  }

  private _handleKeyDown = (ev: KeyboardEvent): void => {
    if (!this._options?.enabled || !this._isSpaceForThisCard(ev)) {
      return;
    }
    // Space would otherwise scroll the dashboard (or click a focused button).
    ev.preventDefault();
    if (!ev.repeat) {
      this.press();
    }
  };

  private _handleKeyUp = (ev: KeyboardEvent): void => {
    if (ev.key === ' ') {
      this.release();
    }
  };

  private _handleWindowBlur = (): void => {
    this.release();
  };
}
