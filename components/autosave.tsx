"use client";

import { useEffect, useRef, useState } from "react";

export function Autosave({ contentId, formId }: { contentId: string; formId: string }) {
  const [status, setStatus] = useState(contentId ? "尚未改動" : "新文章儲存後才會自動儲存");
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    if (!contentId) return;
    const form = document.getElementById(formId) as HTMLFormElement | null;
    if (!form) return;

    const schedule = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(save, 8000);
    };

    const save = async () => {
      if (!dirty.current || saving.current) return;
      saving.current = true;
      dirty.current = false;
      const fd = new FormData(form);
      const payload = {
        id: contentId,
        title: String(fd.get("title") || ""),
        body: String(fd.get("body") || ""),
        excerpt: String(fd.get("excerpt") || ""),
        metaTitle: String(fd.get("metaTitle") || ""),
        metaDescription: String(fd.get("metaDescription") || ""),
        image: String(fd.get("image") || ""),
        imageAlt: String(fd.get("imageAlt") || ""),
        imageCaption: String(fd.get("imageCaption") || ""),
        status: String(fd.get("status") || "draft"),
        categories: fd.getAll("categories").map(String),
        tags: fd.getAll("tags").map(String),
      };
      try {
        const res = await fetch("/api/admin/autosave/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as { saved_at?: string };
        if (res.ok && data.saved_at) {
          const time = new Date(data.saved_at).toLocaleTimeString("zh-HK", { hour: "2-digit", minute: "2-digit" });
          setStatus(`已自動儲存 ${time}`);
        } else {
          setStatus("自動儲存失敗");
        }
      } catch {
        setStatus("自動儲存失敗");
      } finally {
        saving.current = false;
        if (dirty.current) schedule();
      }
    };

    const onChange = () => {
      dirty.current = true;
      schedule();
    };

    form.addEventListener("input", onChange);
    form.addEventListener("change", onChange);
    return () => {
      form.removeEventListener("input", onChange);
      form.removeEventListener("change", onChange);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [contentId, formId]);

  return <span className="autosave-status" aria-live="polite">{status}</span>;
}
