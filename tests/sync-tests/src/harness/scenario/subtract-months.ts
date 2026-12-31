export const subtractMonths = (date: Date, months: number): Date => {
    const year = date.getFullYear();
    const month = date.getMonth() - months;
    const lastDayOfMonth = new Date(year, month + 1, 0).getDate();

    return new Date(year, month, Math.min(date.getDate(), lastDayOfMonth), date.getHours(), date.getMinutes(), date.getSeconds());
};
