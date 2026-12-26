import { cn } from 'cn';

import { StoreBadgeSizeEnum } from '../../enum/store-badge-size.enum';
import { AppStoreButton } from '../app-store-button/app-store-button';
import { GooglePlayButton } from '../google-play-button/google-play-button';

interface Props {
    readonly className?: string;
    readonly onClick?: () => void;
    readonly size?: StoreBadgeSizeEnum;
}

export const StoreButtons = ({ className, onClick, size = StoreBadgeSizeEnum.DEFAULT }: Props) => (
    <div className={cn('flex flex-wrap items-center gap-3', className)}>
        <AppStoreButton onClick={onClick} size={size} />
        <GooglePlayButton onClick={onClick} size={size} />
    </div>
);
