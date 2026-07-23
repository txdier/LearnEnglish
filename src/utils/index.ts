// 生成唯一 ID
export function generateId(): string {
    return crypto.randomUUID();
}

// 获取当前时间戳 (秒)
export function now(): number {
    return Math.floor(Date.now() / 1000);
}

// 密码哈希
export async function hashPassword(password: string): Promise<string> {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

// 验证密码
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
    const passwordHash = await hashPassword(password);
    return passwordHash === hash;
}

// 生成 JWT Token (支持中文字符)
export async function generateToken(payload: object, secret: string, expiresIn: number = 7 * 24 * 60 * 60): Promise<string> {
    const header = { alg: 'HS256', typ: 'JWT' };
    const nowTime = Math.floor(Date.now() / 1000);
    const tokenPayload = { ...payload, iat: nowTime, exp: nowTime + expiresIn };

    // 使用 TextEncoder 处理 UTF-8 字符串
    const encoder = new TextEncoder();

    const base64UrlEncode = (str: string): string => {
        const bytes = encoder.encode(str);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    };

    const base64Header = base64UrlEncode(JSON.stringify(header));
    const base64Payload = base64UrlEncode(JSON.stringify(tokenPayload));

    const key = await crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );

    const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`${base64Header}.${base64Payload}`));
    const base64Signature = btoa(String.fromCharCode(...new Uint8Array(signature))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

    return `${base64Header}.${base64Payload}.${base64Signature}`;
}

// 验证 JWT Token
export async function verifyToken(token: string, secret: string): Promise<{ valid: boolean; payload?: any }> {
    try {
        const [base64Header, base64Payload, base64Signature] = token.split('.');
        if (!base64Header || !base64Payload || !base64Signature) {
            return { valid: false };
        }

        const encoder = new TextEncoder();
        const key = await crypto.subtle.importKey(
            'raw',
            encoder.encode(secret),
            { name: 'HMAC', hash: 'SHA-256' },
            false,
            ['verify']
        );

        const signatureData = Uint8Array.from(atob(base64Signature.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
        const valid = await crypto.subtle.verify('HMAC', key, signatureData, encoder.encode(`${base64Header}.${base64Payload}`));

        if (!valid) {
            return { valid: false };
        }

        const payload = JSON.parse(atob(base64Payload.replace(/-/g, '+').replace(/_/g, '/')));

        // 检查过期
        if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) {
            return { valid: false };
        }

        return { valid: true, payload };
    } catch {
        return { valid: false };
    }
}

// 生成随机 Token (用于邮箱验证、密码重置)
export function generateRandomToken(): string {
    const array = new Uint8Array(32);
    crypto.getRandomValues(array);
    return Array.from(array).map(b => b.toString(16).padStart(2, '0')).join('');
}

// 邮箱格式验证
export function isValidEmail(email: string): boolean {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
}

// 密码强度验证 (至少8位，包含字母和数字)
export function isValidPassword(password: string): boolean {
    return password.length >= 8 && /[a-zA-Z]/.test(password) && /\d/.test(password);
}
