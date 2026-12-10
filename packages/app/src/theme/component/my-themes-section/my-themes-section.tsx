import { useLingui } from '@lingui/react/macro';

import { isNotEmptyArray } from '@rnw-community/shared';

import { useCustomThemesQuery } from '../../query/use-custom-themes.query';
import { CustomThemeCard } from '../custom-theme-card/custom-theme-card';
import { ThemeGallerySection } from '../theme-gallery-section/theme-gallery-section';

import type { UiThemeEntityInterface } from '@budgie/contracts';

interface Props {
    readonly selectedThemeId: UiThemeEntityInterface['id'] | null;
}

export const MyThemesSection = ({ selectedThemeId }: Props) => {
    const { t } = useLingui();
    const customThemes = useCustomThemesQuery();

    if (!isNotEmptyArray(customThemes)) {
        return null;
    }

    return (
        <ThemeGallerySection title={t`My themes`} footer={t`Themes are stored on this device only.`}>
            {customThemes.map(theme => (
                <CustomThemeCard key={theme.id} theme={theme} isSelected={theme.id === selectedThemeId} />
            ))}
        </ThemeGallerySection>
    );
};
