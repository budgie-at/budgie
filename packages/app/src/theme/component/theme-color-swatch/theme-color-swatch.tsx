import { View } from 'react-native';

interface Props {
    readonly color: string;
}

export const ThemeColorSwatch = ({ color }: Props) => {
    const style = { backgroundColor: color };

    return <View className="size-[28px] rounded-full border border-corner" style={style} />;
};
