import { cn } from 'cn';

import { AppStoreBadgeSurfaceEnum } from '../../enum/app-store-badge-surface.enum';
import { StoreBadgeSizeEnum } from '../../enum/store-badge-size.enum';
import { AppStoreButton } from '../app-store-button/app-store-button';
import { GooglePlayButton } from '../google-play-button/google-play-button';

interface Props {
    readonly buttonClassName?: string;
    readonly className?: string;
    readonly onClick?: () => void;
    readonly size?: StoreBadgeSizeEnum;
    readonly surface?: AppStoreBadgeSurfaceEnum;
}

export const StoreButtons = ({
    buttonClassName,
    className,
    onClick,
    size = StoreBadgeSizeEnum.DEFAULT,
    surface = AppStoreBadgeSurfaceEnum.THEME
}: Props) => (
    <div className={cn('flex flex-wrap items-center gap-3', className)}>
        <AppStoreButton className={buttonClassName} onClick={onClick} size={size} surface={surface} />
        <GooglePlayButton className={buttonClassName} onClick={onClick} size={size} surface={surface} />
    </div>
);
