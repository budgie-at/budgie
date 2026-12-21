import { useLingui } from '@lingui/react/macro';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { BottomChromeInsetProvider, CollapsibleHeaderBackdrop, ScreenChromeFrame } from '@rnw-community/react-native-screen-chrome';
import { isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { CollapsibleChromeHeader } from '../../../@generic/component/collapsible-chrome-header/collapsible-chrome-header';
import { GoBackButton } from '../../../@generic/component/go-back-button/go-back-button';
import { GroupedSurface } from '../../../@generic/component/grouped-surface/grouped-surface';
import { CHROME_TITLE_TEXT_PROPS } from '../../../@generic/constant/chrome-title-text-props.constant';
import { SCREEN_CHROME_HEADER_SCROLL_ANIMATION } from '../../../@generic/constant/screen-chrome-config.constant';
import { TestIDPartEnum } from '../../../@generic/enum/test-id-part.enum';
import { useIconSearchCatalog } from '../../../@generic/hook/use-icon-search-catalog.hook';
import { ScreenChromeThemeProvider } from '../../../@generic/provider/screen-chrome-theme.provider';
import { goBackOrReplace } from '../../../@generic/utils/go-back-or-replace.util';
import { testID as testIDProps } from '../../../@generic/utils/test-id.util';
import { CategoryIconsList } from '../../../category/components/category-icons-list/category-icons-list';
import { useSearchCategoriesQuery } from '../../../category/query/use-search-categories.query';
import { needsIconChoice } from '../../../category/utils/needs-icon-choice.util';

import { CategoryIconsPageSelector } from './category-icons-page.selector';

const handleGoBack = () => void goBackOrReplace('/settings/categories');

export default function CategoryIconsPage() {
    const { t } = useLingui();
    const { categories, isLoading, isFailure, retry } = useSearchCategoriesQuery('', false);
    const [hadCategoriesToFix, setHadCategoriesToFix] = useState(false);
    const catalog = useIconSearchCatalog();

    const categoriesWithDefaultIcon = (categories ?? []).filter(category => needsIconChoice(category, catalog.entries));
    const isRead = !isLoading && !catalog.isLoading && !isFailure && !catalog.isFailure;
    const isAllFixed = isRead && hadCategoriesToFix && isEmptyArray(categoriesWithDefaultIcon);

    if (isRead && isNotEmptyArray(categoriesWithDefaultIcon) && !hadCategoriesToFix) {
        setHadCategoriesToFix(true);
    }

    useEffect(() => {
        if (isAllFixed) {
            handleGoBack();
        }
    }, [isAllFixed]);

    const handleRetry = () => {
        retry();
        catalog.retry();
    };
    const isAnyFailure = isFailure || catalog.isFailure;
    const title = t`Category icons`;

    return (
        <GroupedSurface>
            <ScreenChromeThemeProvider>
                <BottomChromeInsetProvider>
                    <ScreenChromeFrame>
                        <CategoryIconsList
                            categories={categoriesWithDefaultIcon}
                            isRead={isRead}
                            isFailure={isAnyFailure}
                            isAllFixed={isAllFixed}
                            onRetry={handleRetry}
                            testID={CategoryIconsPageSelector.Container}
                        />

                        <CollapsibleHeaderBackdrop scrollAnimation={SCREEN_CHROME_HEADER_SCROLL_ANIMATION} />

                        <CollapsibleChromeHeader
                            {...testIDProps(CategoryIconsPageSelector.Container, TestIDPartEnum.HEADER)}
                            leading={<GoBackButton onPress={handleGoBack} />}
                            expandedTitle={
                                <View className="gap-y-xs">
                                    <Text className="text-primary font-medium text-3xl" {...CHROME_TITLE_TEXT_PROPS}>
                                        {title}
                                    </Text>
                                </View>
                            }
                            collapsedTitle={
                                <View className="items-center">
                                    <Text className="text-primary text-lg font-semibold text-center" {...CHROME_TITLE_TEXT_PROPS}>
                                        {title}
                                    </Text>
                                </View>
                            }
                        />
                    </ScreenChromeFrame>
                </BottomChromeInsetProvider>
            </ScreenChromeThemeProvider>
        </GroupedSurface>
    );
}
