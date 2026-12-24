import { useAtomValue } from '@effect/atom-react/Hooks';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { isDefined } from '@rnw-community/shared';

import { FALLBACK_REICON_GLYPH } from '../../constant/fallback-reicon-glyph.constant';
import { reiconCatalogGlyphsAtom } from '../../constant/reicon-catalog-glyphs-atom.constant';
import { IconSelector } from '../icon/icon.selector';
import { ReiconGlyphSvg } from '../reicon-glyph-svg/reicon-glyph-svg';

import type { ReiconGlyphPathTupleType } from '../../type/reicon-glyph-path-tuple.type';
import type { ReiconIconNameEnum } from '@budgie/contracts';
import type { IconProps } from 'reicon-react-native';
import type { ApplyUniwind } from 'uniwind';

type Props = ApplyUniwind<Omit<IconProps, 'secondaryColor' | 'weight'>> & {
    readonly reiconIcon: ReiconIconNameEnum;
};

const EMPTY_PATHS: readonly ReiconGlyphPathTupleType[] = [];

export const LazyReiconIcon = ({ reiconIcon, size = 24, strokeWidth, testID, ...rest }: Props) => {
    const catalogResult = useAtomValue(reiconCatalogGlyphsAtom);

    if (AsyncResult.isInitial(catalogResult)) {
        return <ReiconGlyphSvg paths={EMPTY_PATHS} size={size} strokeWidth={strokeWidth} testID={testID} {...rest} />;
    }

    const glyph = AsyncResult.isSuccess(catalogResult) ? catalogResult.value[reiconIcon] : null;
    const paths = glyph ?? FALLBACK_REICON_GLYPH;
    const svgTestID = isDefined(glyph) ? testID : IconSelector.Fallback;

    return <ReiconGlyphSvg paths={paths} size={size} strokeWidth={strokeWidth} testID={svgTestID} {...rest} />;
};
