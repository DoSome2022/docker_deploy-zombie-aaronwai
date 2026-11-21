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
  login,
  openSession,
  requestReset,
  resetPassword,
  revokeToken,
  batchCommentStatus,
  batchContentStatus,
  deleteMedia,
  registerUser,
  saveContent,
  saveMediaMeta,
  savePlan,
  saveSiteSettings,
  saveTaxonomy,
  saveUpload,
  setCommentStatus,
  updateProfile,
} from "./db.mjs";
import { safeNext } from "./html.mjs";
import { currentUser, sessionToken } from "./auth";

const hits = new Map<string, number[]>();

// ponytail: in-memory rate limit, ceiling is one Node process; upgrade path is a shared store.
function limited(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const recent = (hits.get(key) || []).filter((stamp) => now - stamp < windowMs);
  if (recent.length >= max) return true;
  recent.push(now);
  hits.set(key, recent);
  return false;
}

async function ip() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

function cookie(token: string) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: 14 * 24 * 60 * 60,
    value: token,
    name: "aw_session",
  };
}

export async function loginAction(formData: FormData) {
  const next = safeNext(String(formData.get("next") || "/"));
  const fail = `/login/?error=credentials&next=${encodeURIComponent(next)}`;
  if (await limited(`login:${await ip()}`, 8, 10 * 60 * 1000)) {
    redirect(`/login/?error=rate&next=${encodeURIComponent(next)}`);
  }
  const user = login(String(formData.get("log") || ""), String(formData.get("pwd") || ""));
  if (!user) redirect(fail);
  const token = openSession(user.id);
  const jar = await cookies();
  jar.set(cookie(token));
  audit(user.id, "auth.login", user.slug);
  redirect(next);
}

export async function logoutAction() {
  const token = await sessionToken();
  revokeToken(token);
  const jar = await cookies();
  jar.delete("aw_session");
  redirect("/");
}

export async function resetRequestAction(formData: FormData) {
  const ident = String(formData.get("log") || "");
  if (await limited(`reset:${await ip()}`, 5, 10 * 60 * 1000)) redirect("/login/?action=reset_pass&error=rate");
  const token = requestReset(ident);
  const dev = process.env.NODE_ENV !== "production" && token ? `&dev=${encodeURIComponent(token)}` : "";
  redirect(`/login/?action=reset_pass&sent=1${dev}`);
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
  if (String(formData.get("website") || "")) redirect(`${path}#show-comments`);
  if (await limited(`comment:${await ip()}`, 6, 10 * 60 * 1000)) redirect(`${path}?comment=rate#show-comments`);
  const user = await currentUser();
  const email = String(formData.get("email") || user?.email || "");
  const name = String(formData.get("author") || user?.display_name || "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || name.trim().length < 1) {
    redirect(`${path}?comment=invalid#show-comments`);
  }
  try {
    addComment({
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
  if (await limited(`contact:${await ip()}`, 5, 10 * 60 * 1000)) redirect("/contact/?error=rate");
  const name = String(formData.get("your-name") || "").trim();
  const email = String(formData.get("your-email") || "").trim();
  const subject = String(formData.get("your-subject") || "").trim();
  const message = String(formData.get("your-message") || "").trim();
  if (!name || !subject || message.length < 2) redirect("/contact/?error=invalid");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) redirect("/contact/?error=email");
  const dedupe = `${email}:${subject}:${message}`.slice(0, 300);
  addSubmission("contact", { name, email, subject, message }, dedupe);
  redirect("/contact/?sent=1");
}

export async function profileAction(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login/?next=/會員會籍戶口/your-profile/");
  try {
    updateProfile(user.id, String(formData.get("display_name") || ""));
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
  try {
    checkoutMembership(user.id, planId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/會員會籍戶口/會員會籍結帳/?error=${encodeURIComponent(message)}`);
  }
  redirect("/會員會籍戶口/確認會員會籍/?status=pending");
}

export async function cancelAction(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login/?next=/會員會籍戶口/會員會籍取消/");
  try {
    cancelMembership(user.id, String(formData.get("membership") || ""));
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
  const id = String(formData.get("id") || "");
  let saved = "";
  try {
    saved = saveContent(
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
        categories,
        metaTitle: String(formData.get("metaTitle") || ""),
        metaDescription: String(formData.get("metaDescription") || ""),
        image: String(formData.get("image") || ""),
        updatedAt: String(formData.get("updatedAt") || ""),
      },
      user.id,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    redirect(`/admin/edit/?id=${id}&error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/");
  revalidatePath(String(formData.get("publicPath") || "/"));
  redirect(`/admin/edit/?id=${saved}&saved=1`);
}

export async function moderateAction(formData: FormData) {
  const user = await requireAdmin();
  setCommentStatus(String(formData.get("id") || ""), String(formData.get("status") || ""), user.id);
  revalidatePath("/");
  redirect("/admin/comments/");
}

export async function savePlanAction(formData: FormData) {
  const user = await requireAdmin();
  savePlan(user.id, {
    id: String(formData.get("id") || ""),
    name: String(formData.get("name") || ""),
    price: String(formData.get("price") || ""),
    note: String(formData.get("note") || ""),
  });
  redirect("/admin/settings/?plan=1");
}

function fail(path: string, error: unknown) {
  const message = error instanceof Error ? error.message : "error";
  redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`);
}

export async function registerAction(formData: FormData) {
  if (await limited(`register:${await ip()}`, 5, 10 * 60 * 1000)) redirect("/login/?action=register&error=rate");
  const password = String(formData.get("password") || "");
  if (password.length < 8 || password !== String(formData.get("again") || "")) {
    redirect("/login/?action=register&error=password");
  }
  try {
    registerUser({
      name: String(formData.get("name") || ""),
      email: String(formData.get("email") || ""),
      password,
    });
  } catch (error) {
    fail("/login/?action=register", error);
  }
  redirect("/login/?registered=1");
}

export async function batchContentAction(formData: FormData) {
  const user = await requireAdmin();
  const back = safeNext(String(formData.get("back") || "/admin/posts/"));
  let results: { ok: boolean; id: string; title?: string; error?: string }[] = [];
  try {
    results = batchContentStatus(formData.getAll("ids").map(String), String(formData.get("status") || ""), user.id);
  } catch (error) {
    fail(back, error);
  }
  const brief = results.map((item) => ({ ok: item.ok, label: item.title || item.id, error: item.error || "" }));
  redirect(`${back}?batch=${encodeURIComponent(JSON.stringify(brief))}`);
}

export async function batchCommentAction(formData: FormData) {
  const user = await requireAdmin();
  let results: { ok: boolean; id: string; error?: string }[] = [];
  try {
    results = batchCommentStatus(formData.getAll("ids").map(String), String(formData.get("status") || ""), user.id);
  } catch (error) {
    fail("/admin/comments/", error);
  }
  const brief = results.map((item) => ({ ok: item.ok, label: item.id, error: item.error || "" }));
  redirect(`/admin/comments/?batch=${encodeURIComponent(JSON.stringify(brief))}`);
}

export async function saveTaxonomyAction(formData: FormData) {
  const user = await requireAdmin();
  const kind = String(formData.get("kind") || "category");
  try {
    saveTaxonomy(
      {
        id: String(formData.get("id") || ""),
        kind,
        name: String(formData.get("name") || ""),
        slug: String(formData.get("slug") || ""),
        description: String(formData.get("description") || ""),
        color: String(formData.get("color") || ""),
        parentId: String(formData.get("parentId") || ""),
        carouselMediaId: String(formData.get("carouselMediaId") || ""),
      },
      user.id,
    );
  } catch (error) {
    fail(`/admin/taxonomies/?kind=${kind}`, error);
  }
  redirect(`/admin/taxonomies/?kind=${kind}&saved=1`);
}

export async function saveMediaAction(formData: FormData) {
  const user = await requireAdmin();
  try {
    saveMediaMeta(String(formData.get("id") || ""), { alt: String(formData.get("alt") || ""), caption: String(formData.get("caption") || "") }, user.id);
  } catch (error) {
    fail("/admin/media/", error);
  }
  redirect("/admin/media/?saved=1");
}

export async function deleteMediaAction(formData: FormData) {
  const user = await requireAdmin();
  try {
    deleteMedia(String(formData.get("id") || ""), user.id);
  } catch (error) {
    fail("/admin/media/", error);
  }
  redirect("/admin/media/?saved=1");
}

export async function uploadMediaAction(formData: FormData) {
  const user = await requireAdmin();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) redirect("/admin/media/?error=file");
  try {
    saveUpload(user.id, Buffer.from(await file.arrayBuffer()));
  } catch (error) {
    fail("/admin/media/", error);
  }
  redirect("/admin/media/?saved=1");
}

export async function saveSiteAction(formData: FormData) {
  const user = await requireAdmin();
  saveSiteSettings(user.id, {
    title: String(formData.get("title") || ""),
    tagline: String(formData.get("tagline") || ""),
    anyoneCanRegister: formData.get("anyoneCanRegister") === "1" ? "1" : "",
    postsPerPage: String(formData.get("postsPerPage") || ""),
    postsPerFeed: String(formData.get("postsPerFeed") || ""),
    blogPublic: formData.get("blogPublic") === "1" ? "1" : "",
  });
  revalidatePath("/");
  revalidatePath("/feed");
  redirect("/admin/settings/?saved=1");
}
