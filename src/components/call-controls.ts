import {
  html,
  LitElement,
  unsafeCSS,
  type CSSResultGroup,
  type PropertyValues,
  type TemplateResult,
} from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { classMap } from 'lit/directives/class-map.js';

import { dispatchActionExecutionRequest } from '../card-controller/actions/utils/execution-request.js';
import type { MicrophoneState } from '../card-controller/types.js';
import type { HalfDuplexStatus } from '../components-lib/live/half-duplex-controller.js';
import { PushToTalkController } from '../components-lib/live/push-to-talk-controller.js';
import type { ActionConfig } from '../config/schema/actions/types.js';
import type { MicrophoneHalfDuplexConfig } from '../config/schema/live.js';
import { localize } from '../localize/localize.js';
import callControlsStyle from '../scss/call-controls.scss?inline';
import {
  createCallAnswerAction,
  createCallEndAction,
  createGeneralAction,
  stopEventFromActivatingCardWideActions,
} from '../utils/action.js';
import { hasPopOutAnimationEnded } from '../utils/animation.js';
import { fireAdvancedCameraCardEvent } from '../utils/fire-advanced-camera-card-event.js';

import './icon.js';

// Present only in half-duplex microphone mode, where the overlay becomes a
// talk button that is offered even before any call exists.
export interface HalfDuplexCallControls {
  type: MicrophoneHalfDuplexConfig['type'];
  status: HalfDuplexStatus;

  // Whether a call is open on this camera (opened by the first talk press).
  callActive: boolean;
}

const HALF_DUPLEX_LOCALIZE_PREFIX = 'config.live.controls.call.half_duplex';

/**
 * The on-screen overlay shown during a two-way audio call: a centered pill
 * whose contents depend on call state. Pre-answer (inbound ringing) shows
 * reject + answer; post-answer (or outbound) shows end-call + microphone
 * toggle + audio-out toggle.
 *
 * This is a purely presentational control showing state and emitting intents.
 * Button taps dispatch actions; the audio-out button fires an
 * `advanced-camera-card:call:mute-toggle` event for the host to act on.
 */
@customElement('advanced-camera-card-call-controls')
export class AdvancedCameraCardCallControls extends LitElement {
  // Whether a call exists on this carousel's camera, in either the unanswered
  // or answered state. Drives whether the overlay renders at all.
  @property({ attribute: false })
  public active = false;

  // Whether that call has been answered. Selects between the pre-answer (reject
  // + answer) and post-answer (end + mic + audio) button sets.
  @property({ attribute: false })
  public answered = true;

  @property({ attribute: false })
  public microphoneState?: MicrophoneState;

  @property({ attribute: false })
  public muted?: boolean;

  // The size, in pixels, of the control buttons.
  @property({ attribute: false })
  public buttonSize?: number;

  @property({ attribute: false })
  public halfDuplex?: HalfDuplexCallControls;

  private _pushToTalk = new PushToTalkController(this);

  // True while the exit animation plays after `active` turns false.
  @state()
  private _exiting = false;

  // Tracks which controls are rendered. Synced from `answered` only while
  // the controls are actually showing (`active`), so it keeps its last value
  // through the exit animation (as the parent's `answered` prop may otherwise
  // change mid-exit when the call session disappears).
  @state()
  private _type: 'answered' | 'unanswered' = 'answered';

  public connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener('keydown', this._handleKeyDown);
  }

  public disconnectedCallback(): void {
    window.removeEventListener('keydown', this._handleKeyDown);
    super.disconnectedCallback();
  }

  protected willUpdate(changedProps: PropertyValues): void {
    if (changedProps.has('buttonSize') && this.buttonSize) {
      this.style.setProperty(
        '--advanced-camera-card-call-controls-button-size',
        `${this.buttonSize}px`,
      );
    }

    if (changedProps.has('active')) {
      // Keep the pill visible through its exit animation when a call ends; a
      // call (re)starting cancels any in-progress exit.
      this._exiting = !this.active && !!changedProps.get('active');
    }

    // Only mirror `answered` while the pill is actually showing: this leaves
    // `_type` frozen through the exit animation, so the outgoing pill keeps the
    // same button set it had pre-exit even if the parent's `answered` prop
    // changes after the call session disappears.
    if (this.active) {
      this._type = this.answered ? 'answered' : 'unanswered';
    }

    this._pushToTalk.setOptions({
      enabled: this.active && !!this.halfDuplex && this.answered,
      type: this.halfDuplex?.type ?? 'momentary',
      microphoneMuted: this.microphoneState?.muted ?? true,
    });
  }

  protected render(): TemplateResult | void {
    if (!this.active && !this._exiting) {
      return;
    }

    return html`<div class="overlay">
      <div
        class=${classMap({ panel: true, exiting: this._exiting })}
        @click=${(ev: Event) => stopEventFromActivatingCardWideActions(ev)}
        @animationend=${this._handleAnimationEnd}
      >
        ${this._type === 'unanswered'
          ? this._renderPreAnswerButtons()
          : this.halfDuplex
            ? this._renderHalfDuplexButtons(this.halfDuplex)
            : this._renderPostAnswerButtons()}
      </div>
    </div>`;
  }

  private _renderPreAnswerButtons(): TemplateResult {
    return html`
      <div class="buttons">
        ${this._renderButton(
          'mdi:phone-hangup',
          localize('config.live.controls.call.reject'),
          {
            emphasis: 'negative',
            action: createCallEndAction(),
          },
        )}
        ${this._renderButton('mdi:phone', localize('config.live.controls.call.answer'), {
          emphasis: 'positive',
          action: createCallAnswerAction(),
        })}
      </div>
    `;
  }

  private _renderPostAnswerButtons(): TemplateResult {
    const microphoneMuted = this.microphoneState?.muted ?? true;

    return html`
      <div class="buttons">
        ${this._renderButton(
          'mdi:phone-hangup',
          localize('config.live.controls.call.end'),
          {
            emphasis: 'negative',
            action: createCallEndAction(),
          },
        )}
        ${this._renderButton(
          microphoneMuted ? 'mdi:microphone-off' : 'mdi:microphone',
          microphoneMuted
            ? localize('config.live.controls.call.unmute_microphone')
            : localize('config.live.controls.call.mute_microphone'),
          {
            emphasis: microphoneMuted ? undefined : 'negative',
            action: createGeneralAction(
              microphoneMuted ? 'microphone_unmute' : 'microphone_mute',
            ),
          },
        )}
        ${this._renderAudioButton()}
      </div>
    `;
  }

  private _renderHalfDuplexButtons(halfDuplex: HalfDuplexCallControls): TemplateResult {
    const microphoneMuted = this.microphoneState?.muted ?? true;
    const unavailable = !!this.microphoneState?.forbidden;
    const { phase, remainingSeconds } = halfDuplex.status;

    const idleText = localize(
      `${HALF_DUPLEX_LOCALIZE_PREFIX}.${halfDuplex.type === 'toggle' ? 'press_to_talk' : 'hold_to_talk'}`,
    );
    const talkLabel = microphoneMuted
      ? idleText
      : localize(`${HALF_DUPLEX_LOCALIZE_PREFIX}.stop_talking`);
    const statusText = this._getHalfDuplexStatusText(halfDuplex, idleText);

    return html`
      <div class="buttons">
        ${halfDuplex.callActive
          ? this._renderButton(
              'mdi:phone-hangup',
              localize('config.live.controls.call.end'),
              { emphasis: 'negative', action: createCallEndAction() },
            )
          : ''}
        <ha-icon-button
          class=${classMap({ talk: true, talking: !microphoneMuted })}
          .label=${talkLabel}
          title=${talkLabel}
          @pointerdown=${this._handleTalkPointerDown}
          @pointerup=${this._handleTalkPointerEnd}
          @pointercancel=${this._handleTalkPointerEnd}
          @lostpointercapture=${this._handleTalkPointerEnd}
          @contextmenu=${(ev: Event) => ev.preventDefault()}
        >
          <advanced-camera-card-icon
            .icon=${{
              icon: unavailable
                ? 'mdi:microphone-message-off'
                : microphoneMuted
                  ? 'mdi:microphone-off'
                  : 'mdi:microphone',
            }}
          ></advanced-camera-card-icon>
        </ha-icon-button>
        <span
          class=${classMap({
            status: true,
            [phase]: true,
            warning: phase === 'talking' && remainingSeconds !== null,
          })}
          role="status"
          aria-live="polite"
          >${statusText}</span
        >
        ${halfDuplex.callActive ? this._renderAudioButton() : ''}
      </div>
    `;
  }

  private _getHalfDuplexStatusText(
    halfDuplex: HalfDuplexCallControls,
    idleText: string,
  ): string {
    const { phase, remainingSeconds } = halfDuplex.status;

    // Held, but the microphone is not live yet: the call is still opening.
    if (this._pushToTalk.isPressed() && (this.microphoneState?.muted ?? true)) {
      return localize(`${HALF_DUPLEX_LOCALIZE_PREFIX}.connecting`);
    }
    if (phase === 'talking' && remainingSeconds !== null) {
      return localize(
        `${HALF_DUPLEX_LOCALIZE_PREFIX}.talking_remaining`,
        '{seconds}',
        String(remainingSeconds),
      );
    }
    if (phase === 'talking' || phase === 'switching') {
      return localize(`${HALF_DUPLEX_LOCALIZE_PREFIX}.${phase}`);
    }
    return halfDuplex.callActive
      ? localize(`${HALF_DUPLEX_LOCALIZE_PREFIX}.listening`)
      : idleText;
  }

  private _handleTalkPointerDown = (ev: PointerEvent): void => {
    // Only the primary button talks, and the press must not also start a
    // carousel drag or a card-wide hold action.
    if (ev.button !== 0) {
      return;
    }
    ev.stopPropagation();
    if (ev.currentTarget instanceof Element) {
      // Keeps the release reported here even if the finger slides off.
      ev.currentTarget.setPointerCapture?.(ev.pointerId);
    }
    this._pushToTalk.press();
  };

  private _handleTalkPointerEnd = (): void => {
    this._pushToTalk.release();
  };

  private _renderAudioButton(): TemplateResult {
    const audioAvailable = this.muted !== undefined;
    const audioMuted = this.muted ?? true;
    return this._renderButton(
      audioMuted ? 'mdi:volume-off' : 'mdi:volume-high',
      audioMuted
        ? localize('config.live.controls.call.unmute_audio')
        : localize('config.live.controls.call.mute_audio'),
      {
        disabled: !audioAvailable,
        handler: () => fireAdvancedCameraCardEvent(this, 'call:mute-toggle'),
      },
    );
  }

  private _handleKeyDown = (ev: KeyboardEvent): void => {
    if (
      this.active &&
      (!this.halfDuplex || this.halfDuplex.callActive) &&
      ev.key === 'Escape'
    ) {
      dispatchActionExecutionRequest(this, { actions: createCallEndAction() });
      ev.stopPropagation();
      ev.preventDefault();
    }
  };

  private _handleAnimationEnd = (ev: AnimationEvent): void => {
    if (hasPopOutAnimationEnded(ev)) {
      this._exiting = false;
    }
  };

  private _renderButton(
    icon: string,
    label: string,
    options?: {
      disabled?: boolean;
      emphasis?: 'negative' | 'positive';
      action?: ActionConfig;
      handler?: () => void;
    },
  ): TemplateResult {
    return html`
      <ha-icon-button
        .label=${label}
        title=${label}
        ?disabled=${!!options?.disabled}
        class=${options?.emphasis ?? ''}
        @click=${() => {
          if (options?.handler) {
            options.handler();
          } else if (options?.action) {
            dispatchActionExecutionRequest(this, { actions: options.action });
          }
        }}
      >
        <advanced-camera-card-icon .icon=${{ icon }}></advanced-camera-card-icon>
      </ha-icon-button>
    `;
  }

  static get styles(): CSSResultGroup {
    return unsafeCSS(callControlsStyle);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'advanced-camera-card-call-controls': AdvancedCameraCardCallControls;
  }
}
