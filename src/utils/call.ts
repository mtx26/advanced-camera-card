import type { CallSession } from '../card-controller/call/types.js';
import type { LiveConfig } from '../config/schema/live.js';

// Whether a call shows as one: while it rings, and in full-duplex mode. An
// answered half-duplex call shows nothing but the talk button, with no end
// button: it neither hides the card's controls nor locks the card, so that the
// user can still leave it.
export const isShownAsCall = (
  call: CallSession | null,
  microphoneConfig: LiveConfig['microphone'] | null,
): boolean => !!call && (!call.answered || microphoneConfig?.mode !== 'half_duplex');
