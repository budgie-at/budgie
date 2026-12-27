import { View } from 'react-native';

import { ScreenChromeHeader } from '@rnw-community/react-native-screen-chrome';

import { GoBackButton } from '../../../@generic/component/go-back-button/go-back-button';
import { ScreenHeaderBackdrop } from '../../../@generic/component/screen-header-backdrop/screen-header-backdrop';
import { RecurringDetailEditButton } from '../recurring-detail-edit-button/recurring-detail-edit-button';
import { RecurringDetailMenu } from '../recurring-detail-menu/recurring-detail-menu';
import { RecurringDetailNavTitle } from '../recurring-detail-nav-title/recurring-detail-nav-title';

import type { RecurringSeriesListItemInterface } from '@budgie/recurring';
import type { DerivedValue } from 'react-native-reanimated';

interface Props {
    readonly series: RecurringSeriesListItemInterface;
    readonly titleRange: DerivedValue<readonly [number, number]>;
    readonly onGoBack: () => void;
}

export const RecurringDetailHeader = ({ series, titleRange, onGoBack }: Props) => (
    <>
        <ScreenHeaderBackdrop />
        <RecurringDetailNavTitle title={series.title} range={titleRange} />
        <ScreenChromeHeader>
            <GoBackButton onPress={onGoBack} />
            <View className="flex-row items-center gap-x-lg">
                <RecurringDetailMenu series={series} />
                <RecurringDetailEditButton seriesId={series.id} />
            </View>
        </ScreenChromeHeader>
    </>
);
