import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Page not found - Aaron 世界",
};

export default function NotFound() {
  return (
    <div className="wrap not-found" style={{ padding: "48px 0", textAlign: "center" }}>
      <p className="not-found-code" style={{ fontSize: 72, fontWeight: 700, margin: 0, lineHeight: 1 }}>404</p>
      <h1>Page not found</h1>
      <p>Something&apos;s wrong here...</p>
      <p>We can&apos;t find the page you&apos;re looking.</p>
      <a className="button" href="/">Go back to home</a>
    </div>
  );
}
