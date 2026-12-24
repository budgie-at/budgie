import { logAndContinue } from '@budgie/contracts';
import { i18n } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { Linking } from 'react-native';
import Toast from 'react-native-toast-message';

import { Button } from '../../../@generic/component/button/button';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';

interface Props {
    readonly testID: string;
}

const openShortcutsApp = Effect.gen(function* () {
    if (!(yield* Effect.promise(() => Linking.canOpenURL('shortcuts://')))) {
        Toast.show({
            type: 'error',
            text1: i18n._(msg`Could not open Shortcuts`),
            text2: i18n._(msg`Shortcuts is not available on this device.`)
        });

        return;
    }

    yield* Effect.promise(() => Linking.openURL('shortcuts://'));
});

export const ApplePayCaptureOpenShortcutsButton = ({ testID }: Props) => {
    const { t } = useLingui();

    const handlePressOpenShortcuts = () =>
        void appRuntime.runFork(logAndContinue(openShortcutsApp.pipe(toastOnFailure(t`Could not open Shortcuts`))));

    return (
        <Button
            testID={testID}
            onPress={handlePressOpenShortcuts}
            content={t`Open Shortcuts`}
            variant="cta"
            className="min-h-[48px] rounded-full py-lg"
        />
    );
};
