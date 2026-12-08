import { AiModelUnavailableReasonEnum } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import * as Stream from 'effect/Stream';

import { AppleAvailabilityStatusEnum } from '../../../modules/apple-foundation-models/src/apple-availability-status.enum';
import { appAtomRuntime } from '../../@generic/runtime/app.runtime';
import { AppleFoundationModelsAvailabilityService } from '../../ai/service/apple-foundation-models-availability.service';
import { settingsAtom } from '../../settings/constants/settings-atoms.constant';

import { APPLE_UNAVAILABLE_REASON_MAP } from './apple-unavailable-reason-map.constant';

import type { AppleIntelligenceAvailabilityInterface } from '../interface/apple-intelligence-availability.interface';

const DEFAULT_AVAILABILITY: AppleIntelligenceAvailabilityInterface = {
    isAvailable: false,
    isLanguageSupported: false,
    reason: AiModelUnavailableReasonEnum.PLATFORM
};

const settingsLanguageAtom = Atom.map(settingsAtom, settings => settings.language);

const appleAvailabilityResultAtom = Atom.keepAlive(
    appAtomRuntime.atom(get => {
        const language = get(settingsLanguageAtom);

        return Stream.unwrap(
            Effect.map(AppleFoundationModelsAvailabilityService, availabilityService =>
                availabilityService.changes.pipe(
                    Stream.mapEffect(availability =>
                        Effect.map(
                            availabilityService.supportsLanguage(language),
                            (isLanguageSupported): AppleIntelligenceAvailabilityInterface =>
                                availability.status === AppleAvailabilityStatusEnum.AVAILABLE
                                    ? { isAvailable: true, isLanguageSupported, reason: null }
                                    : {
                                          isAvailable: false,
                                          isLanguageSupported,
                                          reason: APPLE_UNAVAILABLE_REASON_MAP[availability.reason]
                                      }
                        )
                    )
                )
            )
        );
    })
);

export const appleIntelligenceAvailabilityAtom = Atom.map(appleAvailabilityResultAtom, result =>
    AsyncResult.getOrElse(result, () => DEFAULT_AVAILABILITY)
);

export const isAppleIntelligenceAvailabilityKnownAtom = Atom.map(appleAvailabilityResultAtom, AsyncResult.isSuccess);
