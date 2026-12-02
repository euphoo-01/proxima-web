import { z } from 'zod';

// правила строго совпадают с проверками в oracle pkg_auth и pkg_password
export const loginSchema = z.object({
  login: z
    .string()
    .trim()
    .min(3, 'Логин должен содержать минимум 3 символа.')
    .max(64, 'Логин не может быть длиннее 64 символов.')
    .regex(/^[a-zA-Z0-9_.-]+$/, 'Допустимы только латинские буквы, цифры и символы _ . -'),
  password: z
    .string()
    .min(12, 'Пароль должен содержать от 12 до 128 символов.')
    .max(128, 'Пароль не может быть длиннее 128 символов.'),
});

export const registerSchema = loginSchema.extend({
  displayName: z
    .string()
    .trim()
    .min(2, 'Укажите отображаемое имя (от 2 символов).')
    .max(255, 'Имя не должно превышать 255 символов.'),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
