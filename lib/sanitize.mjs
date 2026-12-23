import sanitize from "sanitize-html";
import { rewriteLinks } from "./html.mjs";

const IFRAME_HOSTS = ["www.youtube.com", "www.youtube-nocookie.com", "player.vimeo.com", "www.google.com"];

const OPTIONS = {
  allowedTags: [
    "a", "abbr", "audio", "b", "blockquote", "br", "caption", "cite", "code", "col", "colgroup",
    "dd", "del", "div", "dl", "dt", "em", "figcaption", "figure", "h1", "h2", "h3", "h4", "h5", "h6",
    "hr", "i", "iframe", "img", "ins", "li", "mark", "ol", "p", "picture", "pre", "q", "s", "small",
    "source", "span", "strong", "sub", "sup", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "u", "ul", "video",
  ],
  allowedAttributes: {
    "*": ["class", "style", "id", "title", "dir", "lang"],
    a: ["href", "name", "target", "rel"],
    img: ["src", "srcset", "sizes", "alt", "width", "height", "loading", "decoding", "data-src", "data-srcset"],
    iframe: ["src", "width", "height", "title", "loading", "referrerpolicy", "allowfullscreen", "frameborder", "allow"],
    video: ["src", "poster", "controls", "width", "height", "preload", "playsinline"],
    audio: ["src", "controls", "preload"],
    source: ["src", "srcset", "type", "media"],
    td: ["colspan", "rowspan", "align"],
    th: ["colspan", "rowspan", "scope", "align"],
  },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowedSchemesByTag: { img: ["http", "https", "data"] },
  allowProtocolRelative: false,
  allowedIframeHostnames: IFRAME_HOSTS,
  disallowedTagsMode: "discard",
  exclusiveFilter: (frame) => frame.tag === "iframe" && !frame.attribs.src,
  transformTags: {
    a: (tagName, attribs) => {
      const next = { ...attribs };
      if (next.target === "_blank") {
        next.rel = "noopener noreferrer";
      }
      return { tagName, attribs: next };
    },
    iframe: (tagName, attribs) => {
      const src = attribs.src || attribs["data-src"] || "";
      const next = { ...attribs, src, loading: "lazy", referrerpolicy: "no-referrer" };
      delete next["data-src"];
      return { tagName, attribs: next };
    },
  },
};

export function sanitizeHtml(html) {
  return sanitize(rewriteLinks(html || ""), OPTIONS);
}
