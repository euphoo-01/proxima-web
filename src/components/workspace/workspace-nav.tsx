'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { UserRole } from '@/domain/auth/types';

interface NavItem {
  label: string;
  href: string;
  available: boolean;
  sliceTag?: string;
}

function getNavigation(role: UserRole): NavItem[] {
  if (role === 'Admin') {
    return [
      { label: 'Администрирование', href: '/admin', available: true },
      { label: 'Каталог и котировки', href: '/instruments', available: true },
      { label: 'Пользователи и роли', href: '/admin#users', available: false, sliceTag: 'T08' },
      { label: 'Журнал аудита', href: '/admin#audit', available: false, sliceTag: 'T08' },
      { label: 'Архив и статистика', href: '/admin#archive', available: false, sliceTag: 'T08' },
      { label: 'Обучение ML-моделей', href: '/admin#ml', available: false, sliceTag: 'T07' },
    ];
  }

  return [
    { label: 'Обзор', href: '/dashboard', available: true },
    { label: 'Портфели', href: '/portfolios', available: true },
    { label: 'Деньги и обмен', href: '/cash', available: true },
    { label: 'Сделки и история', href: '/trades', available: true },
    { label: 'Каталог инструментов', href: '/instruments', available: true },
    { label: 'Импорт / Экспорт CSV', href: '/csv', available: true },
    { label: 'Налоги РБ', href: '/dashboard#taxes', available: false, sliceTag: 'T05' },
    { label: 'Финансовые цели', href: '/dashboard#goals', available: false, sliceTag: 'T06' },
    { label: 'ML-аналитика', href: '/dashboard#ml', available: false, sliceTag: 'T07' },
    { label: 'Отчёты PDF', href: '/dashboard#pdf', available: false, sliceTag: 'T09' },
    { label: 'Настройки', href: '/dashboard#settings', available: false, sliceTag: 'T08' },
  ];
}

export function WorkspaceNav({ role }: { role: UserRole }) {
  const pathname = usePathname();
  const navItems = getNavigation(role);

  return (
    <nav aria-label="Навигация рабочей области" className="divide-y divide-[var(--border)]">
      {navItems.map((item) => {
        if (!item.available) {
          return (
            <div
              key={item.label}
              className="flex items-center justify-between px-5 py-3 text-sm text-[var(--ink-muted)]"
            >
              <span>{item.label}</span>
              {item.sliceTag ? (
                <span className="font-mono-tabular border border-[var(--border)] px-1.5 py-0.5 text-[10px]">
                  {item.sliceTag}
                </span>
              ) : null}
            </div>
          );
        }

        const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);

        return (
          <Link
            key={item.label}
            href={item.href}
            className={`flex items-center justify-between px-5 py-3.5 text-sm transition-colors duration-150 ${
              isActive
                ? 'bg-[var(--surface-elevated)] font-semibold text-[var(--ink)]'
                : 'text-[var(--ink-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--ink)]'
            }`}
          >
            <span>{item.label}</span>
            {isActive ? (
              <span className="h-2 w-2 bg-[var(--accent)]" aria-hidden="true" />
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
