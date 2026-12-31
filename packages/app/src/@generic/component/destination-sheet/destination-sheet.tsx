import { Text, View } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { MAX_CHROME_FONT_SIZE_MULTIPLIER } from '../../constant/max-chrome-font-size-multiplier.constant';
import { SheetSurface } from '../sheet-surface/sheet-surface';
import { SheetTitleRow } from '../sheet-title-row/sheet-title-row';

import type { ReactNode } from 'react';

interface Props {
    readonly title: string;
    readonly description: string | undefined;
    readonly searchRow: ReactNode;
    readonly footer: ReactNode;
    readonly children: ReactNode;
}

export const DestinationSheet = (props: Props) => {
    const { title, description, searchRow, footer, children } = props;

    return (
        <SheetSurface
            footer={footer}
            header={
                <View className="gap-y-[10px] pb-[6px]">
                    <SheetTitleRow title={title} />
                    {isNotEmptyString(description) ? (
                        <Text
                            className="text-secondary-foreground text-center text-[15px] leading-[20px]"
                            maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER}
                        >
                            {description}
                        </Text>
                    ) : null}
                    {searchRow}
                </View>
            }
        >
            {children}
        </SheetSurface>
    );
};
