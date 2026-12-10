import { UiThemeService } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useState } from 'react';

import { isNotEmptyString } from '@rnw-community/shared';

import { Input } from '../../../@generic/component/input/input';
import { testID as testIDProps } from '../../../@generic/utils/test-id.util';
import { AppearancePageSelector } from '../../../app/(tabs)/settings/appearance/appearance-page.selector';
import { runUiThemeAction } from '../../utils/run-ui-theme-action.util';

import type { UiThemeEntityInterface } from '@budgie/contracts';

interface Props {
    readonly theme: Pick<UiThemeEntityInterface, 'id' | 'name'>;
    readonly onDone: () => void;
}

export const ThemeNameInput = ({ theme, onDone }: Props) => {
    const { t } = useLingui();
    const [name, setName] = useState(theme.name);

    const handleBlur = () => {
        const nextName = name.trim();

        if (isNotEmptyString(nextName) && nextName !== theme.name) {
            runUiThemeAction(
                Effect.flatMap(UiThemeService, uiThemeService => uiThemeService.rename(theme.id, nextName)),
                t`Could not rename theme`
            );
        }

        onDone();
    };

    return (
        <Input
            accessibilityLabel={t`Theme name`}
            autoFocus
            maxLength={40}
            onBlur={handleBlur}
            onChangeText={setName}
            returnKeyType="done"
            selectTextOnFocus
            value={name}
            {...testIDProps(AppearancePageSelector.RenameInput(theme.id))}
        />
    );
};
