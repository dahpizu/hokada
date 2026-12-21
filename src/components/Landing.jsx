import { Bike, Clock3, ShieldCheck, ShoppingBasket } from "lucide-react";

// Front page at the site's root address: two big buttons to get the
// customer app or the rider app. Each button opens that app with the
// install guide on top (see GetAppSheet).
const base = import.meta.env.BASE_URL.replace(/\/+$/, "");

export default function Landing() {
  return (
    <main className="landing">
      <section className="landing-hero">
        <img className="landing-logo" src={`${base}/hokada-icon.svg`} alt="" width="88" height="88" />
        <h1>HOKADA</h1>
        <p className="landing-tagline">Fast. Safe. Delivered.</p>
        <p className="landing-lead">Parcels and supermarket shopping delivered across Lagos.</p>

        <div className="landing-buttons">
          <a className="landing-button landing-button-customer" href={`${base}/app/?get=1`}>
            <img src={`${base}/hokada-icon-192.png`} alt="" width="44" height="44" />
            <span>
              <strong>Download HOKADA</strong>
              <small>Send parcels and get shopping</small>
            </span>
          </a>
          <a className="landing-button landing-button-rider" href={`${base}/rider/?get=1`}>
            <img src={`${base}/hokada-rider-icon-192.png`} alt="" width="44" height="44" />
            <span>
              <strong>Download HOKADA Rider</strong>
              <small>Deliver, earn and withdraw any time</small>
            </span>
          </a>
        </div>
        <p className="landing-note">Free. Works on Android and iPhone. No app store needed.</p>
      </section>

      <section className="landing-points" aria-label="Why HOKADA">
        <div>
          <Clock3 size={22} aria-hidden="true" />
          <strong>Quick pickup</strong>
          <span>A nearby rider picks up your parcel fast.</span>
        </div>
        <div>
          <ShoppingBasket size={22} aria-hidden="true" />
          <strong>We shop for you</strong>
          <span>Send a list; we buy and bring it to your door.</span>
        </div>
        <div>
          <ShieldCheck size={22} aria-hidden="true" />
          <strong>Safe handover</strong>
          <span>Live tracking and a delivery code for every order.</span>
        </div>
        <div>
          <Bike size={22} aria-hidden="true" />
          <strong>Ride with us</strong>
          <span>Riders sign up in minutes and withdraw earnings any time.</span>
        </div>
      </section>

      <nav className="landing-links">
        <a href={`${base}/terms.html`}>Terms</a>
        <a href={`${base}/privacy.html`}>Privacy</a>
      </nav>
    </main>
  );
}
