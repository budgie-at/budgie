import '../../../../styles/story.css';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';

import { isDefined } from '@rnw-community/shared';

import { AppShot } from '../../../generic/component/app-shot/app-shot';
import { StandWithUkraineLink } from '../../../generic/component/stand-with-ukraine-link/stand-with-ukraine-link';
import { StoreButtons } from '../../../generic/component/store-buttons/store-buttons';
import { resolveMediaAssetPath } from '../../../generic/utils/resolve-media-asset-path.util';
import { resolveMediaAsset } from '../../../generic/utils/resolve-media-asset.util';
import { getI18nInstance } from '../../../i18n/app-router-i18n';
import { StageSceneEnum } from '../../enum/stage-scene.enum';
import { StoryLegendRow } from '../story-legend-row/story-legend-row';
import { StoryLegend } from '../story-legend/story-legend';
import { StoryScene } from '../story-scene/story-scene';
import { StoryStage } from '../story-stage/story-stage';

interface Props {
    readonly locale: string;
}

// eslint-disable-next-line max-lines-per-function -- The story reads top to bottom as one composition
export const HomeStory = ({ locale }: Props) => {
    const i18n = getI18nInstance(locale);
    const screens = [
        resolveMediaAsset('home-hero', 'home-hero-1', locale),
        resolveMediaAsset('expense-tracking', 'expense-tracking-1', locale),
        resolveMediaAsset('mcc-auto-category', 'mcc-auto-category-1', locale),
        resolveMediaAsset('offline-first-expense-tracker', 'offline-first-expense-tracker-1', locale)
    ].flatMap(({ dark }) => (isDefined(dark) ? [`${resolveMediaAssetPath(dark)}@2x.webp`] : []));

    const categoryNames = [
        <Trans key="housing">Housing &amp; Utilities</Trans>,
        <Trans key="groceries">Groceries</Trans>,
        <Trans key="sport">Sport &amp; Fitness</Trans>,
        <Trans key="restaurants">Restaurants &amp; Cafes</Trans>,
        <Trans key="other">Everything else</Trans>
    ];

    return (
        <div className="story dark">
            <StoryStage screens={screens} />

            <StoryScene rest={`/stage/lamp-rest-${locale}`} scene={StageSceneEnum.LAMP}>
                <StandWithUkraineLink className="story-badge" />
                <p className="story-eyebrow">
                    <Trans>Free on iOS and Android · No account</Trans>
                </p>
                <h1 className="story-title">
                    <Trans>Your money. Your phone. Only yours.</Trans>
                </h1>
                <p className="story-lede">
                    <Trans>An offline expense tracker and budget planner with private bank sync and AI that stays on your phone.</Trans>
                </p>
                <StoreButtons className="story-actions" />
            </StoryScene>

            <StoryScene
                picture={
                    <AppShot
                        alt={t(i18n)`Budgie New Expense screen with the amount keypad open and Main Checking preselected as the account`}
                        locale={locale}
                        scene="expense-tracking-1"
                        sizes="280px"
                        slug="expense-tracking"
                    />
                }
                scene={StageSceneEnum.PHONE}
            >
                <h2 className="story-title">
                    <Trans>Add it in three taps</Trans>
                </h2>
                <p className="story-lede">
                    <Trans>The keypad opens first. Type the amount, keep the account Budgie already picked, and save.</Trans>
                </p>
            </StoryScene>

            <StoryScene
                picture={
                    <AppShot
                        alt={t(i18n)`Budgie transaction list showing eighty-one transactions read straight from the on-device database`}
                        locale={locale}
                        scene="offline-first-expense-tracker-1"
                        sizes="280px"
                        slug="offline-first-expense-tracker"
                    />
                }
                scene={StageSceneEnum.BANK}
            >
                <h2 className="story-title">
                    <Trans>Your bank, straight to your phone</Trans>
                </h2>
                <p className="story-lede">
                    <Trans>
                        Monobank connects with your own token. N26, Trade Republic and other EU banks connect through your own Enable
                        Banking app. Transactions never pass through our servers.
                    </Trans>
                </p>
            </StoryScene>

            <StoryScene scene={StageSceneEnum.TOWERS}>
                <h2 className="story-title">
                    <Trans>It files itself</Trans>
                </h2>
                <p className="story-lede">
                    <Trans>Budgie suggests the category right on your phone, so every expense lands in its own stack.</Trans>
                </p>
                <StoryLegend names={categoryNames} />
            </StoryScene>

            <StoryScene
                label={
                    <>
                        <strong>
                            <Trans>$2,310</Trans>
                        </strong>
                        <Trans>spent in November</Trans>
                    </>
                }
                scene={StageSceneEnum.RING}
            >
                <h2 className="story-title">
                    <Trans>See where it actually goes</Trans>
                </h2>
                <p className="story-lede">
                    <Trans>
                        Spending by category and by tag, for any period. Tap a slice in the app to see the transactions behind it.
                    </Trans>
                </p>
            </StoryScene>

            <StoryScene scene={StageSceneEnum.GLOBE}>
                <h2 className="story-title">
                    <Trans>Any currency, one total</Trans>
                </h2>
                <p className="story-lede">
                    <Trans>Cash, bank, savings, stocks, crypto and debt in one number, converted daily.</Trans>
                </p>
                <ul className="story-legend">
                    <StoryLegendRow color="#f7931a" value={<Trans>$49,914</Trans>}>
                        <Trans>0.4215 BTC</Trans>
                    </StoryLegendRow>
                    <StoryLegendRow color="#ff6a1f" value={<Trans>$5,160</Trans>}>
                        <Trans>12.5 XMR</Trans>
                    </StoryLegendRow>
                    <StoryLegendRow color="#ffc56b" value={<Trans>$36,284</Trans>}>
                        <Trans>Bank, savings and cash in USD</Trans>
                    </StoryLegendRow>
                </ul>
                <p className="story-total">
                    <strong>
                        <Trans>$91,358</Trans>
                    </strong>
                    <Trans>total balance</Trans>
                </p>
            </StoryScene>

            <StoryScene scene={StageSceneEnum.HOME}>
                <h2 className="story-title">
                    <Trans>Then it all goes back in the lamp</Trans>
                </h2>
                <p className="story-lede">
                    <Trans>Your records live on your phone, not with us. Open, search and calculate with no connection at all.</Trans>
                </p>
                <StoreButtons className="story-actions" />
            </StoryScene>
        </div>
    );
};
