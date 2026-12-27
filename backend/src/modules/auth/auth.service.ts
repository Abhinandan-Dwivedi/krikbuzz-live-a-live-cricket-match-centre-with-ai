import bcrypt from 'bcryptjs';
import { Role } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { signAuthToken } from '../../lib/jwt';
import { AppError } from '../../middleware/errorHandler';
import { LoginInput, SignupInput } from './auth.schema';

const BCRYPT_SALT_ROUNDS = 10;

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: Date;
}

export interface AuthResponse {
  token: string;
  user: PublicUser;
}

function toPublicUser(user: {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: Date;
}): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export async function signupUser(input: SignupInput): Promise<AuthResponse> {
  const existing = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });

  if (existing) {
    throw new AppError(409, 'An account with this email already exists', 'EMAIL_EXISTS');
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_SALT_ROUNDS);

  const created = await prisma.user.create({
    data: {
      email: input.email,
      name: input.name,
      passwordHash,
      // Always enforce FAN on public signup
      role: Role.FAN,
    },
  });

  const user = toPublicUser(created);
  const token = signAuthToken({
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  });

  return { token, user };
}

export async function loginUser(input: LoginInput): Promise<AuthResponse> {
  const found = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (!found) {
    throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const passwordValid = await bcrypt.compare(input.password, found.passwordHash);
  if (!passwordValid) {
    throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const user = toPublicUser(found);
  const token = signAuthToken({
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  });

  return { token, user };
}

export async function getUserProfile(userId: string): Promise<PublicUser> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      createdAt: true,
    },
  });

  if (!user) {
    throw new AppError(404, 'User not found', 'USER_NOT_FOUND');
  }

  return user;
}
