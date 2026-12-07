import { Trans, useLingui } from '@lingui/react/macro';
import { cn } from 'cn';

import { APP_STORE_URL } from '../../constant/app-store.constant';

interface Props {
    readonly className?: string;
}

const BADGE_BY_LOCALE: Record<'de' | 'en' | 'es' | 'fr' | 'uk', string> = {
    de: '/badges/app-store-de.svg',
    en: '/badges/app-store-en.svg',
    es: '/badges/app-store-es.svg',
    fr: '/badges/app-store-fr.svg',
    uk: '/badges/app-store-en.svg'
};

export const AppStoreButton = ({ className }: Props) => {
    const { i18n } = useLingui();
    const badgeSource = new Map<string, string>(Object.entries(BADGE_BY_LOCALE)).get(i18n.locale) ?? BADGE_BY_LOCALE.en;

    return (
        <a className={cn('inline-block h-14 shrink-0', className)} href={APP_STORE_URL} rel="noreferrer" target="_blank">
            <span className="sr-only">
                <Trans>Download Budgie on the App Store</Trans>
            </span>
            <img alt="" aria-hidden="true" className="h-full w-auto" src={badgeSource} />
        </a>
    );
};
