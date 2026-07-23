import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env } from '../index';
import {
    generateId,
    now,
    hashPassword,
    verifyPassword,
    generateToken,
    generateRandomToken,
    isValidEmail,
    isValidPassword
} from '../utils';
import { sendEmail, getVerifyEmailTemplate, getResetPasswordTemplate } from '../services/email';

export const authRoutes = new Hono<{ Bindings: Env }>();
type AppContext = Context<{ Bindings: Env }>;

function isLocalHostname(hostname: string): boolean {
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1';
}

function getLocalFrontendOrigin(c: AppContext): string | null {
    const requestUrl = new URL(c.req.url);
    if (!isLocalHostname(requestUrl.hostname)) {
        return null;
    }

    const origin = c.req.header('Origin');
    if (origin) {
        try {
            const originUrl = new URL(origin);
            if (isLocalHostname(originUrl.hostname)) {
                return originUrl.origin;
            }
        } catch {
            // Fall back to the Worker origin below.
        }
    }

    return requestUrl.origin;
}

function buildAuthLink(c: AppContext, path: string, token: string): string {
    const localOrigin = getLocalFrontendOrigin(c);
    const baseUrl = localOrigin || c.env.APP_URL || new URL(c.req.url).origin;
    const url = new URL(path, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
    url.searchParams.set('token', token);
    return url.toString();
}

// Cloudflare Turnstile 验证
async function verifyTurnstile(token: string, secretKey: string): Promise<boolean> {
    try {
        const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: `secret=${secretKey}&response=${token}`,
        });
        const result = await response.json() as { success: boolean };
        return result.success;
    } catch {
        return false;
    }
}

// 注册
authRoutes.post('/register', async (c) => {
    const { email, username, password, turnstileToken } = await c.req.json();

    // 验证输入
    if (!email || !username || !password) {
        return c.json({ error: '请填写所有必填字段' }, 400);
    }

    if (!isValidEmail(email)) {
        return c.json({ error: '邮箱格式不正确' }, 400);
    }

    if (!isValidPassword(password)) {
        return c.json({ error: '密码至少8位，需包含字母和数字' }, 400);
    }

    // 验证 Turnstile (如果配置了)
    if (c.env.TURNSTILE_SECRET_KEY && turnstileToken) {
        const valid = await verifyTurnstile(turnstileToken, c.env.TURNSTILE_SECRET_KEY);
        if (!valid) {
            return c.json({ error: '人机验证失败，请重试' }, 400);
        }
    }

    // 检查邮箱是否已存在
    const existing = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (existing) {
        return c.json({ error: '该邮箱已被注册' }, 400);
    }

    // 创建用户
    const id = generateId();
    const passwordHash = await hashPassword(password);
    const verifyToken = generateRandomToken();
    const verifyExpires = now() + 24 * 60 * 60; // 24小时

    await c.env.DB.prepare(`
    INSERT INTO users (id, email, username, password_hash, email_verify_token, email_verify_expires)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(id, email, username, passwordHash, verifyToken, verifyExpires).run();

    // 发送验证邮件
    const verifyUrl = buildAuthLink(c, '/verify-email', verifyToken);
    const emailSent = await sendEmail(c.env, {
        to: email,
        subject: '验证您的邮箱 - LearnEnglish',
        html: getVerifyEmailTemplate(username, verifyUrl),
    });

    const localDevVerifyUrl = getLocalFrontendOrigin(c) ? verifyUrl : null;
    if (!emailSent && !localDevVerifyUrl) {
        await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
        return c.json({ error: '验证邮件发送失败，请稍后重试' }, 502);
    }

    return c.json({
        success: true,
        message: localDevVerifyUrl && !emailSent
            ? '注册成功！本地开发环境可直接使用验证链接'
            : '注册成功！请查收验证邮件',
        devVerifyUrl: localDevVerifyUrl || undefined,
    });
});

// 验证邮箱
authRoutes.get('/verify-email', async (c) => {
    const token = c.req.query('token');

    if (!token) {
        return c.json({ error: '无效的验证链接' }, 400);
    }

    const user = await c.env.DB.prepare(`
    SELECT id, email_verify_expires FROM users 
    WHERE email_verify_token = ? AND email_verified = 0
  `).bind(token).first<{ id: string; email_verify_expires: number }>();

    if (!user) {
        return c.json({ error: '验证链接无效或已使用' }, 400);
    }

    if (user.email_verify_expires < now()) {
        return c.json({ error: '验证链接已过期，请重新注册' }, 400);
    }

    await c.env.DB.prepare(`
    UPDATE users SET email_verified = 1, email_verify_token = NULL, email_verify_expires = NULL
    WHERE id = ?
  `).bind(user.id).run();

    return c.json({ success: true, message: '邮箱验证成功！' });
});

// 登录
authRoutes.post('/login', async (c) => {
    try {
        const { email, password, rememberMe } = await c.req.json();

        if (!email || !password) {
            return c.json({ error: '请输入邮箱和密码' }, 400);
        }

        const user = await c.env.DB.prepare(`
        SELECT id, email, username, password_hash, role, email_verified, login_attempts, locked_until
        FROM users WHERE email = ?
      `).bind(email).first<{
            id: string;
            email: string;
            username: string;
            password_hash: string;
            role: string;
            email_verified: number;
            login_attempts: number | null;
            locked_until: number | null;
        }>();

        if (!user) {
            return c.json({ error: '邮箱或密码错误' }, 401);
        }

        // 检查账户锁定
        if (user.locked_until && user.locked_until > now()) {
            const minutes = Math.ceil((user.locked_until - now()) / 60);
            return c.json({ error: `账户已锁定，请 ${minutes} 分钟后重试` }, 423);
        }

        // 验证密码
        const valid = await verifyPassword(password, user.password_hash);

        if (!valid) {
            // 增加失败次数 (处理 NULL 值)
            const currentAttempts = user.login_attempts || 0;
            const attempts = currentAttempts + 1;
            const lockUntil = attempts >= 5 ? now() + 30 * 60 : null; // 5次失败锁定30分钟

            await c.env.DB.prepare(`
          UPDATE users SET login_attempts = ?, locked_until = ? WHERE id = ?
        `).bind(attempts, lockUntil, user.id).run();

            return c.json({ error: '邮箱或密码错误' }, 401);
        }

        // 检查邮箱验证
        if (!user.email_verified) {
            return c.json({ error: '请先验证您的邮箱' }, 403);
        }

        // 重置失败次数，更新登录时间
        await c.env.DB.prepare(`
        UPDATE users SET login_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?
      `).bind(now(), user.id).run();

        // 生成 Token
        const expiresIn = rememberMe ? 30 * 24 * 60 * 60 : 7 * 24 * 60 * 60; // 30天 或 7天
        const token = await generateToken({
            id: user.id,
            email: user.email,
            username: user.username,
            role: user.role,
        }, c.env.JWT_SECRET, expiresIn);

        return c.json({
            success: true,
            token,
            user: {
                id: user.id,
                email: user.email,
                username: user.username,
                role: user.role,
            },
        });
    } catch (error) {
        console.error('Login error:', error);
        return c.json({ error: '登录失败，请稍后重试' }, 500);
    }
});

// 忘记密码
authRoutes.post('/forgot-password', async (c) => {
    const { email } = await c.req.json();

    if (!email) {
        return c.json({ error: '请输入邮箱' }, 400);
    }

    const user = await c.env.DB.prepare(`
    SELECT id, username FROM users WHERE email = ?
  `).bind(email).first<{ id: string; username: string }>();

    // 即使用户不存在也返回成功（防止枚举攻击）
    if (user) {
        const resetToken = generateRandomToken();
        const resetExpires = now() + 60 * 60; // 1小时

        await c.env.DB.prepare(`
      UPDATE users SET password_reset_token = ?, password_reset_expires = ? WHERE id = ?
    `).bind(resetToken, resetExpires, user.id).run();

        const resetUrl = buildAuthLink(c, '/reset-password', resetToken);
        await sendEmail(c.env, {
            to: email,
            subject: '重置密码 - LearnEnglish',
            html: getResetPasswordTemplate(user.username, resetUrl),
        });

        const localDevResetUrl = getLocalFrontendOrigin(c) ? resetUrl : null;
        if (localDevResetUrl) {
            return c.json({
                success: true,
                message: '如果该邮箱已注册，您将收到重置密码邮件',
                devResetUrl: localDevResetUrl,
            });
        }
    }

    return c.json({ success: true, message: '如果该邮箱已注册，您将收到重置密码邮件' });
});

// 重置密码
authRoutes.post('/reset-password', async (c) => {
    const { token, password } = await c.req.json();

    if (!token || !password) {
        return c.json({ error: '请填写所有必填字段' }, 400);
    }

    if (!isValidPassword(password)) {
        return c.json({ error: '密码至少8位，需包含字母和数字' }, 400);
    }

    const user = await c.env.DB.prepare(`
    SELECT id, password_reset_expires FROM users WHERE password_reset_token = ?
  `).bind(token).first<{ id: string; password_reset_expires: number }>();

    if (!user) {
        return c.json({ error: '重置链接无效' }, 400);
    }

    if (user.password_reset_expires < now()) {
        return c.json({ error: '重置链接已过期，请重新申请' }, 400);
    }

    const passwordHash = await hashPassword(password);

    await c.env.DB.prepare(`
    UPDATE users 
    SET password_hash = ?, password_reset_token = NULL, password_reset_expires = NULL, updated_at = ?
    WHERE id = ?
  `).bind(passwordHash, now(), user.id).run();

    return c.json({ success: true, message: '密码重置成功！' });
});

// 修改密码 (需登录)
authRoutes.post('/change-password', async (c) => {
    const authHeader = c.req.header('Authorization');
    if (!authHeader) {
        return c.json({ error: '未授权' }, 401);
    }

    const { currentPassword, newPassword } = await c.req.json();

    if (!currentPassword || !newPassword) {
        return c.json({ error: '请填写所有字段' }, 400);
    }

    if (!isValidPassword(newPassword)) {
        return c.json({ error: '新密码至少8位，需包含字母和数字' }, 400);
    }

    // 验证 Token 获取用户 ID
    const token = authHeader.substring(7);
    const { verifyToken } = await import('../utils');
    const result = await verifyToken(token, c.env.JWT_SECRET);

    if (!result.valid || !result.payload) {
        return c.json({ error: 'Token 无效' }, 401);
    }

    const user = await c.env.DB.prepare(`
    SELECT password_hash FROM users WHERE id = ?
  `).bind(result.payload.id).first<{ password_hash: string }>();

    if (!user) {
        return c.json({ error: '用户不存在' }, 404);
    }

    const valid = await verifyPassword(currentPassword, user.password_hash);
    if (!valid) {
        return c.json({ error: '当前密码错误' }, 400);
    }

    const newPasswordHash = await hashPassword(newPassword);

    await c.env.DB.prepare(`
    UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?
  `).bind(newPasswordHash, now(), result.payload.id).run();

    return c.json({ success: true, message: '密码修改成功！' });
});

// 获取当前用户信息
authRoutes.get('/me', async (c) => {
    const authHeader = c.req.header('Authorization');
    if (!authHeader) {
        return c.json({ error: '未授权' }, 401);
    }

    const token = authHeader.substring(7);
    const { verifyToken } = await import('../utils');
    const result = await verifyToken(token, c.env.JWT_SECRET);

    if (!result.valid || !result.payload) {
        return c.json({ error: 'Token 无效' }, 401);
    }

    const user = await c.env.DB.prepare(`
    SELECT id, email, username, role, avatar_url, created_at FROM users WHERE id = ?
  `).bind(result.payload.id).first();

    if (!user) {
        return c.json({ error: '用户不存在' }, 404);
    }

    return c.json({ user });
});
