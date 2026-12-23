import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { ReactNode } from 'react';

interface Props {
    readonly children: ReactNode;
}

export const SettledEdgeFadeBand = ({ children }: Props) => {
    const [isLaidOut, setIsLaidOut] = useState(false);

    const handleLayout = () => void setIsLaidOut(true);

    return (
        <View style={StyleSheet.absoluteFill} onLayout={handleLayout}>
            {isLaidOut ? children : null}
        </View>
    );
};
