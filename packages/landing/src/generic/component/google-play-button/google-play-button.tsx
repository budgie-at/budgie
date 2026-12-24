import { Trans, useLingui } from '@lingui/react/macro';
import { cn } from 'cn';

import { GOOGLE_PLAY_URL } from '../../constant/app-store.constant';
import { AppStoreBadgeSurfaceEnum } from '../../enum/app-store-badge-surface.enum';
import { StoreBadgeSizeEnum } from '../../enum/store-badge-size.enum';

interface Props {
    readonly className?: string;
    readonly onClick?: () => void;
    readonly size?: StoreBadgeSizeEnum;
    readonly surface?: AppStoreBadgeSurfaceEnum;
}

export const GooglePlayButton = ({
    className,
    onClick,
    size = StoreBadgeSizeEnum.DEFAULT,
    surface = AppStoreBadgeSurfaceEnum.THEME
}: Props) => {
    const { i18n } = useLingui();
    const isInverted = surface === AppStoreBadgeSurfaceEnum.INVERTED;
    const isCompact = size === StoreBadgeSizeEnum.COMPACT;
    const surfaceClassName = isInverted
        ? 'border-black bg-white text-black dark:border-[#a6a6a6] dark:bg-black dark:text-white'
        : 'border-[#a6a6a6] bg-black text-white dark:border-black dark:bg-white dark:text-black';
    const sizeClassName = isCompact ? 'h-10 gap-2 rounded-[7px] px-2.5' : 'h-14 gap-3 rounded-[10px] px-4';
    const iconClassName = isCompact ? 'size-5 shrink-0' : 'size-7 shrink-0';
    const labelClassName = isCompact
        ? 'text-[8px] font-medium uppercase leading-none tracking-[0.04em]'
        : 'text-[11px] font-medium uppercase leading-none tracking-[0.04em]';
    const titleClassName = isCompact
        ? 'text-[14px] font-semibold leading-tight tracking-[-0.015em]'
        : 'text-[19px] font-semibold leading-tight tracking-[-0.015em]';

    return (
        <a
            className={cn(
                'inline-flex shrink-0 items-center border ring-offset-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                surfaceClassName,
                sizeClassName,
                className
            )}
            href={`${GOOGLE_PLAY_URL}&hl=${i18n.locale}`}
            onClick={onClick}
            rel="noreferrer"
        >
            <span className="sr-only">
                <Trans>Get Budgie on Google Play</Trans>
            </span>

            <svg aria-hidden="true" className={iconClassName} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                <path d="M3.45 1.95Q3 2.35 3 3v18q0 .65.45 1.05L13.5 12 3.45 1.95Z" fill="#4285F4" />
                <path d="M16.32 9.18 4.65 2.45q-.7-.4-1.2-.5L13.5 12l2.82-2.82Z" fill="#34A853" />
                <path d="M16.32 9.18 20 11.31q1.4.69 0 1.38l-3.68 2.13L13.5 12l2.82-2.82Z" fill="#FBBC04" />
                <path d="M13.5 12 3.45 22.05q.5-.1 1.2-.5l11.67-6.73L13.5 12Z" fill="#EA4335" />
            </svg>

            <span aria-hidden="true" className="flex flex-col items-start whitespace-nowrap text-left">
                <span className={labelClassName}>
                    <Trans>Get it on</Trans>
                </span>
                <span className={titleClassName}>
                    <Trans>Google Play</Trans>
                </span>
            </span>
        </a>
    );
};
