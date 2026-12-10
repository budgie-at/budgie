import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { View } from 'react-native';

import { FixedChromePage } from '../../../../@generic/component/fixed-chrome-page/fixed-chrome-page';
import { GoBackButton } from '../../../../@generic/component/go-back-button/go-back-button';

const handleGoBack = () => void router.back();

export default function AppearanceEditorScreen() {
    const { t } = useLingui();

    return (
        <FixedChromePage title={t`Customize theme`} leading={<GoBackButton onPress={handleGoBack} />}>
            <View />
        </FixedChromePage>
    );
}
