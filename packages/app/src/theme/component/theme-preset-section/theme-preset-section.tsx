import { PresetThemeCard } from '../preset-theme-card/preset-theme-card';
import { ThemeGallerySection } from '../theme-gallery-section/theme-gallery-section';

import type { ThemePresetEnum } from '@budgie/contracts';

interface Props {
    readonly title: string;
    readonly presetKeys: readonly ThemePresetEnum[];
    readonly selectedKey: ThemePresetEnum | null;
}

export const ThemePresetSection = ({ title, presetKeys, selectedKey }: Props) => (
    <ThemeGallerySection title={title}>
        {presetKeys.map(presetKey => (
            <PresetThemeCard key={presetKey} presetKey={presetKey} isSelected={presetKey === selectedKey} />
        ))}
    </ThemeGallerySection>
);
