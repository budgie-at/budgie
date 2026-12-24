import Svg, { Path } from 'react-native-svg';
import { withUniwind } from 'uniwind';

import { isDefined } from '@rnw-community/shared';

import { REICON_GLYPH_STYLES } from '../../constant/reicon-core-glyphs.constant';

import type { ReiconGlyphPathTupleType } from '../../type/reicon-glyph-path-tuple.type';
import type { IconProps } from 'reicon-react-native';
import type { ApplyUniwind } from 'uniwind';

type Props = ApplyUniwind<Omit<IconProps, 'secondaryColor' | 'weight'>> & {
    readonly paths: readonly ReiconGlyphPathTupleType[];
};

const StyledSvg = withUniwind(Svg);

export const ReiconGlyphSvg = ({ paths, size = 24, strokeWidth, testID, ...rest }: Props) => (
    <StyledSvg width={size} height={size} viewBox="0 0 24 24" fill="none" {...rest} testID={testID}>
        {paths.map(([styleIndex, pathData], index) => {
            const style = REICON_GLYPH_STYLES[styleIndex];

            return (
                <Path
                    key={index}
                    {...style}
                    d={pathData}
                    {...(isDefined(strokeWidth) && isDefined(style['strokeWidth']) && { strokeWidth })}
                />
            );
        })}
    </StyledSvg>
);
