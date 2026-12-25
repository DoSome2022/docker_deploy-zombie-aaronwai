import { saveSiteSettingsAction } from "@/lib/actions";
import { siteSettings } from "@/lib/db.mjs";
import { mailConfigured } from "@/lib/mail";
import { stripeConfigured } from "@/lib/stripe";

export const dynamic = "force-dynamic";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const saved = sp.saved === "1";
  const settings = await siteSettings();
  const mail = mailConfigured();
  const stripe = stripeConfigured();
  return (
    <>
      <h1>網站設定</h1>
      {saved ? <p className="ok">已儲存。</p> : null}
      <form action={saveSiteSettingsAction} className="user-form">
        <div className="field"><label>網站標題</label><input name="siteTitle" defaultValue={settings.siteTitle} /></div>
        <div className="field"><label>網站描述</label><input name="siteDescription" defaultValue={settings.siteDescription} /></div>
        <div className="field"><label>首頁 SEO 標題</label><input name="homeMetaTitle" defaultValue={settings.homeMetaTitle} /></div>
        <div className="field"><label>首頁 SEO 描述</label><textarea name="homeMetaDescription" rows={3} defaultValue={settings.homeMetaDescription} /></div>
        <button className="button" type="submit">儲存設定</button>
      </form>
      <section className="admin-section">
        <h2>電郵同付款設定（可選功能）</h2>
        <p className="meta">呢兩項係「網站寄電郵」同「收會員錢」用嘅外部服務。唔設定網站都行得，只係相關功能會用簡化模式。</p>
        <ul>
          <li>
            <b>電郵寄送：</b>
            {mail
              ? "已設定 ✓ — 忘記密碼會真正寄重設連結電郵；聯絡表單會寄通知去管理員電郵。"
              : "未設定 — 忘記密碼唔會寄電郵（只喺開發模式顯示重設連結）；聯絡表單會儲存但唔會通知你。想啟用：喺 .env.local 加 RESEND_API_KEY，或 SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / MAIL_FROM，然後重開 server。"}
          </li>
          <li>
            <b>付款（Stripe）：</b>
            {stripe
              ? "已設定 ✓ — 會員揀有價錢嘅級別結帳時會跳去 Stripe 付款頁，付款成功後由 webhook 自動啟用會籍。"
              : "未設定 — 會員結帳只會建立「pending（待處理）」會籍，唔會收錢。想啟用：喺 .env.local 加 STRIPE_SECRET_KEY 同 STRIPE_WEBHOOK_SECRET，然後重開 server。"}
          </li>
          <li><b>外掛／主題：</b>Next.js 版冇 WordPress 外掛或主題系統，所有功能（Widget、選單、設定等）都喺呢個後台管理。</li>
        </ul>
      </section>
    </>
  );
}
