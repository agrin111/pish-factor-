import { cache } from 'react';
import { headers } from 'next/headers';
import { prisma } from '@/lib/db';
import type { Role, User } from '@prisma/client';

/**
 * سامانه بدون رمز عبور اجرا می‌شود: هر بار که برنامه باز می‌شود، با کاربر
 * سیستمی (مدیر) وارد می‌شود و صفحه ورود ندارد. رکورد کاربر فقط برای ارتباط
 * اسناد (createdById) و تاریخچه فعالیت‌ها نگه داشته می‌شود.
 */
const SYSTEM_USERNAME = 'admin';
const SYSTEM_FULL_NAME = 'مدیر سیستم';

export interface SessionUser {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  isActive: boolean;
}

function toSessionUser(user: User): SessionUser {
  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    role: user.role,
    isActive: user.isActive,
  };
}

async function loadSystemUser(): Promise<SessionUser> {
  const candidate =
    (await prisma.user.findUnique({ where: { username: SYSTEM_USERNAME } })) ??
    (await prisma.user.findFirst({ where: { role: 'ADMIN' }, orderBy: { createdAt: 'asc' } })) ??
    (await prisma.user.findFirst({ orderBy: { createdAt: 'asc' } }));

  if (candidate) {
    if (!candidate.isActive || candidate.role !== 'ADMIN') {
      const updated = await prisma.user.update({
        where: { id: candidate.id },
        data: { isActive: true, role: 'ADMIN' },
      });
      return toSessionUser(updated);
    }
    return toSessionUser(candidate);
  }

  try {
    const created = await prisma.user.create({
      data: {
        username: SYSTEM_USERNAME,
        fullName: SYSTEM_FULL_NAME,
        // رمز عبور استفاده نمی‌شود؛ ستون برای سازگاری با ساختار داده خالی می‌ماند.
        passwordHash: '',
        role: 'ADMIN',
        isActive: true,
      },
    });
    return toSessionUser(created);
  } catch {
    const retry = await prisma.user.findUnique({ where: { username: SYSTEM_USERNAME } });
    if (!retry) throw new Error('ساخت کاربر سیستمی ممکن نشد.');
    return toSessionUser(retry);
  }
}

/** کاربر جاری سامانه؛ همیشه یک کاربر مدیر فعال برمی‌گرداند. */
export const getSessionUser = cache(async (): Promise<SessionUser> => loadSystemUser());

export async function requireUser(): Promise<SessionUser> {
  return getSessionUser();
}

export async function requireAdmin(): Promise<SessionUser> {
  return getSessionUser();
}

/** بررسی نقش مدیر در Server Action ها (بدون ریدایرکت) */
export async function assertAdmin(): Promise<SessionUser> {
  return getSessionUser();
}

export async function getClientIp(): Promise<string | undefined> {
  const hdrs = await headers();
  return (
    hdrs.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    hdrs.get('x-real-ip') ??
    undefined
  );
}
