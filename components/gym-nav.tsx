"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, Menu, MessageCircle, Phone, X } from "lucide-react";
import { gym, whatsappHref, whatsappMessages } from "@/lib/gym-config";

const nav = [["About", "about"], ["Services", "services"], ["Facilities", "facilities"], ["Programs", "programs"], ["Trainers", "trainers"], ["Plans", "membership"], ["Gallery", "gallery"], ["Contact", "contact"]];

function Brand({ home = false }: { home?: boolean }) {
  const words = gym.name.split(" ");
  return <a href={home ? "/#home" : "#home"} className="brand" aria-label={`${gym.name} home`}><span className="brand-mark"><Image src={gym.logoUrl} width={42} height={42} alt="" /></span><span>{words.slice(0, -1).join(" ")} <b>{words.at(-1)}</b><small>{gym.tagline}</small></span></a>;
}

export function GymNav({ home = false }: { home?: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const sectionHref = (id: string) => `${home ? "/" : ""}#${id}`;
  return <header className="site-header">
    <Brand home={home} />
    <nav className="desktop-nav" aria-label="Main navigation">{nav.map(([label, id]) => <a key={id} href={sectionHref(id)}>{label}</a>)}<Link href="/leaderboard">Leaderboard</Link><Link href="/feedback">Feedback</Link><Link href="/events-offers">Events &amp; Offers</Link><Link href="/challenges">Challenges</Link><Link href="/member/login">Member Login</Link><Link href="/admin/login">Admin Login</Link></nav>
    <div className="header-actions">
      <a className="header-whatsapp" href={whatsappHref(whatsappMessages.general)} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp Fitness Point Dude"><MessageCircle size={16} /> WhatsApp</a>
      <a className="header-call" href={`tel:${gym.phone}`}><Phone size={15} /> Call now <ArrowUpRight size={14} /></a>
    </div>
    <button className="menu-toggle" aria-label={menuOpen ? "Close navigation" : "Open navigation"} aria-expanded={menuOpen} aria-controls="mobile-navigation" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X /> : <Menu />}</button>
    <AnimatePresence>{menuOpen && <motion.nav id="mobile-navigation" className="mobile-nav" initial={reduceMotion ? false : { opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }} transition={{ duration: reduceMotion ? 0 : 0.16 }} aria-label="Mobile navigation">{nav.map(([label, id]) => <a key={id} href={sectionHref(id)} onClick={() => setMenuOpen(false)}>{label}<ArrowUpRight size={15} /></a>)}<Link href="/leaderboard" onClick={() => setMenuOpen(false)}>Leaderboard<ArrowUpRight size={15} /></Link><Link href="/feedback" onClick={() => setMenuOpen(false)}>Feedback<ArrowUpRight size={15} /></Link><Link href="/events-offers" onClick={() => setMenuOpen(false)}>Events &amp; Offers<ArrowUpRight size={15} /></Link><Link href="/challenges" onClick={() => setMenuOpen(false)}>Challenges<ArrowUpRight size={15} /></Link><Link href="/member/login" onClick={() => setMenuOpen(false)}>Member Login<ArrowUpRight size={15} /></Link><Link href="/admin/login" onClick={() => setMenuOpen(false)}>Admin Login<ArrowUpRight size={15} /></Link><div className="mobile-contact-actions"><a className="button button-red" href={`tel:${gym.phone}`}><Phone size={16} />Call now</a><a className="button button-outline" href={whatsappHref(whatsappMessages.general)} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} />WhatsApp</a></div></motion.nav>}</AnimatePresence>
  </header>;
}
