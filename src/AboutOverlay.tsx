import aboutImage from './assets/systeme-d.jpeg';

/** The box shown in about mode, centred over the work: the Système D picture and who brings it to you. */
export function AboutOverlay() {
  return (
    <div className="about-overlay" role="dialog" aria-label="About Système D">
      <img src={aboutImage} alt="Système D" />
      <p>Système D is brought to you by Système D</p>
    </div>
  );
}
