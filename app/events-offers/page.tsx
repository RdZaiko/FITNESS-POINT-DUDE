import type { Metadata } from "next";
import { GymNav } from "@/components/gym-nav";
import { EventsOffersList } from "./events-offers-list";

export const metadata: Metadata = {
  title: "Events & Offers | Fitness Point Dude",
  description: "See current gym events and offers from Fitness Point Dude.",
};

export default function EventsOffersPage() {
  return (
    <main className="gym-subpage">
      <GymNav home />
      <section className="section">
        <div className="container">
          <div className="section-top">
            <div>
              <div className="eyebrow"><span />WHAT’S HAPPENING</div>
              <h1>Make room for<br /><em>something stronger.</em></h1>
            </div>
            <p>Explore current events and offers from Fitness Point Dude. Details are shown here while each event or offer is active.</p>
          </div>
          <EventsOffersList />
        </div>
      </section>
    </main>
  );
}