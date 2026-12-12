import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { View } from 'react-native';

import { ProgressTrack } from '../../../@generic/component/progress-track/progress-track';
import { useI18nContext } from '../../../i18n/context/i18n.context';
import { OnboardingWelcomeExampleRow } from '../onboarding-welcome-example-row/onboarding-welcome-example-row';
import { OnboardingWelcomeHero } from '../onboarding-welcome-hero/onboarding-welcome-hero';
import { OnboardingWelcomePager } from '../onboarding-welcome-pager/onboarding-welcome-pager';

const groceries = 72;
const total = 120;
const lunch = 12;
const coffee = 4;

export const OnboardingWelcomeTour = () => {
    const { t } = useLingui();
    const { intl } = useI18nContext();
    const amount = (value: number) => intl.formatNumber(value, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
    const spending = t`See where your money goes`;
    const budget = t`Know what’s left to spend`;
    const tracking = t`Track expenses your way`;
    const pages = [spending, budget, tracking];

    return (
        <OnboardingWelcomePager titles={pages}>
            <OnboardingWelcomeHero
                title={spending}
                description={t`Log expenses by hand and see weekly totals. No bank required.`}
                caption={t`This week`}
                total={amount(total)}
            >
                <View className="flex-row gap-x-xxs h-[12px] overflow-hidden rounded-full">
                    <View className="flex-[6] bg-positive-foreground" />
                    <View className="flex-[3] bg-violet-foreground" />
                    <View className="flex-1 bg-warning-foreground" />
                </View>
                <OnboardingWelcomeExampleRow
                    icon={UserIconNameEnum.ShoppingBasket}
                    tone="positive"
                    title={t`Groceries`}
                    amount={amount(groceries)}
                />
                <OnboardingWelcomeExampleRow icon={UserIconNameEnum.Bus} tone="violet" title={t`Transport`} amount={amount(36)} />
                <OnboardingWelcomeExampleRow icon={UserIconNameEnum.Coffee} tone="warning" title={t`Coffee`} amount={amount(12)} />
            </OnboardingWelcomeHero>
            <OnboardingWelcomeHero
                title={budget}
                description={t`Set a budget and see how much you can still spend.`}
                caption={t`Left for groceries`}
                total={amount(total - groceries)}
            >
                <ProgressTrack percentage={60} className="h-[12px]" fillClassName="bg-positive-foreground" />
                <OnboardingWelcomeExampleRow
                    icon={UserIconNameEnum.ShoppingBasket}
                    tone="positive"
                    title={t`Spent`}
                    amount={amount(groceries)}
                />
                <OnboardingWelcomeExampleRow icon={UserIconNameEnum.Target} tone="cyan" title={t`Budget`} amount={amount(total)} />
            </OnboardingWelcomeHero>
            <OnboardingWelcomeHero
                title={tracking}
                description={t`Start by hand. You can sync a supported bank later.`}
                caption={t`Spent today`}
                total={amount(lunch + coffee)}
            >
                <OnboardingWelcomeExampleRow
                    icon={UserIconNameEnum.Coffee}
                    tone="warning"
                    title={t`Coffee`}
                    subtitle={t`Added by hand`}
                    amount={amount(-coffee)}
                />
                <OnboardingWelcomeExampleRow
                    icon={UserIconNameEnum.Utensils}
                    tone="pink"
                    title={t`Lunch`}
                    subtitle={t`Synced from bank`}
                    amount={amount(-lunch)}
                />
            </OnboardingWelcomeHero>
        </OnboardingWelcomePager>
    );
};
