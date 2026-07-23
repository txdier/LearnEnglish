import type { Env } from '../index';

interface SendEmailOptions {
  to: string;
  subject: string;
  html: string;
}

export async function sendEmail(env: Env, options: SendEmailOptions): Promise<boolean> {
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `LearnEnglish <${env.EMAIL_FROM || 'noreply@resend.dev'}>`,
        to: options.to,
        subject: options.subject,
        html: options.html,
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.error('发送邮件失败:', response.status, detail.slice(0, 500));
      return false;
    }

    return true;
  } catch (error) {
    console.error('发送邮件失败:', error);
    return false;
  }
}

export function getVerifyEmailTemplate(username: string, verifyUrl: string): string {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }
        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
        .header { text-align: center; padding: 20px 0; }
        .header h1 { color: #4F46E5; margin: 0; }
        .content { background: #f9fafb; border-radius: 8px; padding: 30px; margin: 20px 0; }
        .button { display: inline-block; background: #4F46E5; color: white; padding: 12px 30px; border-radius: 6px; text-decoration: none; font-weight: 500; }
        .footer { text-align: center; color: #6b7280; font-size: 14px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>📚 LearnEnglish</h1>
        </div>
        <div class="content">
          <p>Hi ${username},</p>
          <p>感谢您注册 LearnEnglish！请点击下方按钮验证您的邮箱：</p>
          <p style="text-align: center; margin: 30px 0;">
            <a href="${verifyUrl}" class="button">验证邮箱</a>
          </p>
          <p style="color: #6b7280; font-size: 14px;">链接有效期为 24 小时。如果按钮无法点击，请复制以下链接到浏览器：</p>
          <p style="word-break: break-all; color: #4F46E5;">${verifyUrl}</p>
        </div>
        <div class="footer">
          <p>如果您没有注册 LearnEnglish，请忽略此邮件。</p>
        </div>
      </div>
    </body>
    </html>
  `;
}

export function getResetPasswordTemplate(username: string, resetUrl: string): string {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }
        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
        .header { text-align: center; padding: 20px 0; }
        .header h1 { color: #4F46E5; margin: 0; }
        .content { background: #f9fafb; border-radius: 8px; padding: 30px; margin: 20px 0; }
        .button { display: inline-block; background: #DC2626; color: white; padding: 12px 30px; border-radius: 6px; text-decoration: none; font-weight: 500; }
        .footer { text-align: center; color: #6b7280; font-size: 14px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>📚 LearnEnglish</h1>
        </div>
        <div class="content">
          <p>Hi ${username},</p>
          <p>您请求重置密码。请点击下方按钮设置新密码：</p>
          <p style="text-align: center; margin: 30px 0;">
            <a href="${resetUrl}" class="button">重置密码</a>
          </p>
          <p style="color: #6b7280; font-size: 14px;">链接有效期为 1 小时。如果按钮无法点击，请复制以下链接到浏览器：</p>
          <p style="word-break: break-all; color: #4F46E5;">${resetUrl}</p>
        </div>
        <div class="footer">
          <p>如果您没有请求重置密码，请忽略此邮件。</p>
        </div>
      </div>
    </body>
    </html>
  `;
}
