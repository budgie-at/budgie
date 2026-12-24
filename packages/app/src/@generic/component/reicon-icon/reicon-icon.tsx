import { isDefined } from '@rnw-community/shared';

import { FALLBACK_REICON_GLYPH } from '../../constant/fallback-reicon-glyph.constant';
import { getCachedReiconCatalogGlyphs } from '../../constant/reicon-catalog-glyphs-atom.constant';
import { resolveReiconIcon } from '../../utils/resolve-reicon-icon.util';
import { resolveSyncReiconGlyph } from '../../utils/resolve-sync-reicon-glyph.util';
import { IconSelector } from '../icon/icon.selector';
import { LazyReiconIcon } from '../lazy-reicon-icon/lazy-reicon-icon';
import { ReiconGlyphSvg } from '../reicon-glyph-svg/reicon-glyph-svg';

import type { ReiconIconNameEnum, UserIconNameEnum } from '@budgie/contracts';
import type { IconProps, IconWeight } from 'reicon-react-native';
import type { ApplyUniwind } from 'uniwind';

type Props = ApplyUniwind<Omit<IconProps, 'secondaryColor' | 'weight'>> &
    (
        | { readonly icon: UserIconNameEnum | ReiconIconNameEnum; readonly weight?: never }
        | { readonly icon: ReiconIconNameEnum.STAR; readonly weight: IconWeight }
    );

export const ReiconIcon = ({ icon, size = 24, weight, strokeWidth, testID, ...rest }: Props) => {
    const reiconIcon = resolveReiconIcon(icon);
    const syncGlyph = resolveSyncReiconGlyph(reiconIcon, weight);

    if (isDefined(syncGlyph)) {
        return <ReiconGlyphSvg paths={syncGlyph} size={size} strokeWidth={strokeWidth} testID={testID} {...rest} />;
    }

    if (isDefined(getCachedReiconCatalogGlyphs())) {
        return (
            <ReiconGlyphSvg paths={FALLBACK_REICON_GLYPH} size={size} strokeWidth={strokeWidth} testID={IconSelector.Fallback} {...rest} />
        );
    }

    return <LazyReiconIcon reiconIcon={reiconIcon} size={size} strokeWidth={strokeWidth} testID={testID} {...rest} />;
};
