'use server';

import { requireActionSession } from '@/app/(workspace)/auth-guard';
import { container } from '@/composition/container';
import { DomainError } from '@/domain/errors';
import type { MlPriceForecastDetail } from '@/domain/ml/types';

// строго read-only действие: обучение моделей доступно только администратору на /admin
export async function loadInstrumentForecastAction(instrumentId: string): Promise<{
  detail?: MlPriceForecastDetail;
  error?: string;
}> {
  try {
    const session = await requireActionSession();
    const detail = await container.mlService.getInstrumentForecast(session.token, instrumentId);
    return { detail };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось загрузить сохранённый ML-прогноз.' };
  }
}
