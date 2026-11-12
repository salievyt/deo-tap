// Table layout and inline styles keep the message usable in email clients.
// The logo uses PNG because many email clients do not display SVG images.
export function loginEmail(code) {
  if (!/^\d{6}$/.test(code)) throw new TypeError('Invalid login code');
  const text = `Ваш код входа в DEO TAP: ${code}\n\nКод действует 10 минут. Введите его в том же браузере, где запросили вход. Никому не сообщайте код. Если вы не запрашивали вход, проигнорируйте письмо.`;
  const html = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Код входа в DEO TAP</title></head>
<body style="margin:0;padding:0;background-color:#f4f3f0;color:#202020;font-family:Arial,Helvetica,sans-serif;">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">Ваш код для входа в DEO TAP. Действует 10 минут.</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f4f3f0;"><tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;background-color:#ffffff;border:1px solid #e8e5df;border-radius:24px;">
<tr><td align="center" style="padding:24px 24px 20px;background-color:#202020;border-radius:24px 24px 0 0;">
<img src="https://tap.deo-core.codes/images/brand/deocore-logo.png" width="88" height="88" alt="DEO CORE" style="display:block;width:88px;height:88px;border:0;">
<p style="margin:0;color:#ffffff;font-size:16px;font-weight:bold;letter-spacing:3px;">DEO TAP</p>
<p style="margin:8px 0 0;color:#c6c3be;font-size:12px;line-height:18px;">Всё начинается с касания</p></td></tr>
<tr><td style="padding:32px 28px;">
<p style="margin:0 0 10px;color:#b65b16;font-size:11px;font-weight:bold;letter-spacing:2px;">ПОДТВЕРЖДЕНИЕ ВХОДА</p>
<h1 style="margin:0 0 16px;font-size:28px;line-height:34px;font-weight:bold;color:#202020;">Ваш код готов.</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:24px;color:#62605c;">Введите этот код в том же браузере, где вы запросили вход в DEO TAP.</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center" style="padding:22px 8px;background-color:#fff4e9;border:1px solid #f3cda9;border-radius:16px;">
<span style="font-family:'Courier New',monospace;font-size:36px;line-height:44px;font-weight:bold;letter-spacing:6px;color:#202020;white-space:nowrap;">${code}</span>
</td></tr></table>
<p style="margin:14px 0 26px;text-align:center;font-size:13px;line-height:20px;color:#77726c;">Код действует <strong style="color:#202020;">10 минут</strong></p>
<p style="margin:0 0 10px;font-size:14px;line-height:22px;font-weight:bold;color:#202020;">Никому не сообщайте этот код.</p>
<p style="margin:0;font-size:13px;line-height:21px;color:#77726c;">Если вы не запрашивали вход, просто проигнорируйте письмо. Без кода войти в ваш аккаунт не получится.</p>
</td></tr></table>
<p style="margin:20px 0 0;color:#8c8881;font-size:12px;line-height:20px;">DEO TAP · DEO CORE<br>Автоматическое письмо — отвечать на него не нужно.</p>
</td></tr></table></body></html>`;
  return {subject: 'Код входа в DEO TAP', text, html};
}
