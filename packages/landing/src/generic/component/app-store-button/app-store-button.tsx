import { Trans } from '@lingui/react/macro';
import { cn } from 'cn';

import { APP_STORE_URL } from '../../constant/app-store.constant';

interface Props {
    readonly className?: string;
}

export const AppStoreButton = ({ className }: Props) => (
    <a
        className={cn('inline-block h-14 shrink-0 rounded-[0.6rem] hover:opacity-90 transition-opacity', className)}
        href={APP_STORE_URL}
        rel="noreferrer"
        target="_blank"
    >
        <svg className="h-full w-auto" role="img" viewBox="0 0 120 40" xmlns="http://www.w3.org/2000/svg">
            <title>
                <Trans>Download Budgie on the App Store</Trans>
            </title>
            <rect fill="#000" height="39" rx="6" stroke="#a6a6a6" width="119" x="0.5" y="0.5" />
            <g fill="#fff" transform="translate(8 7) scale(0.95)">
                <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
            </g>
            <text aria-hidden="true" fill="#fff" fontFamily="system-ui, -apple-system, sans-serif" fontSize="6.5" x="31" y="14">
                <Trans>Download on the</Trans>
            </text>
            <text
                aria-hidden="true"
                fill="#fff"
                fontFamily="system-ui, -apple-system, sans-serif"
                fontSize="13.5"
                fontWeight="600"
                x="30.5"
                y="29"
            >
                <Trans>App Store</Trans>
            </text>
        </svg>
    </a>
);
