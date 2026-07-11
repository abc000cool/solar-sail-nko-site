import "@fontsource/newsreader/400.css";
import "@fontsource/newsreader/400-italic.css";
import "@fontsource/newsreader/500.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./styles.css";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { createScene } from "./scene.js";

gsap.registerPlugin(ScrollTrigger);

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const canvas = document.getElementById("gl");
const world = createScene(canvas);
const { state } = world;
window.__world = world; // console/QA access

/* --------------------------------------------------------- render + scroll */
if (!reduced) {
  const lenis = new Lenis({ lerp: 0.09, smoothWheel: true });
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((time) => {
    lenis.raf(time * 1000);
    world.update();
  });
  gsap.ticker.lagSmoothing(0);
} else {
  // calm static tableau, ordinary scrolling
  Object.assign(state, {
    eclipticK: 0.7, nkoK: 1, nkoLift: 1, sailK: 1, solarK: 1,
  });
  Object.assign(state.cam, { px: 24, py: 12, pz: 30, tx: 0, ty: 3, tz: 0 });
  gsap.ticker.add(() => world.update());
}

/* ----------------------------------------------------------- choreography */
const S = (name) => `[data-scene="${name}"]`;

function pose(section, props, camProps, range = ["top 78%", "top 18%"]) {
  const tl = gsap.timeline({
    scrollTrigger: {
      trigger: S(section),
      start: range[0],
      end: range[1],
      scrub: 0.7,
    },
    defaults: { ease: "none" },
  });
  if (props) tl.to(state, props, 0);
  if (camProps) tl.to(state.cam, camProps, 0);
  return tl;
}

if (!reduced) {
  // I — hero: sun right of frame, slow drift
  gsap.to(state.cam, {
    px: -3.5, py: 4.5, pz: 27.5,
    scrollTrigger: { trigger: S("hero"), start: "top top", end: "bottom top", scrub: 0.7 },
    ease: "none",
  });

  // II — pull up above the ecliptic; grid appears
  pose("ecliptic",
    { eclipticK: 1, sunScale: 1 },
    { px: -30, py: 21, pz: 36, tx: 0, ty: 0, tz: 0 });

  // III — the ring rises out of the plane
  pose("displaced",
    { nkoK: 1, sailK: 0.9 },
    { px: 27, py: 10, pz: 29, tx: 0, ty: 3.2, tz: 0 });
  gsap.to(state, {
    nkoLift: 1,
    ease: "none",
    scrollTrigger: { trigger: S("displaced"), start: "top 65%", end: "center 35%", scrub: 0.7 },
  });

  // IV — fly to the sail
  pose("sail",
    { sailFocus: 1, sailK: 1, photonK: 1, chaseDist: 1, eclipticK: 0.06, nkoK: 0.05 },
    null);

  // V — the thrust cone; pull back for the geometry
  pose("cone",
    { coneK: 1, chaseDist: 1.7, photonK: 0.3 },
    null);

  // VI — leave the tableau for the data
  {
    const p = world.paretoPosition;
    pose("pareto",
      { paretoK: 1, solarK: 0.1, sailFocus: 0, coneK: 0, photonK: 0 },
      { px: p.x, py: p.y + 1.5, pz: p.z + 30, tx: p.x, ty: p.y, tz: p.z },
      ["top 95%", "top 15%"]);
  }

  // VII — coda: home again, wide and quiet
  pose("coda",
    { paretoK: 0, solarK: 1, eclipticK: 0.18, nkoK: 0.55, sailK: 0 },
    { px: 2, py: 11, pz: 88, tx: 0, ty: -5.5, tz: 0 },
    ["top 90%", "top 25%"]);

  // text blocks: quiet rise on entry
  document.querySelectorAll(".panel .block").forEach((el) => {
    gsap.fromTo(el, { autoAlpha: 0, y: 46 }, {
      autoAlpha: 1, y: 0, duration: 1.05, ease: "power3.out",
      scrollTrigger: { trigger: el, start: "top 82%", toggleActions: "play none none reverse" },
    });
  });

  // hero title letters-in on load
  const title = document.querySelector(".hero-title");
  if (title) {
    gsap.from([title, ".hero-title + p", ".hero-meta", ".kicker"], {
      autoAlpha: 0, y: 28, duration: 1.3, stagger: 0.12, ease: "power3.out", delay: 0.25,
    });
  }

  // fade the scroll cue once moving
  gsap.to(".scroll-cue", {
    autoAlpha: 0,
    scrollTrigger: { trigger: S("hero"), start: "5% top", end: "18% top", scrub: true },
  });
}
