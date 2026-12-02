'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireActionSession } from '@/app/(workspace)/auth-guard';
import { hexIdSchema } from '@/application/portfolios/portfolio-schemas';
import { writeActivePortfolioId } from '@/infrastructure/workspace/active-portfolio-cookie';

export async function selectPortfolioAction(formData: FormData): Promise<void> {
  await requireActionSession();
  const rawId = String(formData.get('portfolioId') ?? '');
  const parsed = hexIdSchema.safeParse(rawId);
  if (!parsed.success) return;

  await writeActivePortfolioId(parsed.data);
  revalidatePath('/dashboard');
  revalidatePath('/portfolios');
  revalidatePath('/cash');
  revalidatePath('/trades');

  const returnTo = String(formData.get('returnTo') ?? '');
  if (returnTo.startsWith('/')) {
    redirect(returnTo);
  }
}
