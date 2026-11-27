import Image from "next/image";
import {
  ArrowDown, ArrowRight, ArrowUpRight, Award, Bike, Check, Clock3,
  Dumbbell, HeartPulse, Mail, MapPin, MessageCircle, MoveUpRight, Phone,
  ShieldCheck, Sparkles, UserRound, Users, Weight, Zap,
} from "lucide-react";
import { gym, whatsappHref, whatsappMessages } from "@/lib/gym-config";
import { GymNav } from "@/components/gym-nav";
import { GymGallery } from "@/components/gym-gallery";
import { FloatingContact } from "@/components/floating-contact";
import { GymEnquiryForm } from "@/components/gym-enquiry-form";
import { Reveal } from "@/components/gym-reveal";

const nav = [["About", "about"], ["Services", "services"], ["Facilities", "facilities"], ["Programs", "programs"], ["Trainers", "trainers"], ["Plans", "membership"], ["Contact", "contact"]];
const facilityIcons = [HeartPulse, Weight, Dumbbell, Zap, UserRound, MoveUpRight, Dumbbell, ShieldCheck, Check, Sparkles];
const programIcons = [HeartPulse, Weight, Dumbbell, Weight, Bike, UserRound, Sparkles, ArrowRight, Award, Users];
const serviceIcons = [MessageCircle, HeartPulse, Clock3, Users, UserRound, Weight, ShieldCheck, Zap, Bike, Dumbbell];
function Eyebrow({ children }: { children: React.ReactNode }) {
  return <div className="eyebrow"><span />{children}</div>;
}

function CallLink({ children, className = "button button-red" }: { children: React.ReactNode; className?: string }) {
  return <a className={className} href={`tel:${gym.phone}`}><Phone size={16} />{children}</a>;
}

function WhatsAppLink({ message = whatsappMessages.general, children, className = "button button-outline" }: { message?: string; children: React.ReactNode; className?: string }) {
  return <a className={className} href={whatsappHref(message)} target="_blank" rel="noopener noreferrer"><MessageCircle size={17} />{children}</a>;
}

function Brand() {
  return <a href="#home" className="brand" aria-label={`${gym.name} home`}>
    <span className="brand-mark"><Image src={gym.logoUrl} width={42} height={42} alt="" /></span>
    <span>{gym.name}<small>{gym.tagline}</small></span>
  </a>;
}

export default function Home() {
  const localBusinessJsonLd = {
    "@context": "https://schema.org",
    "@type": "ExerciseGym",
    name: gym.name,
    url: gym.siteUrl,
    image: `${gym.siteUrl}/images/gym-hero.jpg`,
    description: gym.description,
    telephone: gym.phoneDisplay,
    email: gym.email,
    address: {
      "@type": "PostalAddress",
      streetAddress: "C-14/19, Near Mother Dairy, Shahbad Dairy, Prahladpur",
      addressLocality: "Rohini",
      addressRegion: "Delhi",
      postalCode: "110042",
      addressCountry: "IN",
    },
    openingHoursSpecification: [
      { "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], opens: "05:00", closes: "10:00" },
      { "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], opens: "10:00", closes: "12:00", description: "Special personal training" },
      { "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], opens: "16:00", closes: "22:00" },
    ],
    sameAs: [gym.social.instagram],
  };
  return <main>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(localBusinessJsonLd).replace(/</g, "\\u003c") }} />
    <GymNav />

    <section className="hero" id="home" style={{ backgroundImage: "linear-gradient(90deg,rgba(7,7,7,.94) 0%,rgba(7,7,7,.76) 44%,rgba(7,7,7,.16) 100%),linear-gradient(0deg,#080808 0%,transparent 28%),url('/images/gym-hero.jpg')" }}>
      <div className="hero-grain" />
      <div className="hero-content">
        <div className="hero-intro"><Eyebrow>FITNESS POINT DUDE · NEW DELHI</Eyebrow></div>
        <h1 className="hero-headline">TRANSFORM<br /><em>YOUR BODY,</em><br />YOUR LIFE<span className="period">.</span></h1>
        <p className="hero-subtitle">{gym.tagline}</p>
        <div className="hero-actions hero-entrance">
          <WhatsAppLink message={whatsappMessages.freeTrial}>Ask about the 2-day free trial <ArrowUpRight size={15} /></WhatsAppLink>
          <a href="#membership" className="button button-ghost">View plans <ArrowDown size={15} /></a>
          <a href="#trainers" className="button button-ghost">Meet our trainers <ArrowDown size={15} /></a>
        </div>
        <p className="hero-image-note">Real photos from Fitness Point Dude.</p>
        <p className="confirmation-note">Ask the team to arrange your 2-day free trial.</p>
      </div>
      <div className="hero-index"><span>01</span><i /><span>FITNESS POINT DUDE</span></div>
      <a className="hero-scroll" href="#about">SCROLL TO EXPLORE <ArrowDown size={14} /></a>
    </section>

    <div className="ticker" aria-hidden="true"><div>{[0, 1, 2, 3].map((i) => <span key={i}>DISCIPLINE <b>✳</b> STRENGTH <b>✳</b> PROGRESS <b>✳</b> EVERY DAY <b>✳</b></span>)}</div></div>

    <section className="section about-section" id="about"><div className="container about-grid">
      <Reveal className="about-visual"><Image width={1800} height={1321} sizes="(max-width: 760px) 100vw, 50vw" src="/images/gym-about-deadlift.jpg" alt="Deadlift platform and barbell inside Fitness Point Dude" loading="lazy" /><div className="image-stamp"><span>INSIDE THE GYM</span><b>FITNESS / 01</b></div><div className="about-mini"><Dumbbell /><span>TRAIN WITH<br /><b>YOUR GOALS IN MIND</b></span></div></Reveal>
      <Reveal className="about-copy" delay={.1}><Eyebrow>ABOUT FITNESS POINT DUDE</Eyebrow><h2>A PLACE TO<br /><em>MOVE FORWARD.</em></h2><p className="lead">{gym.description}</p><div className="about-points"><div><b>01</b><span><strong>Work toward your goal</strong><small>Weight gain, weight loss, strength, muscle building, or general fitness.</small></span></div><div><b>02</b><span><strong>Find your next step</strong><small>Ask the team about guidance and training options.</small></span></div></div><a href="#facilities" className="text-link">Explore facilities <ArrowRight size={16} /></a></Reveal>
    </div></section>

    <section className="why-band" id="why-choose-us"><div className="container why-grid"><Reveal className="why-heading"><Eyebrow>WHY CHOOSE US</Eyebrow><h2>YOUR GOAL.<br /><em>YOUR JOURNEY.</em></h2><p>A motivating environment with training options for weight gain, weight loss, strength, and general fitness.</p><a href="#contact" className="button button-red">Talk with the team <ArrowRight size={16} /></a></Reveal><div className="reasons-grid">
      {[[Dumbbell, "Fitness goals", "Work toward weight gain, weight loss, muscle building, strength, or general fitness."], [Users, "Motivating environment", "A modern fitness destination to keep your routine moving."], [Award, "Training guidance", "Ask the team about fitness guidance for your goals."], [HeartPulse, "Start where you are", "Discuss a fitness approach that suits your experience and aims."]].map(([Icon, title, description], i) => { const ItemIcon = Icon as typeof Dumbbell; return <Reveal key={String(title)} delay={i * .07}><article className="reason"><span><ItemIcon size={20} /></span><div><h3>{String(title)}</h3><p>{String(description)}</p></div></article></Reveal>; })}
    </div></div></section>

    <section className="section facilities-section" id="services"><div className="container"><Reveal className="section-top"><div><Eyebrow>WHAT WE OFFER</Eyebrow><h2>GYM<br /><em>SERVICES.</em></h2></div><p>Ask the gym about current availability, schedules, and terms.</p></Reveal><div className="facility-grid facility-grid-clean">{gym.services.map((service, i) => { const Icon = serviceIcons[i]; return <Reveal key={service.name} delay={(i % 5) * .035}><article className="facility-card facility-card-clean"><span className="facility-symbol"><Icon size={22} /></span><span className="card-number">{String(i + 1).padStart(2, "0")}</span><h3>{service.name}</h3><p>{service.description}</p><a className="text-link" href={whatsappHref(whatsappMessages.general)} target="_blank" rel="noopener noreferrer">Ask the team <ArrowUpRight size={14} /></a></article></Reveal>; })}</div></div></section>

    <section className="section facilities-section" id="facilities"><div className="container"><Reveal className="section-top"><div><Eyebrow>GYM FACILITIES</Eyebrow><h2>SPACE TO<br /><em>BUILD YOURSELF.</em></h2></div><p>Explore the facilities available for your training sessions.</p></Reveal><p className="owner-confirmation"><ShieldCheck size={16} /> {gym.facilitiesStatus}</p><div className="facility-grid facility-grid-clean">{gym.facilities.map((facility, i) => { const Icon = facilityIcons[i]; return <Reveal key={facility.name} delay={(i % 5) * .04}><article className="facility-card facility-card-clean"><span className="facility-symbol"><Icon size={23} /></span><span className="card-number">{String(i + 1).padStart(2, "0")}</span><h3>{facility.name}</h3><p>{facility.description}</p><span className="confirmed-tag">Confirmed</span></article></Reveal>; })}</div></div></section>

    <section className="section programs-section" id="programs"><div className="container"><Reveal className="section-top"><div><Eyebrow>FITNESS PROGRAMS</Eyebrow><h2>TRAIN WITH<br /><em>YOUR PROGRAM.</em></h2></div><p>Training options can support different goals, including weight loss and weight gain. Ask the team about current options.</p></Reveal><div className="program-grid program-grid-clean">{gym.programs.map((program, i) => { const Icon = programIcons[i]; return <Reveal key={program.name} delay={(i % 5) * .04}><article className="program-card program-card-clean"><span className="program-icon"><Icon size={21} /></span><span className="program-number">{String(i + 1).padStart(2, "0")}</span><h3>{program.name}</h3><p>{program.description}</p><a href={whatsappHref(whatsappMessages.program(program.name))} target="_blank" rel="noopener noreferrer" className="text-link">Ask about this program <ArrowUpRight size={15} /></a></article></Reveal>; })}</div></div></section>

    <section className="membership-section" id="membership"><div className="container membership-wrap"><Reveal className="membership-heading"><Eyebrow>MEMBERSHIP PLANS</Eyebrow><h2>MAKE TIME<br />FOR <em>YOURSELF.</em></h2><p>Choose the membership duration that fits your goals. Contact the gym to confirm availability before joining.</p><p className="owner-confirmation"><ShieldCheck size={16} /> {gym.pricingStatus}</p><WhatsAppLink message={whatsappMessages.membership}>Membership enquiry</WhatsAppLink></Reveal><div className="plan-grid">{gym.membershipPlans.map((plan, i) => <Reveal key={plan.id} delay={i * .06}><article className={`plan-card ${i === 1 ? "plan-featured" : ""}`}><span className="plan-index">0{i + 1} / PLAN</span><h3>{plan.name}</h3><div className="plan-price"><small>₹</small>{plan.price.toLocaleString("en-IN")}</div><span className="plan-duration">{plan.duration}</span>{plan.bonusMonths > 0 && <strong className="plan-bonus">{plan.bonusMonths} BONUS MONTHS FREE</strong>}<p>{plan.description}</p><a className="button button-red plan-link" href={whatsappHref(whatsappMessages.plan(plan.name))} target="_blank" rel="noopener noreferrer">Join Now <ArrowUpRight size={15} /></a></article></Reveal>)}</div></div></section>

    <section className="section trainers-section" id="trainers"><div className="container"><Reveal className="section-top"><div><Eyebrow>MEET THE TRAINER</Eyebrow><h2>GOOD GUIDANCE.<br /><em>REAL COMMITMENT.</em></h2></div><p>Meet Sonu Bhatia, Fitness Point Dude’s current trainer.</p></Reveal><div className="trainer-grid trainer-grid-premium">{gym.trainers.map((coach, i) => <Reveal key={coach.name} delay={i * .1}><article className="trainer-card trainer-card-premium"><div className="trainer-image"><Image width={1100} height={1100} sizes="(max-width: 760px) 100vw, 460px" src={coach.photo} alt={`${coach.name}, current trainer at Fitness Point Dude`} loading="lazy" /></div><div className="trainer-details"><div><h3>{coach.name}</h3><p className="trainer-experience">{coach.experience}</p></div></div><div className="trainer-meta"><section className="trainer-achievements" aria-label={`${coach.name} achievements`}><h4>Achievements</h4><ul>{coach.achievements.map((achievement) => <li key={achievement}>{achievement}</li>)}</ul></section><ul className="trainer-expertise" aria-label={`${coach.name} training expertise`}>{coach.expertise.map((skill) => <li key={skill}>{skill}</li>)}</ul></div></article></Reveal>)}</div></div></section>

    <GymGallery />

    <section className="testimonial-section" id="testimonials"><div className="container testimonial-inner testimonial-copy-only"><Reveal><Eyebrow>MEMBER STORIES</Eyebrow><h2>YOUR PROGRESS<br />IS <em>PERSONAL.</em></h2><p>Member reviews will be added when genuine stories are available. Have questions? Talk directly with the team about your goals.</p><WhatsAppLink message={whatsappMessages.general}>Talk with the team <ArrowRight size={16} /></WhatsAppLink></Reveal></div></section>

    <section className="section faq-section" id="faq"><div className="container faq-grid"><Reveal><Eyebrow>FREQUENTLY ASKED QUESTIONS</Eyebrow><h2>GOOD TO<br /><em>KNOW.</em></h2><p>Need a specific answer? Send the gym a message.</p><WhatsAppLink message={whatsappMessages.general}>Ask a question</WhatsAppLink></Reveal><div className="faq-list">{[
      ["How do I ask about membership?", "Use the membership enquiry link or complete the form below. It opens WhatsApp with a message ready for you to send."],
      ["Can I book a free trial?", `The gym offers a ${gym.freeTrialStatus.toLowerCase()}. Contact the team to arrange your visit.`],
      ["Are the membership prices confirmed?", "These are the current prices provided by the gym. Contact the team to confirm availability before joining."],
      ["What are the opening hours?", "Morning training runs from 5 AM to 10 AM, special personal training from 10 AM to 12 PM, and evening training from 4 PM to 10 PM, Monday through Saturday. Sunday is closed for the weekly off."],
      ["Are all listed facilities available?", "The owner has confirmed the ten facilities listed above. Contact the gym to ask about current availability."],
    ].map(([question, answer]) => <details key={question}><summary>{question}<span>+</span></summary><p>{answer}</p></details>)}</div></div></section>

    <section className="hours-section" id="hours"><div className="container hours-inner"><Reveal><Eyebrow>OPENING HOURS</Eyebrow><h2>FIND YOUR<br /><em>TIME TO TRAIN.</em></h2><p className="owner-confirmation"><ShieldCheck size={16} /> {gym.openingHoursStatus}</p></Reveal><Reveal className="hours-card"><div className="hours-list">{gym.openingHours.map((hours) => <div key={hours.days}><span>{hours.days}</span><b>{hours.time}</b></div>)}</div><div className="hours-foot"><span>Weekly off</span><b>{gym.weeklyOff}</b></div></Reveal></div></section>

    <section className="location-section" id="location"><div className="container location-grid"><Reveal className="location-copy"><Eyebrow>GYM LOCATION</Eyebrow><h2>YOUR NEXT<br /><em>TRAINING SPOT.</em></h2><p>Find Fitness Point Dude in Rohini, Delhi.</p><a className="address-link" href={gym.directionsUrl} target="_blank" rel="noopener noreferrer"><MapPin size={18} />{gym.addressLines.map((line) => <span key={line}>{line}</span>)}<ArrowUpRight size={16} /></a><a className="button button-red directions-button" href={gym.directionsUrl} target="_blank" rel="noopener noreferrer">Get Directions <ArrowUpRight size={16} /></a></Reveal><Reveal className="map-frame"><iframe src={gym.mapEmbedUrl} title="Google Maps location for Fitness Point Dude, C-14/19, Shahbad Dairy, Rohini, Delhi" loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen /><a href={gym.directionsUrl} target="_blank" rel="noopener noreferrer" className="map-label"><MapPin size={16} /><span><b>FITNESS POINT DUDE</b><small>Open directions in Google Maps</small></span><ArrowUpRight size={17} /></a></Reveal></div></section>

    <section className="contact-section" id="contact"><div className="contact-glow" /><div className="container contact-inner"><Reveal className="contact-intro"><Eyebrow>CONTACT THE GYM</Eyebrow><h2>READY TO<br /><em>GET STARTED?</em></h2><p>Call, email, or message Fitness Point Dude. The team can help you explore your options.</p><div className="contact-actions"><CallLink>Call now</CallLink><WhatsAppLink>WhatsApp enquiry</WhatsAppLink></div><div className="contact-alt"><span>Alternate number</span><a href={`tel:${gym.alternatePhone}`}><Phone size={15} />{gym.alternatePhoneDisplay}</a></div></Reveal><Reveal className="contact-card"><a className="contact-row" href={`tel:${gym.phone}`}><span><Phone /></span><div><small>CALL THE GYM</small><b>{gym.phoneDisplay}</b></div><ArrowUpRight /></a><a className="contact-row" href={whatsappHref(whatsappMessages.general)} target="_blank" rel="noopener noreferrer"><span><MessageCircle /></span><div><small>WHATSAPP</small><b>{gym.phoneDisplay}</b></div><ArrowUpRight /></a><a className="contact-row" href={`mailto:${gym.email}`}><span><Mail /></span><div><small>EMAIL</small><b>{gym.email}</b></div><ArrowUpRight /></a><a className="contact-row" href={gym.directionsUrl} target="_blank" rel="noopener noreferrer"><span><MapPin /></span><div><small>VISIT US</small><b>{gym.addressLines.join(", ")}</b></div><ArrowUpRight /></a><a className="instagram-link" href={gym.social.instagram} target="_blank" rel="noopener noreferrer" aria-label="Visit Fitness Point Dude on Instagram"><span className="instagram-glyph" aria-hidden="true">◎</span> Follow on Instagram <ArrowUpRight size={14} /></a></Reveal></div></section>

    <section className="enquiry-section" id="enquiry"><div className="container enquiry-grid"><Reveal><Eyebrow>MEMBERSHIP & FREE TRIAL ENQUIRY</Eyebrow><h2>LET’S START<br /><em>A CONVERSATION.</em></h2><p>Share a few details. We’ll prepare a WhatsApp message for you to review and send.</p><p className="confirmation-note">Ask the team to arrange your 2-day free trial.</p></Reveal><Reveal className="form-panel"><GymEnquiryForm /></Reveal></div></section>

    <footer className="footer"><div className="container footer-top"><Brand /><p>{gym.tagline}</p><nav className="footer-links" aria-label="Footer navigation">{nav.map(([label, id]) => <a key={id} href={`#${id}`}>{label}</a>)}<a href="#gallery">Gallery</a><a href="#faq">FAQ</a><a href="#hours">Hours</a><a href="/leaderboard">Leaderboard</a><a href="/challenges">Challenges</a><a href="/member/login">Member Login</a><a href="/admin/login">Admin Login</a></nav><div className="footer-actions"><CallLink className="footer-call">Call {gym.phoneDisplay}</CallLink><a href={`tel:${gym.alternatePhone}`} className="footer-detail-link">Alternate: {gym.alternatePhoneDisplay}</a><a href={`mailto:${gym.email}`} className="footer-detail-link">{gym.email}</a><a href={gym.social.instagram} target="_blank" rel="noopener noreferrer" className="footer-detail-link">Instagram <ArrowUpRight size={13} /></a></div><div className="footer-details"><a href={gym.directionsUrl} target="_blank" rel="noopener noreferrer"><MapPin size={14} />{gym.addressLines.join(", ")}</a><a href="#hours"><Clock3 size={14} />See the weekly training schedule above</a></div></div><div className="container footer-bottom"><span>© 2026 {gym.name}. All rights reserved.</span><a className="back-to-top" href="#home">Back to top <ArrowUpRight size={14} /></a><span>TRAIN WITH PURPOSE <b>✳</b></span></div></footer>

    <FloatingContact />
  </main>;
}
