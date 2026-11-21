"use client";

import { useEffect, useRef } from "react";

export function DirtyForm({
  action,
  children,
}: {
  action: (formData: FormData) => void | Promise<void>;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const form = ref.current;
    if (!form) return;
    const mark = () => {
      form.dataset.dirty = "1";
    };
    const clear = () => {
      delete form.dataset.dirty;
    };
    const unload = (event: BeforeUnloadEvent) => {
      if (form.dataset.dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    form.addEventListener("input", mark);
    form.addEventListener("submit", clear);
    window.addEventListener("beforeunload", unload);
    return () => {
      form.removeEventListener("input", mark);
      form.removeEventListener("submit", clear);
      window.removeEventListener("beforeunload", unload);
    };
  }, []);
  return (
    <form ref={ref} action={action}>
      {children}
    </form>
  );
}
