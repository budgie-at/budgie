import { useEffect, useRef, useState } from 'react';

export const useToday = (isActive = true): Date => {
    const [today, setToday] = useState(() => new Date());
    const wasActiveRef = useRef(isActive);

    useEffect(() => {
        if (isActive && !wasActiveRef.current) {
            setToday(new Date());
        }
        wasActiveRef.current = isActive;
    }, [isActive]);

    return today;
};
