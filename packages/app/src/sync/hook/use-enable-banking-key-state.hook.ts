import * as Effect from 'effect/Effect';
import { useState } from 'react';

import { getErrorMessage, isDefined } from '@rnw-community/shared';

import { EnableBankingConnectionService } from '../service/enable-banking-connection.service';
import { parseEnableBankingApplicationId } from '../utils/parse-enable-banking-application-id.util';

import { useExplainEnableBankingError } from './use-explain-enable-banking-error.hook';

const saveEnableBankingKey = (keyApplicationId: string, pem: string | null, onSaved: () => void) =>
    Effect.gen(function* () {
        if (isDefined(pem)) {
            yield* Effect.flatMap(EnableBankingConnectionService, connection => connection.saveKey(keyApplicationId, pem));
            onSaved();
        }
    });

export const useEnableBankingKeyState = () => {
    const explainError = useExplainEnableBankingError();
    const [applicationId, setApplicationId] = useState('');
    const [pickedPem, setPickedPem] = useState<string | null>(null);
    const [isKeySaved, setIsKeySaved] = useState(false);
    const [keyError, setKeyError] = useState<string | null>(null);

    const parsedApplicationId = parseEnableBankingApplicationId(applicationId);
    const isKeyPicked = isDefined(pickedPem) || isKeySaved;

    return {
        applicationId,
        parsedApplicationId,
        pickedPem,
        isKeyPicked,
        keyError,
        isContinueDisabled: !isDefined(parsedApplicationId) || !isKeyPicked,
        handleApplicationIdChange: (value: string) => {
            setApplicationId(value);
            setIsKeySaved(false);
            setKeyError(null);
        },
        findSavedKey: Effect.flatMap(EnableBankingConnectionService, connection => connection.findSavedApplicationId()).pipe(
            Effect.tap(savedApplicationId =>
                Effect.sync(() => {
                    if (isDefined(savedApplicationId)) {
                        setApplicationId(savedApplicationId);
                        setIsKeySaved(true);
                    }
                })
            )
        ),
        reportKeyError: (error: unknown) => {
            setKeyError(getErrorMessage(explainError(error)));
        },
        pickKey: Effect.flatMap(EnableBankingConnectionService, connection => connection.pickKeyFile()).pipe(
            Effect.tap(picked =>
                Effect.sync(() => {
                    if (isDefined(picked)) {
                        setKeyError(null);
                        setPickedPem(picked.pem);
                        setIsKeySaved(false);
                        if (isDefined(picked.applicationId)) {
                            setApplicationId(picked.applicationId);
                        }
                    }
                })
            )
        ),
        saveKey: (keyApplicationId: string, pem: string | null) =>
            saveEnableBankingKey(keyApplicationId, pem, () => {
                setPickedPem(null);
                setIsKeySaved(true);
            })
    };
};
