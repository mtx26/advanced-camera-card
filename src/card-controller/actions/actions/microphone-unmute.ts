import type { GeneralActionConfig } from '../../../config/schema/actions/custom/general';
import type { CardActionsAPI } from '../../types';
import { AdvancedCameraCardAction } from './base';

export class MicrophoneUnmuteAction extends AdvancedCameraCardAction<GeneralActionConfig> {
  public async execute(api: CardActionsAPI): Promise<void> {
    await super.execute(api);

    const microphoneManager = api.getMicrophoneManager();
    const callManager = api.getCallManager();

    // In half-duplex mode talking is the only reason to have a call, so the
    // first press opens one on the current camera rather than asking the user
    // to start a call first. The call is then kept open so later presses are
    // instant.
    if (
      api.getConfigManager().getConfig()?.live.microphone.mode === 'half_duplex' &&
      !callManager.isActive()
    ) {
      const muteGeneration = microphoneManager.getMuteGeneration();
      if (!(await callManager.start())) {
        return;
      }
      // Released (or toggled off) while the call was opening: talking now would
      // leave the user transmitting without holding the button.
      if (microphoneManager.getMuteGeneration() !== muteGeneration) {
        return;
      }
    }

    await microphoneManager.unmute();
  }
}
