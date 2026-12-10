import { ThemeModeEnum, ThemePresetEnum } from '@budgie/contracts';
import { Trans } from '@lingui/react/macro';
import { use } from 'react';
import { Text } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { ThemeEditorContext } from '../../context/theme-editor.context';

export const ThemeEditorNotice = () => {
    const { source } = use(ThemeEditorContext);
    const isFirstEditOfDefault = source.basePresetKey === ThemePresetEnum.DEFAULT_SYSTEM && !isDefined(source.customThemeId);

    if (!isFirstEditOfDefault) {
        return null;
    }

    return (
        <Text className="px-3xl text-[13px] leading-[18px] text-secondary-foreground">
            {source.mode === ThemeModeEnum.DARK ? (
                <Trans>Creates a Dark theme based on Default</Trans>
            ) : (
                <Trans>Creates a Light theme based on Default</Trans>
            )}
        </Text>
    );
};
