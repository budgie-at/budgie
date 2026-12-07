import { AiLanguageModelEnum } from '@budgie/contracts';
import { t } from '@lingui/core/macro';
import * as Equal from 'effect/Equal';
import * as Atom from 'effect/reactivity/Atom';

import { settingsAtom } from '../../settings/constants/settings-atoms.constant';
import { AiSystemUmbrellaStateEnum } from '../enum/ai-system-umbrella-state.enum';
import { AppleIntelligenceUnavailableError } from '../error/apple-intelligence-unavailable.error';
import { buildSubsystemSnapshot } from '../utils/build-subsystem-snapshot.util';
import { getAiErrorMessage } from '../utils/get-ai-error-message.util';

import { translationDrainerSnapshotAtom, translationProgressSnapshotAtom } from './ai-snapshot-atoms.constant';
import { aiUmbrellaStatusAtom } from './ai-umbrella-status-atom.constant';
import { appleIntelligenceAvailabilityAtom } from './apple-intelligence-availability-atom.constant';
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
              get(settingsAtom).aiLanguageModel === AiLanguageModelEnum.APPLE_FOUNDATION &&
                  !get(appleIntelligenceAvailabilityAtom).isAvailable
                  ? getAiErrorMessage(AppleIntelligenceUnavailableError.make({}))
                  : null
          )
        : EMPTY_SUBSYSTEM_SNAPSHOT
).pipe(Atom.withEquality(Equal.equals));
