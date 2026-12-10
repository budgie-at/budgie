import { Trans } from '@lingui/react/macro';
import { use } from 'react';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { ThemeEditorContext } from '../../context/theme-editor.context';
import { findContrastShortfall } from '../../utils/find-contrast-shortfall.util';

import type { ColorRoleEnum } from '@budgie/contracts';

interface Props {
    readonly role: ColorRoleEnum;
}

export const ThemeEditorContrastBadge = ({ role }: Props) => {
    const { palette } = use(ThemeEditorContext);
    const ratio = findContrastShortfall(role, palette.roles);

    if (!isDefined(ratio)) {
        return null;
    }

    const ratioLabel = ratio.toFixed(1);

    return (
        <View className="rounded-full border border-warning-corner bg-warning-background px-md py-xxs">
            <Text className="text-xs font-semibold text-warning-foreground">
                <Trans>Below AA {ratioLabel}:1</Trans>
            </Text>
        </View>
    );
};
