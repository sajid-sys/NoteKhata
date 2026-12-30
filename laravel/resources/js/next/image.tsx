import type { ComponentProps } from "react";

/** Resized WebP copies in public/img, by original path. */
const VARIANTS: Record<string, { name: string; widths: number[] }> = {
  "/campus_hero.png": { name: "campus_hero", widths: [640, 1024] },
  "/campus_lab.png": { name: "campus_lab", widths: [640, 1024] },
  "/campus_life.png": { name: "campus_life", widths: [640, 1024] },
  "/Fec LOGO (1).png": { name: "fec_logo", widths: [96] },
};

type ImageProps = ComponentProps<"img"> & { src: string; alt: string; fill?: boolean; priority?: boolean };

/** Stand-in for `next/image`: same layout behaviour, pre-sized files. */
export default function Image({ src, fill, priority, loading, style, sizes, ...props }: ImageProps) {
  const variant = VARIANTS[src];
  const url = (width: number) => `/img/${variant.name}-${width}.webp`;

  return (
    <img
      decoding="async"
      {...props}
      loading={loading ?? (priority ? "eager" : "lazy")}
      fetchPriority={priority ? "high" : undefined}
      sizes={sizes}
      srcSet={variant && variant.widths.length > 1 ? variant.widths.map((w) => `${url(w)} ${w}w`).join(", ") : undefined}
      src={variant ? url(variant.widths.at(-1)!) : src}
      // Transparent text hides the alt text while the picture loads.
      style={{
        color: "transparent",
        ...(fill && { position: "absolute", inset: 0, width: "100%", height: "100%" }),
        ...style,
      }}
    />
  );
}
