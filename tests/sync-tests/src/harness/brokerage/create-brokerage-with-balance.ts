import { BrokerageService } from '@app/brokerage/service/brokerage.service';
import { AccountTypeEnum, UserIconNameEnum } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import { HttpResponse, http } from 'msw';

import { requireInstrument } from '../db/require-instrument';
import { mockServer } from '../scenario/mock-server';

export const createBrokerageWithBalance = (currentBalance: number) =>
    Effect.gen(function* () {
        mockServer.use(
            http.get('https://query1.finance.yahoo.com/v8/finance/chart/:symbol', () =>
                HttpResponse.json({ chart: { result: [{ meta: { currency: 'USD' }, indicators: { quote: [{ close: [] }] } }] } })
            )
        );
        const dollar = yield* requireInstrument('USD');
        const brokerageService = yield* BrokerageService;
        const cash = yield* brokerageService.create({
            title: 'Broker',
            type: AccountTypeEnum.STOCKS,
            icon: UserIconNameEnum.ChartLine,
            instrumentId: dollar.id,
            currentBalance,
            includeInNetWorth: true,
            isActive: true
        });

        return { dollar, brokerageService, cash };
    });
