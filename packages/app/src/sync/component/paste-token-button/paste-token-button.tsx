import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { getStringAsync } from 'expo-clipboard';
import Toast from 'react-native-toast-message';

import { isNotEmptyString } from '@rnw-community/shared';

import { Button } from '../../../@generic/component/button/button';
import { MAX_CHROME_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-chrome-font-size-multiplier.constant';
import { useSingleFlight } from '../../../@generic/hook/use-single-flight.hook';
import { cn } from '../../../@generic/utils/cn.util';
import { isLikelyMonoToken } from '../../type-guard/is-likely-mono-token.type-guard';

interface Props {
    readonly onPaste: (token: string) => void;
    readonly testID?: string;
    readonly className?: string;
}

export const PasteTokenButton = ({ onPaste, testID, className }: Props) => {
    const { t } = useLingui();

    const { run } = useSingleFlight();

    const handlePress = () =>
        run(
            Effect.gen(function* () {
                const clipboardContent = yield* Effect.promise(() => getStringAsync());

                if (!isNotEmptyString(clipboardContent)) {
                    Toast.show({ type: 'info', text1: t`Clipboard is empty` });

                    return;
                }

                const trimmedToken = clipboardContent.trim();

                if (!isLikelyMonoToken(trimmedToken)) {
                    Toast.show({ type: 'error', text1: t`Clipboard doesn't contain a valid Monobank token` });

                    return;
                }

                onPaste(trimmedToken);
            })
        );

    return (
        <Button
            className={cn('min-h-[44px] min-w-[44px]', className)}
            leftIcon={UserIconNameEnum.ClipboardPaste}
            content={t`Paste`}
            size="sm"
            variant="secondary"
            maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER}
            onPress={handlePress}
            testID={testID}
        />
    );
};
