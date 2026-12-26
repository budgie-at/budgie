import { Trans, useLingui } from '@lingui/react/macro';
import { cn } from 'cn';

import { APP_STORE_URL } from '../../constant/app-store.constant';
import { StoreBadgeSizeEnum } from '../../enum/store-badge-size.enum';

interface Props {
    readonly className?: string;
    readonly onClick?: () => void;
    readonly size?: StoreBadgeSizeEnum;
}

export const AppStoreButton = ({ className, onClick, size = StoreBadgeSizeEnum.DEFAULT }: Props) => {
    const { i18n } = useLingui();
    const isCompact = size === StoreBadgeSizeEnum.COMPACT;
    const sizeClassName = isCompact ? 'h-10 rounded-[7px]' : 'h-14 rounded-[10px]';

    return (
        <a
            className={cn(
                'inline-block shrink-0 ring-offset-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                sizeClassName,
                className
            )}
            href={APP_STORE_URL}
            onClick={onClick}
            rel="noreferrer"
        >
            <span className="sr-only">
                <Trans>Download Budgie on the App Store</Trans>
            </span>
            <img
                alt=""
                aria-hidden="true"
                className="block h-full w-auto dark:hidden"
                height={40}
                width={120}
                src={`/badges/app-store-${i18n.locale}.svg`}
            />
            <img
                alt=""
                aria-hidden="true"
                className="hidden h-full w-auto dark:block"
                height={40}
                width={120}
                src={`/badges/app-store-white-${i18n.locale}.svg`}
            />
        </a>
    );
};
