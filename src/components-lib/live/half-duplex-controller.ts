import type { ReactiveController, ReactiveControllerHost } from 'lit';

import type { MicrophoneHalfDuplexConfig } from '../../config/schema/live.js';
import type { MediaPlayerController } from '../../types.js';
import { Timer } from '../../utils/timer.js';

// `listening`: the camera is heard and the user is not sending.
// `talking`: the user is sending, so the camera audio is muted.
// `switching`: the user stopped talking but the camera is still switching back
// to listening, so its audio stays muted a little longer.
export type HalfDuplexPhase = 'listening' | 'talking' | 'switching';

export interface HalfDuplexStatus {
  phase: HalfDuplexPhase;

  // Whole seconds of talk time left, only once the talk limit warning is due.
  remainingSeconds: number | null;
}

type HalfDuplexControllerOptions = Pick<
  MicrophoneHalfDuplexConfig,
  'listen_delay_seconds' | 'talk_limit_seconds' | 'talk_limit_warning_seconds'
>;

/**
 * Drives the inbound audio of a half-duplex camera from the microphone state.
 *
 * Such a camera silences its own microphone while it receives the user's voice,
 * so there is nothing to hear while talking -- except the tail of the user's
 * own words once the camera hands back. The camera audio is therefore muted
 * while talking and only unmuted a configurable delay after the user stops.
 * Talking is also time-limited (the camera bridge cuts a long talk off), with a
 * countdown before the limit.
 */
export class HalfDuplexController implements ReactiveController {
  private _host: ReactiveControllerHost;
  private _talkLimitCallback: () => void;

  private _options: HalfDuplexControllerOptions | null = null;
  private _mediaPlayerController: MediaPlayerController | null = null;

  private _phase: HalfDuplexPhase = 'listening';
  private _talkStart: Date | null = null;

  // Whether the camera audio was audible before talking began and so should be
  // restored afterwards. A camera the user had deliberately muted stays muted.
  private _restoreAudio = false;

  private _listenTimer = new Timer();
  private _talkLimitTimer = new Timer();
  private _countdownTimer = new Timer();

  constructor(host: ReactiveControllerHost, talkLimitCallback: () => void) {
    this._host = host;
    this._talkLimitCallback = talkLimitCallback;
    host.addController(this);
  }

  public setOptions(options: HalfDuplexControllerOptions): void {
    this._options = options;
  }

  public setMediaPlayerController(controller: MediaPlayerController | null): void {
    this._mediaPlayerController = controller;
  }

  public getStatus(): HalfDuplexStatus {
    return {
      phase: this._phase,
      remainingSeconds: this._getRemainingSecondsIfWarning(),
    };
  }

  public async setMicrophoneMuted(muted: boolean): Promise<void> {
    if (!muted && this._phase !== 'talking') {
      await this._startTalking();
    } else if (muted && this._phase === 'talking') {
      this._stopTalking();
    }
  }

  public hostDisconnected(): void {
    this._stopTimers();
    this._phase = 'listening';
    this._talkStart = null;
    this._restoreAudio = false;
  }

  private async _startTalking(): Promise<void> {
    // Talking again before the camera switched back: the audio is still muted
    // from the previous talk, and what to restore was decided then.
    const wasSwitching = this._phase === 'switching';
    this._listenTimer.stop();

    this._phase = 'talking';
    this._talkStart = new Date();
    this._startTalkTimers();
    this._host.requestUpdate();

    const player = this._mediaPlayerController;
    if (!wasSwitching && player) {
      this._restoreAudio = !player.isMuted();
    }
    await player?.mute();
  }

  private _stopTalking(): void {
    this._talkLimitTimer.stop();
    this._countdownTimer.stop();
    this._talkStart = null;

    const delay = this._options?.listen_delay_seconds ?? 0;
    if (delay > 0) {
      this._phase = 'switching';
      this._listenTimer.start(delay, () => void this._startListening());
    } else {
      void this._startListening();
    }
    this._host.requestUpdate();
  }

  private async _startListening(): Promise<void> {
    this._phase = 'listening';
    this._host.requestUpdate();

    const restoreAudio = this._restoreAudio;
    this._restoreAudio = false;
    if (restoreAudio) {
      await this._mediaPlayerController?.unmute();
    }
  }

  private _startTalkTimers(): void {
    const options = this._options;
    if (!options || options.talk_limit_seconds <= 0) {
      return;
    }
    this._talkLimitTimer.start(options.talk_limit_seconds, () =>
      this._talkLimitCallback(),
    );

    // Only the countdown needs re-rendering every second.
    if (options.talk_limit_warning_seconds > 0) {
      this._countdownTimer.startRepeated(1, () => this._host.requestUpdate());
    }
  }

  private _getRemainingSecondsIfWarning(): number | null {
    const limit = this._options?.talk_limit_seconds ?? 0;
    const warning = this._options?.talk_limit_warning_seconds ?? 0;
    if (this._phase !== 'talking' || !this._talkStart || limit <= 0 || warning <= 0) {
      return null;
    }
    const elapsedSeconds = (new Date().getTime() - this._talkStart.getTime()) / 1000;
    const remaining = Math.max(0, Math.ceil(limit - elapsedSeconds));
    return remaining <= warning ? remaining : null;
  }

  private _stopTimers(): void {
    this._listenTimer.stop();
    this._talkLimitTimer.stop();
    this._countdownTimer.stop();
  }
}
