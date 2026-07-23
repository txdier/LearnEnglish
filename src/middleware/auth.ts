import { Context, Next } from 'hono';
import { verifyToken } from '../utils';
import type { Env } from '../index';

export interface AuthUser {
    id: string;
    email: string;
    username: string;
    role: string;
}

declare module 'hono' {
    interface ContextVariableMap {
        user: AuthUser;
    }
}

export const authMiddleware = async (c: Context<{ Bindings: Env }>, next: Next) => {
    const authHeader = c.req.header('Authorization');

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return c.json({ error: '未授权访问' }, 401);
    }

    const token = authHeader.substring(7);
    const result = await verifyToken(token, c.env.JWT_SECRET);

    if (!result.valid || !result.payload) {
        return c.json({ error: 'Token 无效或已过期' }, 401);
    }

    c.set('user', result.payload as AuthUser);
    await next();
};
