import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { Modal, Text, View } from 'react-native';
import WebView from 'react-native-webview';

import { Button } from '../../../@generic/component/button/button';
import { SyncGuideStep } from '../sync-guide-step/sync-guide-step';

interface Props {
    readonly url: string;
    readonly label: string;
    readonly detail: string;
    readonly modalTitle: string;
}

export const SyncTokenPageStep = ({ url, label, detail, modalTitle }: Props) => {
    const { t } = useLingui();
    const [isWebViewVisible, setIsWebViewVisible] = useState(false);

    const webViewSource = { uri: url };
    const handleOpenWebView = () => void setIsWebViewVisible(true);
    const handleCloseWebView = () => void setIsWebViewVisible(false);

    return (
        <>
            <SyncGuideStep number={1} detail={detail} onPress={handleOpenWebView}>
                {label}
            </SyncGuideStep>

            <Modal animationType="slide" visible={isWebViewVisible} onRequestClose={handleCloseWebView}>
                <View className="flex-1 pt-14 bg-primary-reverse">
                    <View className="flex-row items-center justify-between p-md ">
                        <Text className="text-primary">{modalTitle}</Text>
                        <Button variant="ghost" onPress={handleCloseWebView} content={t`Close`} />
                    </View>
                    <WebView<object> source={webViewSource} />
                </View>
            </Modal>
        </>
    );
};
