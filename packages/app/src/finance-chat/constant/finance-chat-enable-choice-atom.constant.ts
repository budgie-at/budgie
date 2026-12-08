import { AiLanguageModelEnum } from '@budgie/contracts';
import * as Equal from 'effect/Equal';
import * as Atom from 'effect/reactivity/Atom';

import { aiModelDownloadSnapshotAtom } from '../../ai/constant/ai-snapshot-atoms.constant';
import { appleIntelligenceAvailabilityAtom } from '../../ai/constant/apple-intelligence-availability-atom.constant';
import { recommendedAiLanguageModelAtom } from '../../ai/constant/recommended-ai-language-model-atom.constant';
import { AiSubsystemNameEnum } from '../../ai/enum/ai-subsystem-name.enum';
import { isAiLanguageModelUsable } from '../../ai/utils/is-ai-language-model-usable.util';
import { settingsAtom } from '../../settings/constants/settings-atoms.constant';

export const financeChatEnableChoiceAtom = Atom.make(get => {
    const settings = get(settingsAtom);
    const model =
        settings.isAiVoiceInputEnabled || settings.isAiTranslationsEnabled ? settings.aiLanguageModel : get(recommendedAiLanguageModelAtom);
    const isLiteDownloaded = get(aiModelDownloadSnapshotAtom).models[AiSubsystemNameEnum.CHAT].isComplete;
    const canEnableInstantly =
        model === AiLanguageModelEnum.APPLE_FOUNDATION
            ? isAiLanguageModelUsable(model, get(appleIntelligenceAvailabilityAtom))
            : isLiteDownloaded;

    return { isAiChatEnabled: settings.isAiChatEnabled, model, isLiteDownloaded, canEnableInstantly };
}).pipe(Atom.withEquality(Equal.equals));
