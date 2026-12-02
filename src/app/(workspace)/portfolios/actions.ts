'use server';

import { revalidatePath } from 'next/cache';
import { requireActionSession } from '@/app/(workspace)/auth-guard';
import { container } from '@/composition/container';
import { DomainError } from '@/domain/errors';
import { writeActivePortfolioId } from '@/infrastructure/workspace/active-portfolio-cookie';

export interface ActionFeedback {
  error?: string;
  success?: string;
}

function revalidateAllPortfolioViews() {
  revalidatePath('/dashboard');
  revalidatePath('/portfolios');
  revalidatePath('/cash');
  revalidatePath('/trades');
}

export async function createPortfolioAction(
  _prev: ActionFeedback,
  formData: FormData
): Promise<ActionFeedback> {
  try {
    const session = await requireActionSession();
    const name = String(formData.get('name') ?? '');
    const baseCurrency = String(formData.get('baseCurrency') ?? 'USD');
    const description = String(formData.get('description') ?? '');
    const clientLabel = String(formData.get('clientLabel') ?? '');

    const created = await container.portfolioService.createPortfolio(session.token, {
      name,
      baseCurrency,
      description: description || null,
      clientLabel: clientLabel || null,
    });

    if (created.portfolioId) {
      await writeActivePortfolioId(created.portfolioId);
    }

    revalidateAllPortfolioViews();
    return { success: 'Портфель создан и выбран активным.' };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось создать портфель.' };
  }
}

export async function updatePortfolioAction(
  _prev: ActionFeedback,
  formData: FormData
): Promise<ActionFeedback> {
  try {
    const session = await requireActionSession();
    const portfolioId = String(formData.get('portfolioId') ?? '');
    const name = String(formData.get('name') ?? '');
    const description = String(formData.get('description') ?? '');
    const clientLabel = String(formData.get('clientLabel') ?? '');

    await container.portfolioService.updatePortfolio(session.token, {
      portfolioId,
      name,
      description: description || null,
      clientLabel: clientLabel || null,
    });

    revalidateAllPortfolioViews();
    return { success: 'Изменения портфеля сохранены.' };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось обновить портфель.' };
  }
}

export async function archivePortfolioAction(
  _prev: ActionFeedback,
  formData: FormData
): Promise<ActionFeedback> {
  try {
    const session = await requireActionSession();
    const portfolioId = String(formData.get('portfolioId') ?? '');

    await container.portfolioService.archivePortfolio(session.token, portfolioId);
    revalidateAllPortfolioViews();
    return { success: 'Портфель перенесён в архив.' };
  } catch (error) {
    if (error instanceof DomainError) {
      return { error: error.message };
    }
    return { error: 'Не удалось архивировать портфель.' };
  }
}
