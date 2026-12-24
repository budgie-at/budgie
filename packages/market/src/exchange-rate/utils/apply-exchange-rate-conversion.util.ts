export const applyExchangeRateConversion = (amountInMicroUnits: number, exchangeRate: number) => ({
    amount: Math.round(amountInMicroUnits * exchangeRate),
    exchangeRate
});
