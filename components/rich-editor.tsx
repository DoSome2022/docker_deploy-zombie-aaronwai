"use client";

import { useEffect, useRef, useState } from "react";

export function RichEditor({ defaultValue }: { defaultValue: string }) {
  const [htmlMode, setHtmlMode] = useState(false);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const sourceRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (surfaceRef.current) surfaceRef.current.innerHTML = defaultValue;
    if (sourceRef.current) sourceRef.current.value = defaultValue;
  }, [defaultValue]);

  function syncFromSurface() {
    if (sourceRef.current && surfaceRef.current) sourceRef.current.value = surfaceRef.current.innerHTML;
  }

  function exec(command: string, value?: string) {
    if (htmlMode) return;
    surfaceRef.current?.focus();
    document.execCommand(command, false, value);
    syncFromSurface();
  }

  function addLink() {
    if (htmlMode) return;
    const url = window.prompt("連結 URL");
    if (url) exec("createLink", url);
  }

  function addImage() {
    if (htmlMode) return;
    const url = window.prompt("圖片 URL（可先到媒體庫上載或複製）");
    if (url) exec("insertImage", url);
  }

  function toggleMode() {
    if (!htmlMode) {
      syncFromSurface();
      setHtmlMode(true);
    } else {
      if (surfaceRef.current && sourceRef.current) surfaceRef.current.innerHTML = sourceRef.current.value;
      setHtmlMode(false);
    }
  }

  return (
    <div className="rich-editor">
      <div className="rich-toolbar">
        <button type="button" onClick={() => exec("bold")} title="粗體"><b>B</b></button>
        <button type="button" onClick={() => exec("italic")} title="斜體"><i>I</i></button>
        <button type="button" onClick={() => exec("formatBlock", "H2")}>H2</button>
        <button type="button" onClick={() => exec("formatBlock", "H3")}>H3</button>
        <button type="button" onClick={() => exec("formatBlock", "BLOCKQUOTE")}>引用</button>
        <button type="button" onClick={() => exec("insertUnorderedList")}>• 清單</button>
        <button type="button" onClick={() => exec("insertOrderedList")}>1. 清單</button>
        <button type="button" onClick={addLink}>連結</button>
        <button type="button" onClick={addImage}>圖片</button>
        <button type="button" onClick={() => exec("removeFormat")}>清除格式</button>
        <button type="button" onClick={toggleMode}>{htmlMode ? "視覺模式" : "HTML 模式"}</button>
      </div>
      <div
        ref={surfaceRef}
        className="rich-surface"
        contentEditable={!htmlMode}
        suppressContentEditableWarning
        onInput={syncFromSurface}
        data-placeholder="在這裡輸入文章內容…"
        style={{ display: htmlMode ? "none" : "block" }}
      />
      <textarea
        ref={sourceRef}
        name="body"
        className="rich-source"
        defaultValue={defaultValue}
        readOnly={!htmlMode}
        style={{ display: htmlMode ? "block" : "none" }}
        onChange={(event) => {
          if (surfaceRef.current) surfaceRef.current.innerHTML = event.target.value;
        }}
      />
    </div>
  );
}
