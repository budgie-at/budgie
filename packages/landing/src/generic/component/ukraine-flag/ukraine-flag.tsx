import { cn } from 'cn';

interface Props {
    readonly className?: string;
}

export const UkraineFlag = ({ className }: Props) => (
    <svg aria-hidden="true" className={cn('h-3 w-4.5 shrink-0 rounded-[2px]', className)} viewBox="0 0 18 12">
        <path d="M0 0h18v6H0z" fill="#0057b7" />
        <path d="M0 6h18v6H0z" fill="#ffd700" />
    </svg>
);
