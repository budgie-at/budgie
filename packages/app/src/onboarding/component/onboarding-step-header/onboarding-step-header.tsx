import { View } from 'react-native';

import { EmptyFn, isDefined } from '@rnw-community/shared';

import { GoBackButton } from '../../../@generic/component/go-back-button/go-back-button';
import { OnboardingFileLockEnum } from '../../enum/onboarding-file-lock.enum';
import { OnboardingFileStrip } from '../onboarding-file-strip/onboarding-file-strip';
import { OnboardingStepLayoutSelector } from '../onboarding-step-layout/onboarding-step-layout.selector';

interface Props {
    readonly fileState?: string;
    readonly fileDetail?: string;
    readonly fileLock?: OnboardingFileLockEnum;
    readonly onBack?: EmptyFn;
}

export const OnboardingStepHeader = ({ fileState, fileDetail, fileLock, onBack }: Props) => (
    <View className="w-full bg-surface px-5xl pt-lg pb-lg flex-row items-center gap-x-md">
        {isDefined(onBack) ? (
            <GoBackButton testID={OnboardingStepLayoutSelector.BackButton} className="m-0 size-[44px]" onPress={onBack} />
        ) : null}

        {isDefined(fileState) && isDefined(fileLock) ? (
            <View className="min-h-[44px] flex-1 flex-row items-center">
                <OnboardingFileStrip state={fileState} lock={fileLock} {...(isDefined(fileDetail) && { detail: fileDetail })} />
            </View>
        ) : null}
    </View>
);
