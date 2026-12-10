import { Text } from 'react-native';

interface Props {
    readonly title: string;
}

export const ThemeCardTitle = ({ title }: Props) => (
    <Text className="text-sm font-medium text-primary" numberOfLines={1} maxFontSizeMultiplier={1.5}>
        {title}
    </Text>
);
