import { t } from '@lingui/core/macro';
import * as Equal from 'effect/Equal';
import * as Atom from 'effect/reactivity/Atom';

import { settingsAtom } from '../../settings/constants/settings-atoms.constant';
import { AiSystemUmbrellaStateEnum } from '../enum/ai-system-umbrella-state.enum';
import { AppleIntelligenceUnavailableError } from '../error/apple-intelligence-unavailable.error';
import { buildSubsystemSnapshot } from '../utils/build-subsystem-snapshot.util';
import { getAiErrorMessage } from '../utils/get-ai-error-message.util';
import { isAiLanguageModelUsable } from '../utils/is-ai-language-model-usable.util';

import { translationDrainerSnapshotAtom, translationProgressSnapshotAtom } from './ai-snapshot-atoms.constant';
import { aiUmbrellaStatusAtom } from './ai-umbrella-status-atom.constant';
import {
    appleIntelligenceAvailabilityAtom,
    isAppleIntelligenceAvailabilityKnownAtom
} from './apple-intelligence-availability-atom.constant';
import { EMPTY_SUBSYSTEM_SNAPSHOT } from './empty-subsystem-snapshot.constant';

export const aiTranslationStatusAtom = Atom.make(get =>
    get(aiUmbrellaStatusAtom).state === AiSystemUmbrellaStateEnum.HEALTHY
        ? buildSubsystemSnapshot(
              get(translationDrainerSnapshotAtom),
              get(translationProgressSnapshotAtom),
              {
                  boosting: t`Rebuilding translations`,
                  working: t`Translating categories and tags`,
                  ready: t`Translations ready`
              },
              get(isAppleIntelligenceAvailabilityKnownAtom) &&
                  !isAiLanguageModelUsable(get(settingsAtom).aiLanguageModel, get(appleIntelligenceAvailabilityAtom))
                  ? getAiErrorMessage(AppleIntelligenceUnavailableError.make({}))
                  : null
          )
        : EMPTY_SUBSYSTEM_SNAPSHOT
).pipe(Atom.withEquality(Equal.equals));
