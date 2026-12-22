import { encodeCanonicalPath, siteBase } from "./html.mjs";

export function buildPageJsonLd(input = {}) {
  const site = siteBase();
  const siteTitle = input.siteTitle || "Aaron 世界";
  const siteDescription = input.siteDescription || "Aaron 世界";
  const path = input.path || "/";
  const url = `${site}${encodeCanonicalPath(path)}`;
  const pageType = input.pageType || (input.content ? "WebPage" : input.search ? "SearchResultsPage" : "WebPage");
  const graph = [
    {
      "@type": "Organization",
      "@id": `${site}/#organization`,
      name: siteTitle,
      description: siteDescription,
      url: `${site}/`,
    },
    {
      "@type": "WebSite",
      "@id": `${site}/#website`,
      url: `${site}/`,
      name: siteTitle,
      description: siteDescription,
      inLanguage: "zh-HK",
      publisher: { "@id": `${site}/#organization` },
      potentialAction: {
        "@type": "SearchAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: `${site}/?s={search_term_string}`,
          actionPlatform: ["http://schema.org/DesktopWebPlatform", "http://schema.org/MobileWebPlatform"],
        },
        "query-input": {
          "@type": "PropertyValueSpecification",
          valueName: "search_term_string",
          valueRequired: true,
          valueMaxLength: 100,
          valueMinLength: 1,
        },
      },
    },
    {
      "@type": pageType,
      "@id": `${url}#webpage`,
      url,
      name: input.title || siteTitle,
      description: input.description || siteDescription,
      isPartOf: { "@id": `${site}/#website` },
      inLanguage: "zh-HK",
      datePublished: input.datePublished || undefined,
      dateModified: input.dateModified || undefined,
      breadcrumb: input.breadcrumbs?.length ? { "@id": `${url}#breadcrumb` } : undefined,
      potentialAction: {
        "@type": "ReadAction",
        target: [url],
      },
    },
  ];
  if (input.breadcrumbs?.length) {
    graph.push({
      "@type": "BreadcrumbList",
      "@id": `${url}#breadcrumb`,
      itemListElement: input.breadcrumbs.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: item.name,
        item: item.url || undefined,
      })),
    });
  }
  const content = input.content;
  if (content) {
    const image = content.image
      ? {
          "@type": "ImageObject",
          url: content.image.startsWith("http") ? content.image : `${site}${content.image}`,
          caption: content.caption || undefined,
        }
      : undefined;
    graph.push({
      "@type": ["Article", "BlogPosting"],
      "@id": `${url}#article`,
      isPartOf: { "@id": `${url}#webpage` },
      mainEntityOfPage: { "@id": `${url}#webpage` },
      headline: content.title,
      description: input.description || content.excerpt || undefined,
      datePublished: content.publishedLocal || undefined,
      dateModified: content.updatedAt || content.publishedLocal || undefined,
      author: {
        "@type": "Person",
        name: content.authorName || siteTitle,
        url: content.authorSlug ? `${site}/author/${content.authorSlug}/` : undefined,
      },
      publisher: { "@id": `${site}/#organization` },
      image,
      articleSection: (content.categories || []).map((category) => category.name),
      keywords: (content.tags || []).map((tag) => tag.name).join(", ") || undefined,
      commentCount: content.commentCount ?? 0,
      comment: {
        "@type": "CommentAction",
        "@id": `${url}#comment`,
        name: "Comment",
        target: `${url}#respond`,
      },
    });
  }
  return { "@context": "https://schema.org", "@graph": graph };
}
