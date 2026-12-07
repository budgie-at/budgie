import { Text, View } from 'react-native';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { Input } from '../../../@generic/component/input/input';
import { ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-primary-max-font-size-multiplier.constant';
import { SettingsRowIcon } from '../../../settings/components/settings-row-icon/settings-row-icon';

import type { UserIconType } from '@budgie/contracts';
import type { ReactNode } from 'react';

interface Props {
    readonly icon: UserIconType;
    readonly title: string;
    readonly value: string;
    readonly onChangeText: (value: string) => void;
    readonly placeholder: string;
    readonly secureTextEntry?: boolean;
    readonly right?: ReactNode;
    readonly testID?: string;
}

export const SyncCredentialRow = ({ icon, title, value, onChangeText, placeholder, secureTextEntry, right, testID }: Props) => (
    <GroupedListRow
        left={<SettingsRowIcon icon={icon} variant="secondary" />}
        title={
            <View className="flex-row items-center gap-x-xl">
                <View className="min-w-0 flex-1 gap-y-xxs">
                    <Text
                        className="text-primary text-[17px]"
                        numberOfLines={2}
                        maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                    >
                        {title}
                    </Text>
                    <Input
                        value={value}
                        onChangeText={onChangeText}
                        placeholder={placeholder}
                        accessibilityLabel={title}
                        autoCapitalize="none"
                        autoCorrect={false}
                        spellCheck={false}
                        autoComplete="off"
                        textContentType="none"
                        importantForAutofill="no"
                        secureTextEntry={secureTextEntry}
                        maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                        borderless
                        className="-my-[13px] h-auto min-h-[44px] px-0 text-[13px]"
                        testID={testID}
                    />
                </View>
                {right}
            </View>
        }
    />
);
