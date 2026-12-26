import { useState } from "react";

/** A cover image, or the title on a plain card when there's no image. */
export function Cover({ url, title }: { url: string | null; title: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!url || url === failedUrl) {
    return (
      <div className="cover cover-blank" aria-hidden="true">
        {title}
      </div>
    );
  }
  return (
    <img className="cover" src={url} alt="" loading="lazy" onError={() => setFailedUrl(url)} />
  );
}
