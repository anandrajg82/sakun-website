/* Sakun — section animations below the journey */
(() => {
  const { lenis, reduce } = window.sakun || {};
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  /* ---------- anchor links (smooth via Lenis) ---------- */
  $$('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
    const id = a.getAttribute('href');
    const target = id === '#top' || id === '#story' ? 0 : $(id);
    if (target === null) return;
    e.preventDefault();
    if (lenis) lenis.scrollTo(target, { duration: 1.6, offset: target === 0 ? 0 : -72 });
    else if (target === 0) scrollTo(0, 0);
    else target.scrollIntoView();
  }));

  /* ---------- pillars on phones: swipe carousel + tabs ---------- */
  const stackEl = $('.stack'), pTabs = $$('.pillar-tabs button'), pCards = $$('.pillar');
  pTabs.forEach((b, i) => b.addEventListener('click', () => {
    const c = pCards[i];
    stackEl.scrollTo({ left: c.offsetLeft - (stackEl.clientWidth - c.clientWidth) / 2, behavior: 'smooth' });
  }));
  const pickTab = () => {
    const mid = stackEl.scrollLeft + stackEl.clientWidth / 2;
    let best = 0, bd = 1e9;
    pCards.forEach((c, i) => { const d = Math.abs(c.offsetLeft + c.clientWidth / 2 - mid); if (d < bd) { bd = d; best = i; } });
    pTabs.forEach((b, j) => b.setAttribute('aria-selected', String(j === best)));
    stackEl.classList.toggle('swiped', stackEl.scrollLeft > 20);
  };
  stackEl.addEventListener('scroll', pickTab, { passive: true });

  if (reduce) return;

  /* ---------- nav: progress bar, active link, hide on scroll down ---------- */
  gsap.to('.progress span', { scaleX: 1, ease: 'none', scrollTrigger: { start: 0, end: 'max', scrub: 0.3 } });
  const links = $$('.links a');
  links.forEach(a => {
    const sec = $(a.getAttribute('href'));
    if (!sec) return;
    ScrollTrigger.create({
      trigger: sec, start: 'top 50%', end: 'bottom 50%',
      onToggle: s => s.isActive && links.forEach(l => l.classList.toggle('active', l === a))
    });
  });
  // phones: floating "Talk to us" appears after the ride, hides again at the footer CTA
  ScrollTrigger.create({ trigger: '#pillars', start: 'top 60%', endTrigger: '.foot', end: 'top 85%', toggleClass: { targets: '.fab', className: 'show' } });
  const nav = $('#nav');
  ScrollTrigger.create({
    start: 'top -120', end: 'max',
    onUpdate: s => gsap.to(nav, { yPercent: s.direction === 1 && s.getVelocity() > 300 ? -160 : 0, duration: 0.4, ease: 'power2.out', overwrite: true })
  });

  document.fonts.ready.then(() => {
    /* ---------- Why: words light up, highlights paint in ---------- */
    const split = SplitText.create('.why-text', { type: 'words' });
    gsap.fromTo(split.words, { opacity: 0.12 }, {
      opacity: 1, stagger: 0.1, ease: 'none',
      scrollTrigger: { trigger: '.why-text', start: 'top 78%', end: 'bottom 50%', scrub: true }
    });
    $$('.hi').forEach((h, i) => gsap.to(h, {
      backgroundSize: '100% 100%', ease: 'none',
      scrollTrigger: { trigger: '.why-text', start: `top ${62 - i * 8}%`, end: `top ${46 - i * 8}%`, scrub: true }
    }));

    /* ---------- footer headline ---------- */
    const fs = SplitText.create('.foot-cta h2', { type: 'words', mask: 'words' });
    gsap.from(fs.words, { yPercent: 110, stagger: 0.05, duration: 0.9, ease: 'power4.out', scrollTrigger: { trigger: '.foot-cta', start: 'top 80%' } });
    ScrollTrigger.refresh();
  });
  gsap.to('.fl1', { y: -140, x: 40, ease: 'none', scrollTrigger: { trigger: '.why', scrub: true } });
  gsap.to('.fl2', { y: -60, x: -50, ease: 'none', scrollTrigger: { trigger: '.why', scrub: true } });
  gsap.to('.fl3', { y: -110, rotation: 14, ease: 'none', scrollTrigger: { trigger: '.why', scrub: true } });

  /* ---------- marquee reacts to scroll direction + speed ---------- */
  const mq = $$('.mq-track').map((t, i) => gsap.fromTo(t, { xPercent: i ? -50 : 0 }, { xPercent: i ? 0 : -50, duration: 26, ease: 'none', repeat: -1 }));
  let dir = 1;
  ScrollTrigger.create({
    trigger: '.marquee', start: 'top bottom', end: 'bottom top',
    onUpdate: s => {
      dir = s.direction;
      const boost = 1 + Math.min(4, Math.abs(s.getVelocity()) / 500);
      mq.forEach(t => gsap.to(t, { timeScale: dir * boost, duration: 0.2, overwrite: true, onComplete: () => gsap.to(t, { timeScale: dir, duration: 0.8 }) }));
    }
  });

  /* ---------- pillars: stacked sticky cards ---------- */
  const cards = $$('.pillar');
  const stackMM = gsap.matchMedia();
  stackMM.add('(min-width: 861px)', () => cards.forEach((c, i) => {
    const next = cards[i + 1];
    if (!next) return;
    gsap.to(c, {
      scale: 0.9 + i * 0.015, y: -20, ease: 'none',
      scrollTrigger: { trigger: next, start: 'top bottom', end: 'top 30%', scrub: true }
    });
  }));
  const onEnter = (trigger, fn) => ScrollTrigger.create({ trigger, start: 'top 70%', once: true, onEnter: fn });
  onEnter('.p1', () => {
    gsap.fromTo('.p1 .bar', { scaleX: 0 }, { scaleX: 1, stagger: 0.08, duration: 1, ease: 'power3.out' });
    gsap.to('.p1 .vs', { scale: 1.15, duration: 0.7, yoyo: true, repeat: -1, ease: 'sine.inOut' });
    gsap.to('.p1 .docL', { y: -6, duration: 1.6, yoyo: true, repeat: -1, ease: 'sine.inOut' });
    gsap.to('.p1 .docR', { y: -6, duration: 1.6, yoyo: true, repeat: -1, ease: 'sine.inOut', delay: 0.8 });
  });
  onEnter('.p2', () => {
    gsap.fromTo('.p2 .gauge', { drawSVG: '0%' }, { drawSVG: '0% 72%', duration: 1.6, ease: 'power3.out' });
    gsap.to('.p2 .mag2', { x: -150, y: -70, duration: 2.6, yoyo: true, repeat: -1, ease: 'sine.inOut' });
  });
  onEnter('.p3', () => {
    gsap.to('.p3 .dial', { rotation: 360, duration: 7, repeat: -1, ease: 'none', transformOrigin: '50% 50%' });
    gsap.fromTo('.p3 .fcard', { x: -80, autoAlpha: 0 }, { x: 0, autoAlpha: 1, duration: 1, ease: 'back.out(1.6)' });
    gsap.to('.p3 .bell', { rotation: 14, duration: 0.18, yoyo: true, repeat: -1, repeatDelay: 0.05, ease: 'sine.inOut', transformOrigin: '50% 0%' });
  });
  onEnter('.p4', () => {
    gsap.fromTo('.p4 .tick', { drawSVG: '0%' }, { drawSVG: '100%', duration: 0.45, stagger: 0.35, ease: 'power2.out' });
    gsap.to('.p4 .folder2', { y: -10, rotation: -3, duration: 1.4, yoyo: true, repeat: -1, ease: 'sine.inOut', transformOrigin: '50% 100%' });
  });
  gsap.set('.p4 .tick', { drawSVG: '0%' });
  gsap.set('.p2 .gauge', { drawSVG: '0%' });

  /* ---------- RM0: slot-machine digits settle on zero ---------- */
  const num = $('#rmNum');
  ScrollTrigger.create({
    trigger: '.fees', start: 'top 60%', once: true,
    onEnter: () => {
      const spin = { t: 0 };
      gsap.to(spin, {
        t: 1, duration: 1.3, ease: 'power2.in',
        onUpdate: () => { num.textContent = Math.floor(Math.random() * 10); },
        onComplete: () => {
          num.textContent = '0';
          gsap.fromTo(num, { scale: 1.25 }, { scale: 1, duration: 0.6, ease: 'elastic.out(1,.5)' });
          gsap.fromTo('.stamp', { scale: 2.6, autoAlpha: 0, rotation: -20 }, { scale: 1, autoAlpha: 1, rotation: -8, duration: 0.5, ease: 'back.out(2)' });
        }
      });
    }
  });
  gsap.set('.stamp', { autoAlpha: 0 });

  /* ---------- generic reveals ---------- */
  gsap.set('[data-reveal]', { y: 50, autoAlpha: 0 });
  ScrollTrigger.batch('[data-reveal]', {
    start: 'top 88%', once: true,
    onEnter: b => gsap.to(b, { y: 0, autoAlpha: 1, duration: 0.9, stagger: 0.12, ease: 'power3.out' })
  });

  /* ---------- magnetic buttons (fine pointers only) ---------- */
  if (matchMedia('(pointer:fine)').matches) {
    $$('.magnetic').forEach(b => {
      const xTo = gsap.quickTo(b, 'x', { duration: 0.4, ease: 'power3' });
      const yTo = gsap.quickTo(b, 'y', { duration: 0.4, ease: 'power3' });
      b.addEventListener('mousemove', e => {
        const r = b.getBoundingClientRect();
        xTo((e.clientX - r.left - r.width / 2) * 0.3);
        yTo((e.clientY - r.top - r.height / 2) * 0.4);
      });
      b.addEventListener('mouseleave', () => { xTo(0); yTo(0); });
    });
  }
})();
