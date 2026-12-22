"use client";

import { useState } from "react";

type MediaItem = { id: string; url: string; alt: string };

export function ImagePicker({ initial, media }: { initial: string; media: MediaItem[] }) {
  const [value, setValue] = useState(initial || "");
  const [open, setOpen] = useState(false);
  return (
    <div className="field">
      <label>圖片 URL</label>
      <input name="image" value={value} onChange={(event) => setValue(event.target.value)} placeholder="/wp-content/uploads/..." />
      <p className="meta">
        <button type="button" className="button" onClick={() => setOpen((current) => !current)}>
          {open ? "收合媒體庫" : "從媒體庫選擇"}
        </button>{" "}
        <a href="/admin/media/" target="_blank" rel="noreferrer">上載新圖片</a>
      </p>
      {value ? <img className="picker-preview" src={value} alt="" /> : null}
      {open ? (
        <div className="picker-grid">
          {media.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`picker-item${item.url === value ? " selected" : ""}`}
              title={item.alt || item.url}
              onClick={() => {
                setValue(item.url);
                setOpen(false);
              }}
            >
              <img src={item.url} alt={item.alt} loading="lazy" />
            </button>
          ))}
          {media.length ? null : <p className="meta">媒體庫未有圖片。</p>}
        </div>
      ) : null}
    </div>
  );
}
