"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  addComment,
  addSubmission,
  audit,
  cancelMembership,
  checkoutMembership,
  deleteMedia,
  deleteTaxonomy,
  deleteUser,
  getPlanById,
  checkRateLimit,
  countRecentAudit,
  login,
  openSession,
  requestReset,
  resetPassword,
  restoreRevision,
  revokeToken,
  saveContent,
  saveMenus,
  savePlan,
  saveSiteSettings,
  saveTaxonomy,
  saveUploadedMedia,
  saveUser,
  saveWidgetSettings,
  setCommentStatus,
  setMembershipProviderRef,
  setUserPassword,
  updateMedia,
  updateProfile,
} from "./db.mjs";
import { safeNext } from "./html.mjs";
import { currentUser, sessionToken } from "./auth";
import { mailConfigured, sendMail, siteUrl } from "./mail";
import { createStripeCheckout, stripeConfigured } from "./stripe";
import { fixedWindowLimit, hashToken } from "./redis";

const RATE_LIMITS = {
  login: { ip: 8, global: 80, windowSeconds: 600 },
  reset: { ip: 5, global: 50, windowSeconds: 600 },
  comment: { ip: 6, global: 120, windowSeconds: 600 },
  contact: { ip: 5, global: 60, windowSeconds: 600 },
} as const;

type RateScope = keyof typeof RATE_LIMITS;

// Redis 優先（原子 Lua）；Redis 不可用時降級 SQLite checkRateLimit
async function limited(scope: RateScope, ipValue: string): Promise<boolean> {
  const rule = RATE_LIMITS[scope];
  const result = await fixedWindowLimit({
    ipKey: `aw:rl:${scope}:ip:${hashToken(ipValue)}`,
    globalKey: `aw:rl:${scope}:global`,
    ipLimit: rule.ip,
    ipWindowSeconds: rule.windowSeconds,
    globalLimit: rule.global,
    globalWindowSeconds: rule.windowSeconds,
  });
  if (result) return !result.allowed;
  return await checkRateLimit(`${scope}:${ipValue}`, rule.ip, rule.windowSeconds * 1000);
}

async function ip() {
  const h = await headers();
  const trusted = Math.max(0, Number(process.env.TRUSTED_PROXY_HOPS || 0));
  if (trusted > 0) {
    const xff = h.get("x-forwarded-for");
    if (xff) {
      const parts = xff.split(",").map((part) => part.trim()).filter(Boolean);
      if (parts.length) return parts[Math.max(0, parts.length - trusted)] || "unknown";
    }
    const real = h.get("x-real-ip")?.trim();
    if (real) return real;
  }
  return "direct";
}

async function securityAlert(subject: string, text: string) {
  if (!mailConfigured()) return;
  const to = process.env.CONTACT_EMAIL || process.env.MAIL_FROM || "";
  if (!to) return;
  try {
    await sendMail({ to, subject: `[Security] ${subject}`, text });
  } catch {
    /* alert failure must not break the request */
  }
}

function cookie(token: string, remember = false) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: (remember ? 30 : 14) * 24 * 60 * 60,
    value: token,
    name: "aw_session",
  };
}

export async function loginAction(formData: FormData) {
  const next = safeNext(String(formData.get("next") || "/"));
  const clientIp = await ip();
  const fail = `/login/?error=credentials&next=${encodeURIComponent(next)}`;
  if (await limited("login", clientIp)) {
    await audit(null, "auth.login_rate_limited", clientIp);
    const blocked = await countRecentAudit("auth.login_rate_limited", 15);
    if (blocked >= 3) await securityAlert("Login rate limit triggered", `IP: ${clientIp}\nBlocked attempts (15 min): ${blocked}`);
    redirect(`/login/?error=rate&next=${encodeURIComponent(next)}`);
  }
  const identifier = String(formData.get("log") || "").trim();
  const user = await login(identifier, String(formData.get("pwd") || ""));
  if (!user) {
    await audit(null, "auth.login_failed", `${identifier.slice(0, 80)}@${clientIp}`);
    const fails = await countRecentAudit("auth.login_failed", 15);
    if (fails >= 5 && fails % 5 === 0) {
      await securityAlert("Multiple failed logins", `${fails} failed login attempts in 15 minutes.\nIP: ${clientIp}\nLast identifier: ${identifier.slice(0, 80)}`);
    }
    redirect(fail);
  }
  const token = await openSession(user.id);
  const jar = await cookies();
  jar.set(cookie(token, String(formData.get("rememberme") || "") === "forever"));
  await audit(user.id, "auth.login", user.slug);
  redirect(next);
}

export async function logoutAction() {
  const token = await sessionToken();
  await revokeToken(token);
  const jar = await cookies();
  jar.delete("aw_session");
  redirect("/");
}

export async function resetRequestAction(formData: FormData) {
  const ident = String(formData.get("log") || "");
  if (await limited("reset", await ip())) redirect("/login/?action=reset_pass&error=rate");
  const reset = await requestReset(ident);
  let mailed = false;
  if (reset?.email && mailConfigured()) {
    try {
      mailed = await sendMail({
        to: reset.email,
        subject: "重設密碼 - Aaron 世界",
        text: `請開啟以下連結重設密碼（一小時內有效）：\n${siteUrl()}/login/?action=reset_pass&key=${encodeURIComponent(reset.token)}`,
        html: `<p>請開啟以下連結重設密碼（一小時內有效）：</p><p><a href="${siteUrl()}/login/?action=reset_pass&key=${encodeURIComponent(reset.token)}">重設密碼</a></p>`,
      });
    } catch {
      mailed = false;
    }
  }
  const dev = process.env.NODE_ENV !== "production" && reset ? `&dev=${encodeURIComponent(reset.token)}` : "";
  redirect(`/login/?action=reset_pass&sent=1${mailed ? "&mailed=1" : ""}${dev}`);
}

export async function resetPasswordAction(formData: FormData) {
  const token = String(formData.get("key") || "");
  const password = String(formData.get("password") || "");
  const again = String(formData.get("again") || "");
  if (password.length < 8 || password !== again) redirect(`/login/?action=reset_pass&key=${encodeURIComponent(token)}&error=password`);
  if (!resetPassword(token, password)) redirect("/login/?action=reset_pass&error=token");
  redirect("/login/?reset=1");
}

export async function commentAction(formData: FormData) {
  const path = safeNext(String(formData.get("path") || "/"));
  if (String(formData.get("hp_field") || "")) redirect(`${path}#show-comments`);
  if (await limited("comment", await ip())) redirect(`${path}?comment=rate#show-comments`);
  const user = await currentUser();
  const email = String(formData.get("email") || user?.email || "");
  const name = String(formData.get("author") || user?.display_name || "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || name.trim().length < 1) {
    redirect(`${path}?comment=invalid#show-comments`);
  }
  try {
    await addComment({
      contentId: String(formData.get("contentId") || ""),
      parentId: null,
      userId: user?.id || null,
      name,
      email,
      body: String(formData.get("comment") || ""),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`${path}?comment=${encodeURIComponent(message)}#show-comments`);
  }
  revalidatePath(path);
  redirect(`${path}?comment=pending#show-comments`);
}

export async function contactAction(formData: FormData) {
  if (String(formData.get("website") || "")) redirect("/contact/?sent=1");
  if (await limited("contact", await ip())) redirect("/contact/?error=rate");
  const name = String(formData.get("your-name") || "").trim();
  const email = String(formData.get("your-email") || "").trim();
  const subject = String(formData.get("your-subject") || "").trim();
  const message = String(formData.get("your-message") || "").trim();
  if (!name || !subject || message.length < 2) redirect("/contact/?error=invalid");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) redirect("/contact/?error=email");
  const dedupe = `${email}:${subject}:${message}`.slice(0, 300);
  await addSubmission("contact", { name, email, subject, message }, dedupe);
  let mailed = false;
  if (mailConfigured()) {
    const to = process.env.CONTACT_EMAIL || process.env.MAIL_FROM || "";
    try {
      mailed = await sendMail({
        to,
        subject: `[網站表單] ${subject}`,
        text: `名稱：${name}\n電郵：${email}\n主旨：${subject}\n\n${message}`,
        html: `<p><b>名稱：</b>${name}</p><p><b>電郵：</b>${email}</p><p><b>主旨：</b>${subject}</p><p>${message.replace(/\n/g, "<br />")}</p>`,
      });
    } catch {
      mailed = false;
    }
  }
  redirect(`/contact/?sent=1${mailed ? "&mailed=1" : ""}`);
}

export async function profileAction(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login/?next=/會員會籍戶口/your-profile/");
  try {
    await updateProfile(user.id, String(formData.get("display_name") || ""));
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/會員會籍戶口/your-profile/?error=${encodeURIComponent(message)}`);
  }
  redirect("/會員會籍戶口/your-profile/?saved=1");
}

export async function checkoutAction(formData: FormData) {
  const user = await currentUser();
  const planId = String(formData.get("plan") || "");
  if (!user) redirect(`/login/?next=${encodeURIComponent("/會員會籍戶口/會員會籍結帳/")}`);
  let externalUrl = "";
  try {
    const plan = await getPlanById(planId);
    if (!plan) throw new Error("沒有這個會籍");
    const membershipId = await checkoutMembership(user.id, planId);
    const price = typeof plan.rules?.price === "number" ? plan.rules.price : null;
    if (stripeConfigured() && price && price > 0) {
      const session = await createStripeCheckout({
        membershipId,
        planName: plan.name,
        price,
        userEmail: user.email,
        successUrl: `${siteUrl()}/會員會籍戶口/確認會員會籍/?status=success`,
        cancelUrl: `${siteUrl()}/會員會籍戶口/會員會籍結帳/?canceled=1`,
      });
      await setMembershipProviderRef(membershipId, session.id);
      externalUrl = session.url;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/會員會籍戶口/會員會籍結帳/?error=${encodeURIComponent(message)}`);
  }
  if (externalUrl) redirect(externalUrl);
  redirect("/會員會籍戶口/確認會員會籍/?status=pending");
}

export async function cancelAction(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login/?next=/會員會籍戶口/會員會籍取消/");
  try {
    await cancelMembership(user.id, String(formData.get("membership") || ""));
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/會員會籍戶口/會員會籍取消/?error=${encodeURIComponent(message)}`);
  }
  redirect("/會員會籍戶口/會員會籍取消/?canceled=1");
}

async function requireAdmin() {
  const user = await currentUser();
  if (!user || user.role !== "admin") redirect("/login/?next=/admin/");
  return user;
}

export async function saveContentAction(formData: FormData) {
  const user = await requireAdmin();
  const categories = formData.getAll("categories").map(String);
  const tags = formData.getAll("tags").map(String);
  const newTags = String(formData.get("newTags") || "")
    .split(/[,，\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
  const id = String(formData.get("id") || "");
  let saved = "";
  try {
    saved = await saveContent(
      {
        id: id || null,
        type: String(formData.get("type") || "post"),
        slug: String(formData.get("slug") || ""),
        publicPath: String(formData.get("publicPath") || ""),
        title: String(formData.get("title") || ""),
        body: String(formData.get("body") || ""),
        excerpt: String(formData.get("excerpt") || ""),
        status: String(formData.get("status") || "draft"),
        publishedLocal: String(formData.get("publishedLocal") || ""),
        commentStatus: String(formData.get("commentStatus") || "open"),
        membersOnly: formData.get("membersOnly") === "1",
        sticky: formData.get("sticky") === "1",
        categories,
        tags,
        newTags,
        metaTitle: String(formData.get("metaTitle") || ""),
        metaDescription: String(formData.get("metaDescription") || ""),
        image: String(formData.get("image") || ""),
        imageAlt: String(formData.get("imageAlt") || ""),
        imageCaption: String(formData.get("imageCaption") || ""),
      },
      user.id,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/admin/edit/?id=${id}&error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/", "layout");
  redirect(`/admin/edit/?id=${saved}&saved=1`);
}

export async function saveWidgetsAction(formData: FormData) {
  const user = await requireAdmin();
  try {
    await saveWidgetSettings(user.id, {
      mode: String(formData.get("mode") || "manual"),
      count: formData.get("count"),
      footerCount: formData.get("footerCount"),
      popularTitle: String(formData.get("popularTitle") || ""),
      tagcloudTitle: String(formData.get("tagcloudTitle") || ""),
      manualPaths: String(formData.get("manualPaths") || "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/admin/widgets/?error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/", "layout");
  redirect("/admin/widgets/?saved=1");
}

export async function saveTaxonomyAction(formData: FormData) {
  const user = await requireAdmin();
  const id = String(formData.get("id") || "");
  const kind = String(formData.get("kind") || "category");
  try {
    await saveTaxonomy(user.id, {
      id: id || null,
      kind,
      name: String(formData.get("name") || ""),
      slug: String(formData.get("slug") || ""),
      description: String(formData.get("description") || ""),
      color: String(formData.get("color") || ""),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/admin/taxonomies/?error=${encodeURIComponent(message)}#${kind}`);
  }
  revalidatePath("/", "layout");
  redirect(`/admin/taxonomies/?saved=1#${kind}`);
}

export async function deleteTaxonomyAction(formData: FormData) {
  const user = await requireAdmin();
  const kind = String(formData.get("kind") || "category");
  try {
    await deleteTaxonomy(user.id, String(formData.get("id") || ""));
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/admin/taxonomies/?error=${encodeURIComponent(message)}#${kind}`);
  }
  revalidatePath("/", "layout");
  redirect(`/admin/taxonomies/?deleted=1#${kind}`);
}

export async function uploadMediaAction(formData: FormData) {
  const user = await requireAdmin();
  try {
    const file = formData.get("file");
    if (!(file instanceof File) || !file.size) throw new Error("請選擇檔案");
    const data = Buffer.from(await file.arrayBuffer());
    await saveUploadedMedia(user.id, {
      originalName: file.name,
      mimeType: file.type || "",
      data,
      alt: String(formData.get("alt") || ""),
      caption: String(formData.get("caption") || ""),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/admin/media/?error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/", "layout");
  redirect("/admin/media/?saved=1");
}

export async function updateMediaAction(formData: FormData) {
  const user = await requireAdmin();
  const id = String(formData.get("id") || "");
  try {
    await updateMedia(user.id, id, {
      alt: String(formData.get("alt") || ""),
      caption: String(formData.get("caption") || ""),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/admin/media/?error=${encodeURIComponent(message)}`);
  }
  redirect("/admin/media/?saved=1");
}

export async function deleteMediaAction(formData: FormData) {
  const user = await requireAdmin();
  try {
    await deleteMedia(user.id, String(formData.get("id") || ""));
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/admin/media/?error=${encodeURIComponent(message)}`);
  }
  redirect("/admin/media/?deleted=1");
}

export async function saveUserAction(formData: FormData) {
  const user = await requireAdmin();
  const id = String(formData.get("id") || "");
  try {
    const targetRole = String(formData.get("role") || "author");
    const targetStatus = String(formData.get("status") || "active");
    if (id === user.id && (targetRole !== "admin" || targetStatus !== "active")) {
      throw new Error("不能移除或停用自己的管理員帳戶");
    }
    await saveUser(user.id, {
      id: id || null,
      displayName: String(formData.get("displayName") || ""),
      slug: String(formData.get("slug") || ""),
      email: String(formData.get("email") || ""),
      bio: String(formData.get("bio") || ""),
      avatar: String(formData.get("avatar") || ""),
      url: String(formData.get("url") || ""),
      role: targetRole,
      status: targetStatus,
      password: String(formData.get("password") || ""),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/admin/users/${id ? `?id=${id}&` : "?"}error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/", "layout");
  redirect(`/admin/users/?id=${id || "new"}&saved=1`);
}

export async function deleteUserAction(formData: FormData) {
  const user = await requireAdmin();
  try {
    await deleteUser(user.id, String(formData.get("id") || ""));
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/admin/users/?error=${encodeURIComponent(message)}`);
  }
  redirect("/admin/users/?deleted=1");
}

export async function moderateAction(formData: FormData) {
  const user = await requireAdmin();
  try {
    await setCommentStatus(String(formData.get("id") || ""), String(formData.get("status") || ""), user.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/admin/comments/?error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/", "layout");
  redirect("/admin/comments/?saved=1");
}

export async function savePlanAction(formData: FormData) {
  const user = await requireAdmin();
  await savePlan(user.id, {
    id: String(formData.get("id") || ""),
    name: String(formData.get("name") || ""),
    price: String(formData.get("price") || ""),
    note: String(formData.get("note") || ""),
  });
  redirect("/admin/?plan=1");
}

export async function restoreRevisionAction(formData: FormData) {
  const user = await requireAdmin();
  const revisionId = String(formData.get("revisionId") || "");
  const contentId = String(formData.get("contentId") || "");
  let restoredId = "";
  try {
    restoredId = await restoreRevision(user.id, revisionId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/admin/revisions/?id=${contentId}&error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/", "layout");
  redirect(`/admin/edit/?id=${restoredId}&saved=1`);
}

export async function saveMenusAction(formData: FormData) {
  const user = await requireAdmin();
  try {
    await saveMenus(user.id, {
      navText: String(formData.get("navMenu") || ""),
      footerText: String(formData.get("footerMenu") || ""),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/admin/menus/?error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/", "layout");
  redirect("/admin/menus/?saved=1");
}

export async function saveSiteSettingsAction(formData: FormData) {
  const user = await requireAdmin();
  await saveSiteSettings(user.id, {
    siteTitle: String(formData.get("siteTitle") || ""),
    siteDescription: String(formData.get("siteDescription") || ""),
    homeMetaTitle: String(formData.get("homeMetaTitle") || ""),
    homeMetaDescription: String(formData.get("homeMetaDescription") || ""),
  });
  revalidatePath("/", "layout");
  redirect("/admin/settings/?saved=1");
}


export async function forcePasswordChangeAction(formData: FormData) {
  const user = await requireAdmin();
  const password = String(formData.get("password") || "");
  const again = String(formData.get("again") || "");
  if (password.length < 8 || password !== again) {
    redirect(`/change-password/?error=${encodeURIComponent("密碼至少 8 個字，而且兩次要相同。")}`);
  }
  try {
    await setUserPassword(user.id, password);
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/change-password/?error=${encodeURIComponent(message)}`);
  }
  redirect("/login/?changed=1&next=/admin/");
}
