"use client";

import { useEffect, useState } from "react";
import { formatDate } from "@/lib/html.mjs";

type Slide = {
  title: string;
  path: string;
  image?: string | null;
  publishedLocal?: string | null;
  readMinutes?: number | null;
  authorName?: string;
  authorSlug?: string;
  categories?: { name: string; slug: string; color: string }[];
};

export function Slider({ posts }: { posts: Slide[] }) {
  const [index, setIndex] = useState(0);
  const count = posts.length;

  useEffect(() => {
    if (count < 2) return;
    const timer = setInterval(() => {
      setIndex((current) => (current + 1) % count);
    }, 3000);
    return () => clearInterval(timer);
  }, [count]);

  if (!posts.length) return null;

  function go(delta: number) {
    setIndex((current) => (current + delta + count) % count);
  }

  return (
    <section
      className="slider wrap"
      aria-roledescription="carousel"
      aria-label="特色文章"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") go(-1);
        if (event.key === "ArrowRight") go(1);
      }}
    >
      {posts.map((post, slideIndex) => (
        <a
          key={post.path}
          className={`slide${slideIndex === index ? " active" : ""}`}
          href={post.path}
          style={{ backgroundImage: post.image ? `url(${post.image})` : undefined }}
          aria-hidden={slideIndex === index ? undefined : true}
        >
          <span className="shade" />
          <span className="info">
            <span className="pills">
              {(post.categories || []).map((cat) => (
                <span key={cat.slug} style={{ background: cat.color, color: cat.color.toLowerCase() === "#fdd948" ? "#242323" : "#fff" }}>
                  {cat.name}
                </span>
              ))}
            </span>
            <h2>{post.title}</h2>
            <span className="meta">
              {post.authorName ? <span>{post.authorName}</span> : null}
              {post.publishedLocal ? <time dateTime={post.publishedLocal.slice(0, 10)}>{formatDate(post.publishedLocal)}</time> : null}
              {post.readMinutes ? <span>{post.readMinutes} Min Read</span> : null}
            </span>
          </span>
        </a>
      ))}
      <div className="slider-nav">
        <button type="button" aria-label="上一則" onClick={() => go(-1)}>‹</button>
        <button type="button" aria-label="下一則" onClick={() => go(1)}>›</button>
      </div>
      <div className="dots">
        {posts.map((item, dot) => (
          <button key={item.path} type="button" aria-label={`第 ${dot + 1} 則，共 ${count} 則`} aria-current={dot === index ? "true" : undefined} onClick={() => setIndex(dot)} />
        ))}
      </div>
    </section>
  );
}
