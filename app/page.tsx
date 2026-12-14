import HiitTimer from "@/components/HiitTimer";
import { SITE } from "@/lib/site";

// Structured data, so search engines know this page is a free web app and not an article about HIIT.
const jsonLd = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: SITE.name,
  url: SITE.url,
  description: SITE.description,
  applicationCategory: "HealthApplication",
  operatingSystem: "Any",
  browserRequirements: "Requires JavaScript",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  inLanguage: "en",
  image: `${SITE.url}/opengraph-image`,
  sameAs: [SITE.source],
};

export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <HiitTimer />
    </>
  );
}
