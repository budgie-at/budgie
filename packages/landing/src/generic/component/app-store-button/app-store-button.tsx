import { Trans, useLingui } from '@lingui/react/macro';
import { cn } from 'cn';

import { APP_STORE_URL } from '../../constant/app-store.constant';

interface Props {
    readonly className?: string;
    readonly onClick?: () => void;
}

export const AppStoreButton = ({ className, onClick }: Props) => {
    const { i18n } = useLingui();

    return (
        <a className={cn('inline-block h-14 shrink-0', className)} href={APP_STORE_URL} onClick={onClick} rel="noreferrer" target="_blank">
            <span className="sr-only">
                <Trans>Download Budgie on the App Store</Trans>
            </span>
            <img alt="" aria-hidden="true" className="h-full w-auto" height={40} width={120} src={`/badges/app-store-${i18n.locale}.svg`} />
        </a>
    );
};
