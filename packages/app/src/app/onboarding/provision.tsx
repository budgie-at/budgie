import { UserIconNameEnum } from '@budgie/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { Redirect } from 'expo-router';
import { ActivityIndicator, Text, View } from 'react-native';

import { Button } from '../../@generic/component/button/button';
import { ONBOARDING_STEP_ROUTE } from '../../onboarding/constant/onboarding-step-route.constant';
import { useResumeAfterSeal } from '../../onboarding/hook/use-resume-after-seal.hook';

export default function OnboardingProvisionScreen() {
    const { t } = useLingui();
    const { result, retry } = useResumeAfterSeal();

    if (AsyncResult.isSuccess(result)) {
        return <Redirect href={ONBOARDING_STEP_ROUTE[result.value]} />;
    }

    return (
        <View className="flex-1 items-center justify-center">
            {AsyncResult.isFailure(result) ? (
                <View className="items-center gap-y-xl">
                    <Text className="text-primary text-md font-medium">
                        <Trans>Something went wrong</Trans>
                    </Text>
                    <Button variant="cta" size="sm" leftIcon={UserIconNameEnum.RotateCw} content={t`Try again`} onPress={retry} />
                </View>
            ) : (
                <ActivityIndicator />
            )}
        </View>
    );
}
