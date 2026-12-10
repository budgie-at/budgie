import { Text, View } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { GroupedListSectionTitle } from '../../../@generic/component/grouped-list-section-title/grouped-list-section-title';

import type { ReactNode } from 'react';

interface Props {
    readonly title: string;
    readonly footer?: string;
    readonly children: ReactNode;
}

export const ThemeGallerySection = ({ title, footer, children }: Props) => (
    <View>
        <GroupedListSectionTitle title={title} />
        <View className="flex-row flex-wrap justify-between gap-y-xl px-xl">{children}</View>
        {isNotEmptyString(footer) ? (
            <Text className="px-3xl pt-md text-[13px] leading-[18px] text-secondary-foreground" maxFontSizeMultiplier={1.5}>
                {footer}
            </Text>
        ) : null}
    </View>
);
