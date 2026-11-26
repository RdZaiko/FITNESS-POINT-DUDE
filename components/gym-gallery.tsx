"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { ArrowUpRight, X } from "lucide-react";
import { Reveal } from "@/components/gym-reveal";

type GalleryPhoto = { src: string; alt: string; label: string };

const upperGallery: GalleryPhoto[] = [
  { src: "/images/gym-gallery-01.jpg", alt: "Branded dumbbells arranged on the free weights rack", label: "Free weights" },
  { src: "/images/gym-gallery-02.jpg", alt: "Wide view of strength training equipment and workout space", label: "Strength area" },
  { src: "/images/gym-gallery-03.jpg", alt: "Barbell and workout equipment inside the gym", label: "Lifting area" },
  { src: "/images/gym-gallery-04.jpg", alt: "Rows of gym equipment and mirrors", label: "Gym floor" },
  { src: "/images/gym-gallery-05.jpg", alt: "Strength machine and equipment at Fitness Point Dude", label: "Strength machines" },
];

const lowerGallery: GalleryPhoto[] = [
  { src: "/images/gym-gallery-06.jpg", alt: "Cable training equipment inside the gym", label: "Cable station" },
  { src: "/images/gym-gallery-08.png", alt: "Fitness Point Dude gym entrance and exterior sign", label: "Gym entrance" },
  { src: "/images/gym-gallery-09.png", alt: "Training equipment and free weights inside the gym", label: "Training floor" },
  { src: "/images/gym-gallery-10.png", alt: "Gym front desk with trainer Sonu Bhatia", label: "Front desk" },
  { src: "/images/gym-gallery-11.png", alt: "Strength equipment and workout space inside Fitness Point Dude", label: "Strength area" },
];

const gallery = [...upperGallery, ...lowerGallery];

export function GymGallery() {
  const [lightbox, setLightbox] = useState<number | null>(null);

  useEffect(() => {
    if (lightbox === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightbox(null);
      if (event.key === "ArrowRight") setLightbox((index) => index === null ? null : (index + 1) % gallery.length);
      if (event.key === "ArrowLeft") setLightbox((index) => index === null ? null : (index - 1 + gallery.length) % gallery.length);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightbox]);

  const renderGalleryItem = (image: GalleryPhoto, index: number, placementClass: string) => (
    <button key={image.src} className={`gallery-item ${placementClass}`} onClick={() => setLightbox(index)} aria-label={`View photo: ${image.label}`}>
      <Image width={1600} height={1100} sizes="(max-width: 520px) 50vw, 40vw" src={image.src} alt={image.alt} loading="lazy" />
      <span>{String(index + 1).padStart(2, "0")} · {image.label} <ArrowUpRight size={16} /></span>
    </button>
  );

  return <>
    <section className="section gallery-section" id="gallery">
      <div className="container">
        <Reveal className="section-top">
          <div><div className="eyebrow"><span />REAL GYM PHOTOS</div><h2>ENERGY FOR<br /><em>EVERY REP.</em></h2></div>
          <p>Take a look inside Fitness Point Dude, from the free weights to the strength training floor.</p>
        </Reveal>
        <div className="gallery-grid gallery-grid-upper" role="group" aria-label="Gym photo gallery">
          {upperGallery.map((image, index) => renderGalleryItem(image, index, `gallery-${index + 1}`))}
        </div>
        <div className="gallery-grid gallery-grid-lower" role="group" aria-label="More real gym photos">
          {lowerGallery.map((image, index) => renderGalleryItem(image, upperGallery.length + index, `gallery-lower-${index + 1}`))}
        </div>
      </div>
    </section>
    {lightbox !== null && <div className="lightbox" role="dialog" aria-modal="true" aria-label={`Gym photo: ${gallery[lightbox].label}`} onClick={() => setLightbox(null)}>
      <button aria-label="Close image" onClick={() => setLightbox(null)}><X /></button>
      <Image width={1800} height={1350} sizes="90vw" src={gallery[lightbox].src} alt={gallery[lightbox].alt} onClick={(event) => event.stopPropagation()} />
      <span>{String(lightbox + 1).padStart(2, "0")} / {String(gallery.length).padStart(2, "0")} · {gallery[lightbox].label}</span>
    </div>}
  </>;
}
