(() => {
  const VIDEO = "oqW6NzWTTc8";
  const PLAYLIST = "PL9KyzjPFbwH1Kq2m17yKN0Xx9UOB9sdUN";
  const docks = [...document.querySelectorAll("[data-music-dock]")];
  if (!docks.length) return;
  let frame;
  let playing = false;
  const frameUrl = (autoplay = 0) => `https://www.youtube.com/embed/${VIDEO}?autoplay=${autoplay}&loop=1&playlist=${VIDEO}&controls=0&modestbranding=1&playsinline=1&rel=0&list=${PLAYLIST}`;
  function sync() {
    docks.forEach(dock => {
      const button = dock.querySelector("[data-music-toggle]");
      button.textContent = playing ? "მუსიკის შეჩერება" : "მუსიკის ჩართვა";
      button.setAttribute("aria-pressed", String(playing));
      dock.classList.toggle("is-playing", playing);
    });
  }
  function boot(autoplay = 1) {
    if (!frame) {
      frame = document.createElement("iframe");
      frame.title = "ჩაკრულო — მუსიკა საიტისთვის";
      frame.allow = "autoplay; encrypted-media; picture-in-picture";
      frame.className = "music-frame";
      document.body.append(frame);
    }
    frame.src = frameUrl(autoplay);
    playing = true;
    sync();
  }
  docks.forEach(dock => dock.querySelector("[data-music-toggle]").addEventListener("click", () => {
    if (playing) {
      if (frame) frame.src = "about:blank";
      playing = false;
      sync();
    } else boot(1);
  }));
  // Try once on load. If browser autoplay policy blocks it, the visible control remains available.
  window.addEventListener("load", () => boot(1), {once:true});
  sync();
})();
